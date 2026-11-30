import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { Activity, CheckIn, Profile, Suggestion } from "../../lib/types";
import { store } from "../../lib/store";
import { approve, reject } from "../../lib/actions";
import { FLAT_FIX, SCALES, checkinFlags, delta } from "../../lib/checkin";
import { describePatch, sessionPRs } from "../../lib/engine";
import { adherence } from "../../lib/adherence";
import { addDays, fmtDate, fromYmd, workoutDate, ymd } from "../../lib/util";
import { Empty, Loading, useLoad } from "../common";
import { AdherenceStats, FlagTag } from "./CoachHome";
import { refreshCounts } from "./CoachShell";
import { notify } from "../../lib/push";
import { INTENSITY, fmtMins } from "../client/Activities";

const KIND: Record<Suggestion["kind"], string> = { load: "Weights", volume: "Sets", swap: "Swap", today: "Today", deload: "Deload", run: "Runs", recovery: "Recovery", level: "Mobility" };

const finishLabel = (n: number, ci: string | null, last: boolean) => {
  const parts = [n ? `approve ${n}` : null, ci].filter(Boolean).join(" & ") || "done";
  return parts.charAt(0).toUpperCase() + parts.slice(1) + (last ? "" : " · next →");
};

/** Who needs a look this week: a new check-in or changes waiting. Worrying check-ins first. */
export function reviewQueue(clients: Profile[], pending: Suggestion[], checkins: CheckIn[]) {
  return clients.map(c => {
    const mine = checkins.filter(x => x.clientId === c.id);
    const fresh = mine.find(x => x.status === "new");
    const prev = fresh ? mine.find(x => x.weekOf < fresh.weekOf) : undefined;
    const sugs = pending.filter(s => s.clientId === c.id);
    const flags = fresh ? checkinFlags(fresh.answers, prev?.answers) : [];
    return { c, fresh, prev, sugs, flags, history: mine };
  }).filter(r => r.fresh || r.sugs.length)
    .sort((a, b) => b.flags.length - a.flags.length || b.sugs.length - a.sugs.length || a.c.name.localeCompare(b.c.name));
}

/**
 * Coach → Weekly review: one page per client per week. Their check-in, training, life outside the
 * gym and every change waiting for approval, approved together with one reply.
 */
export default function WeeklyReview({ clients }: { clients: Profile[] }) {
  const { data, reload } = useLoad(async () => {
    const [pending, checkins] = await Promise.all([
      store.listSuggestions({ status: "pending" }),
      store.listCheckins({ since: ymd(addDays(new Date(), -42)) }),
    ]);
    return { pending, checkins };
  }, []);
  const [sel, setSel] = useState<string | null>(null);
  const queue = useMemo(() => data ? reviewQueue(clients, data.pending, data.checkins) : [], [data, clients]);
  if (!data) return <Loading />;
  if (!queue.length) return <Empty>All caught up. New check-ins and suggested changes show up here, one client at a time.</Empty>;
  const current = queue.find(q => q.c.id === sel) || queue[0];
  const next = () => {
    const i = queue.findIndex(q => q.c.id === current.c.id);
    const after = queue[i + 1] || queue.find(q => q.c.id !== current.c.id);
    setSel(after ? after.c.id : null);
    reload(); refreshCounts();
  };
  return (
    <div className="review">
      <nav className="rvlist" aria-label="Clients to review">
        <div className="small mute" style={{ marginBottom: 6 }}>{queue.length} to review</div>
        {queue.map(q => (
          <button key={q.c.id} className="rvitem" aria-current={q.c.id === current.c.id} onClick={() => setSel(q.c.id)}>
            <b>{q.c.name}</b>
            <span className="small mute">{[q.fresh ? "Check-in" : null, q.sugs.length ? `${q.sugs.length} change${q.sugs.length > 1 ? "s" : ""}` : null].filter(Boolean).join(" · ")}</span>
            {q.flags.length > 0 && <span className="small" style={{ color: "var(--warn)" }}>{q.flags.slice(0, 2).join(" · ")}</span>}
          </button>
        ))}
      </nav>
      <ClientWeek key={current.c.id} client={current.c} checkin={current.fresh} prev={current.prev} history={current.history} pending={current.sugs} onDone={next} last={queue.length === 1} />
    </div>
  );
}

function ClientWeek({ client, checkin, prev, history, pending, onDone, last }: {
  client: Profile; checkin?: CheckIn; prev?: CheckIn; history: CheckIn[]; pending: Suggestion[]; onDone: () => void; last: boolean;
}) {
  const from = ymd(addDays(new Date(), -6));
  const { data } = useLoad(async () => {
    const [settings, programs, workouts, sessions, activities] = await Promise.all([
      store.getSettings(client.id), store.listPrograms(client.id), store.listWorkouts(client.id), store.listSessions(client.id),
      store.listActivities(client.id, from).catch(() => [] as Activity[]),
    ]);
    return { settings, programs, workouts, sessions, activities };
  }, [client.id]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(pending.map(s => s.id)));
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!data) return <div className="rvmain"><Loading /></div>;

  const program = data.programs[data.programs.length - 1];
  const a = program ? adherence(program, data.workouts, data.sessions) : null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const wkFrom = addDays(today, -6);
  const week = program ? data.workouts.filter(w => w.programId === program.id)
    .map(w => ({ w, d: workoutDate(program.startDate, w.week, w.day), s: data.sessions.find(s => s.workoutId === w.id) }))
    .filter(x => x.d >= wkFrom && x.d <= today).sort((x, y) => x.d.getTime() - y.d.getTime()) : [];
  const done = data.sessions.filter(s => s.done);
  const prs = week.filter(x => x.s?.done).flatMap(x => sessionPRs(x.s!, done.filter(h => h.date < x.s!.date), data.workouts));
  const pain = week.flatMap(x => x.s?.pain || []);
  const outside = data.activities.reduce((n, x) => n + x.minutes, 0);
  const hard = data.activities.filter(x => x.intensity === 3).length;
  const units = data.settings.units;
  const byId = new Map(data.workouts.map(w => [w.id, w]));
  const nPick = pending.filter(s => picked.has(s.id)).length;

  const finish = async () => {
    setBusy(true); setErr(null);
    try {
      for (const s of pending) if (picked.has(s.id)) await approve(s);
      const approvedN = pending.filter(s => picked.has(s.id) && s.kind !== "today").length;
      if (reply.trim()) notify(client.id, "Euro replied to your check-in", reply.trim(), "/");
      else if (approvedN) notify(client.id, "Euro updated your plan", `${approvedN} change${approvedN > 1 ? "s" : ""} to your coming workouts.`, "/");
      if (checkin) {
        await store.reviewCheckin(checkin.id, reply);
        await store.addLog({ clientId: client.id, by: "coach", text: `Weekly review (${checkin.weekOf})${reply.trim() ? ": " + reply.trim() : ""}` });
      }
      onDone();
    } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };
  const decline = async (s: Suggestion) => { await reject(s); setPicked(p => { const n = new Set(p); n.delete(s.id); return n; }); onDoneSoft(); };
  const onDoneSoft = () => refreshCounts();

  return (
    <div className="rvmain stack">
      <div className="row">
        <div className="grow">
          <div className="eyebrow">Week of {fmtDate(wkFrom, { month: "short", day: "numeric" })} – {fmtDate(today, { month: "short", day: "numeric" })}</div>
          <h2 style={{ marginTop: 4 }}><Link to={`/client/${client.id}`} style={{ textDecoration: "none" }}>{client.name}</Link></h2>
          <div className="small mute">{program ? program.title : "No program"}</div>
        </div>
        {a && <FlagTag a={a} />}
      </div>

      {checkin ? (
        <section className="card flat">
          <h3>Check-in</h3>
          {(() => {
            const f = checkinFlags(checkin.answers, prev?.answers, { history, weekOf: checkin.weekOf, units, goal: data.settings.weightGoal });
            if (!f.length) return null;
            return <>
              <div className="row" style={{ marginTop: 8 }}>{f.map(x => <span key={x} className="tag warn">{x}</span>)}</div>
              {f.some(x => x.startsWith("Weight flat")) && <p className="small" style={{ margin: "8px 0 0" }}>{FLAT_FIX}</p>}
            </>;
          })()}
          <div className="cigrid">
            {checkin.answers.weight != null && <div><b>{checkin.answers.weight}<small> {units}</small></b><span>Weight{delta(checkin.answers.weight, prev?.answers.weight) ? ` · ${delta(checkin.answers.weight, prev?.answers.weight)}` : ""}</span></div>}
            {SCALES.map(s => { const v = checkin.answers[s.k] as number | undefined; const d = delta(v, prev?.answers[s.k] as number | undefined, 0); return <div key={s.k}><b>{v ?? "–"}<small>/5</small></b><span>{s.label}{d && d !== "+0" ? ` · ${d}` : ""}</span></div>; })}
            {checkin.answers.proteinDays != null && <div><b>{checkin.answers.proteinDays}<small>/7</small></b><span>Protein days</span></div>}
          </div>
          {checkin.answers.wins && <p className="small" style={{ margin: "10px 0 0" }}><b>Wins:</b> {checkin.answers.wins}</p>}
          {checkin.answers.hard && <p className="small" style={{ margin: "6px 0 0" }}><b>Hard:</b> {checkin.answers.hard}</p>}
          {checkin.answers.note && <p className="small" style={{ margin: "6px 0 0" }}><b>For you:</b> {checkin.answers.note}</p>}
        </section>
      ) : <p className="small mute" style={{ margin: 0 }}>No new check-in this week.</p>}

      <section className="card flat">
        <h3>Training</h3>
        {a && <AdherenceStats a={a} />}
        {week.length > 0 && (
          <ul className="rvweek">
            {week.map(x => (
              <li key={x.w.id}>
                <span className={`tag${x.s?.done ? " dark" : x.d < today ? " warn" : ""}`}>{x.s?.done ? "Done" : x.d < today ? "Missed" : "Today"}</span>
                <span className="grow">{fmtDate(x.d, { weekday: "short" })} · {x.w.title}{x.s?.done && x.s.mode !== "normal" ? ` (${x.s.mode})` : ""}</span>
                {x.s?.note && <span className="small mute rvnote">“{x.s.note}”</span>}
              </li>
            ))}
          </ul>
        )}
        {prs.length > 0 && <p className="small" style={{ margin: "8px 0 0" }}><b>PRs:</b> {prs.map(p => `${p.name} ${p.value} ${units}`).join(", ")}</p>}
        {pain.length > 0 && <p className="small" style={{ margin: "6px 0 0", color: "var(--warn)" }}><b>Pain:</b> {pain.map(p => `${p.area} ${p.score}/10${p.swappedTo ? ` → ${p.swappedTo}` : ""}`).join(", ")}</p>}
      </section>

      {data.activities.length > 0 && (
        <section className="card flat">
          <h3>Outside the gym · {fmtMins(outside)}{hard ? ` · ${hard} hard` : ""}</h3>
          <p className="small" style={{ margin: "6px 0 0" }}>{data.activities.map(x => `${x.type} ${fmtMins(x.minutes)} (${INTENSITY[x.intensity].toLowerCase()}, ${fmtDate(fromYmd(x.date), { weekday: "short" })})`).join(" · ")}</p>
        </section>
      )}

      {pending.length > 0 && (
        <section className="card flat">
          <h3>Changes waiting ({pending.length})</h3>
          <p className="small mute" style={{ margin: "4px 0 0" }}>Ticked ones are approved when you finish. Unticked ones stay in Approvals.</p>
          <ul className="rvsugs">
            {pending.map(s => (
              <li key={s.id}>
                <label className="row" style={{ alignItems: "flex-start", gap: 10 }}>
                  <input type="checkbox" checked={picked.has(s.id)} onChange={e => setPicked(p => { const n = new Set(p); if (e.target.checked) n.add(s.id); else n.delete(s.id); return n; })} style={{ marginTop: 3 }} />
                  <span className="grow">
                    <span className="tag">{KIND[s.kind]}</span> <b>{s.summary}</b>
                    <span className="small mute" style={{ display: "block", whiteSpace: "pre-wrap", marginTop: 4 }}>{s.reason}</span>
                    {s.kind !== "today" && s.patches.length <= 6 && <span className="small" style={{ display: "block", marginTop: 4 }}>{s.patches.map(p => p.type === "today" ? null : describePatch(p, byId.get(p.workoutId))).filter(Boolean).join(" · ")}</span>}
                    {s.patches.length > 6 && <span className="small" style={{ display: "block", marginTop: 4 }}>{s.patches.length} changes across {new Set(s.patches.map(p => (p as { workoutId?: string }).workoutId)).size} workouts</span>}
                  </span>
                </label>
                <button className="link small" onClick={() => decline(s)}>Decline</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {checkin && (
        <label className="f">Reply <span className="small mute">(they see it on their home screen)</span>
          <textarea rows={3} value={reply} onChange={e => setReply(e.target.value)} placeholder="Great week. Keep bedtime at 10:30 and we hold the weights." />
        </label>
      )}
      {err && <p className="small" style={{ color: "var(--warn)" }}>{err}</p>}
      <button className="btn block" disabled={busy} onClick={finish}>
        {busy ? "Saving…" : finishLabel(nPick, checkin ? (reply.trim() ? "send reply" : "mark read") : null, last)}
      </button>
    </div>
  );
}
