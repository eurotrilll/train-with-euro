import { useEffect, useRef, useState } from "react";
import type { CheckIn, CheckInAnswers, ClientSettings, Profile } from "../../lib/types";
import { store } from "../../lib/store";
import { SCALES, checkinFlags, checkinState, proteinGoal } from "../../lib/checkin";
import { notify } from "../../lib/push";
import { checkinFollowUp } from "../../lib/actions";
import { addDays, fmtDate, fromYmd, uid, ymd } from "../../lib/util";
import { Chips, useLoad } from "../common";
import { fmtMins } from "./Activities";

const dismissedKey = (weekOf: string) => `twe-checkin-later-${weekOf}`;
const seenReplyKey = "twe-checkin-reply-seen";
const ss = { get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* ignore */ } } };
const ls = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } } };

/**
 * Weekly check-in on the client's home screen: pops up on the check-in day (Sunday by default),
 * a catch-up card for two days after, and Euro's reply once he's read it.
 */
export default function WeeklyCheckin({ me, settings, workoutsDone, workoutsDue }: {
  me: Profile; settings: ClientSettings; workoutsDone: number; workoutsDue: number;
}) {
  const { data, reload } = useLoad(() => store.listCheckins({ clientId: me.id, since: ymd(addDays(new Date(), -70)) }).catch(() => [] as CheckIn[]), [me.id]);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [seen, setSeen] = useState(ls.get(seenReplyKey));
  const st = data ? checkinState(settings, data) : null;
  useEffect(() => {
    if (st?.state === "popup" && !ss.get(dismissedKey(st.weekOf))) setOpen(true);
  }, [st?.state, st?.weekOf]);
  if (!data || !st) return null;

  const reply = data.find(c => c.status === "reviewed" && c.coachNote);
  const showReply = reply && seen !== reply.id;
  const later = () => { ss.set(dismissedKey(st.weekOf), "1"); setOpen(false); };

  return (
    <>
      {showReply && (
        <div className="card flat" style={{ marginTop: 12, borderColor: "var(--ink)" }}>
          <div className="eyebrow">Euro replied to your check-in · week of {fmtDate(fromYmd(reply.weekOf), { month: "short", day: "numeric" })}</div>
          <p style={{ margin: "6px 0 8px", whiteSpace: "pre-wrap" }}>{reply.coachNote}</p>
          <button className="link small" onClick={() => { ls.set(seenReplyKey, reply.id); setSeen(reply.id); }}>Got it</button>
        </div>
      )}
      {sent ? (
        <div className="banner" role="status" style={{ marginTop: 12 }}><b>Check-in sent ✓</b><div className="small">Euro reads every one.</div></div>
      ) : (st.state === "popup" || st.state === "catchup") && !open ? (
        <button className="card flat tap row checkin-card" onClick={() => setOpen(true)}>
          <div className="grow" style={{ textAlign: "left" }}>
            <div className="eyebrow">{st.state === "popup" ? "Today" : "Catch up"} · 1 minute</div>
            <h3 style={{ marginTop: 4 }}>Weekly check-in</h3>
          </div>
          <span className="btn small">Start</span>
        </button>
      ) : null}
      {open && (
        <CheckinDialog me={me} settings={settings} weekOf={st.weekOf} prev={data[0]} history={data} workoutsDone={workoutsDone} workoutsDue={workoutsDue}
          onLater={later} onSent={() => { setOpen(false); setSent(true); reload(); }} />
      )}
    </>
  );
}

function CheckinDialog({ me, settings, weekOf, prev, history, workoutsDone, workoutsDue, onLater, onSent }: {
  me: Profile; settings: ClientSettings; weekOf: string; prev?: CheckIn; history: CheckIn[]; workoutsDone: number; workoutsDue: number;
  onLater: () => void; onSent: () => void;
}) {
  const [a, setA] = useState<CheckInAnswers>({});
  const [weightTxt, setWeightTxt] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const from = ymd(addDays(fromYmd(weekOf), -6));
  const { data: acts } = useLoad(() => store.listActivities(me.id, from).catch(() => []), [me.id, from]);
  const outside = (acts || []).filter(x => x.date <= weekOf).reduce((n, x) => n + x.minutes, 0);
  const set = (p: Partial<CheckInAnswers>) => setA(x => ({ ...x, ...p }));
  const goal = proteinGoal(settings, history);
  const answered = SCALES.filter(s => a[s.k] != null).length;

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onLater(); };
    window.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = ""; prevFocus?.focus?.(); };
  }, [onLater]);

  const send = async () => {
    setBusy(true); setErr(null);
    try {
      const w = weightTxt.trim() ? Number(weightTxt.replace(",", ".")) : undefined;
      const answers: CheckInAnswers = { ...a, weight: w && Number.isFinite(w) ? w : undefined };
      const ci: CheckIn = { id: uid(), clientId: me.id, weekOf, answers, status: "new", createdAt: new Date().toISOString() };
      await store.addCheckin(ci);
      const follow = await checkinFollowUp(ci).catch(() => null); // a lighter-week suggestion for Euro, if the week calls for it
      const flags = checkinFlags(answers, prev?.answers, { history: [...history, ci], weekOf, units: settings.units, goal: settings.weightGoal });
      notify("coach", `${me.name.split(" ")[0]} checked in`, [flags.join(", "), follow ? "Lighter week suggested" : null, answers.note].filter(Boolean).join(" · ") || "Weekly check-in is in.", "/coach/review");
      await store.addLog({ clientId: me.id, by: "client", text: `Weekly check-in (${weekOf})${answers.weight ? ` · ${answers.weight} ${settings.units}` : ""}` });
      onSent();
    } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="sheet-backdrop" onClick={e => { if (e.target === e.currentTarget) onLater(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="ci-title" tabIndex={-1} ref={box}>
        <div className="row">
          <div className="grow">
            <div className="eyebrow">Week of {fmtDate(fromYmd(from), { month: "short", day: "numeric" })} – {fmtDate(fromYmd(weekOf), { month: "short", day: "numeric" })}</div>
            <h2 id="ci-title" style={{ marginTop: 4 }}>Weekly check-in</h2>
          </div>
          <button className="link" onClick={onLater}>Later</button>
        </div>
        <div className="stat3" style={{ gridTemplateColumns: outside ? "1fr 1fr" : "1fr" }}>
          <div><b>{workoutsDone}{workoutsDue ? `/${workoutsDue}` : ""}</b><span>Workouts this week</span></div>
          {outside > 0 && <div><b>{fmtMins(outside)}</b><span>Outside the gym</span></div>}
        </div>
        <label className="f" style={{ marginTop: 14 }}>Body weight <span className="small mute">(optional)</span>
          <div className="row">
            <input type="text" inputMode="decimal" style={{ maxWidth: 140 }} placeholder={prev?.answers.weight ? String(prev.answers.weight) : settings.units} value={weightTxt} onChange={e => setWeightTxt(e.target.value)} aria-label={`Body weight in ${settings.units}`} />
            <span className="small mute">{settings.units}{prev?.answers.weight ? ` · last time ${prev.answers.weight}` : ""}</span>
          </div>
        </label>
        {SCALES.map(s => (
          <div key={s.k} style={{ marginTop: 12 }}>
            <b>{s.label}</b> <span className="small mute">1 {s.lo} · 5 {s.hi}</span>
            <Chips label={s.label} value={a[s.k] as number | undefined} onChange={v => set({ [s.k]: v })} options={[1, 2, 3, 4, 5].map(v => ({ v, t: String(v) }))} />
          </div>
        ))}
        <div style={{ marginTop: 12 }}>
          <b>Days you hit your protein</b> <span className="small mute">{goal ? `${goal.grams} g a day` : "your daily goal"}, out of 7</span>
          <Chips label="Days you hit your protein" value={a.proteinDays} onChange={v => set({ proteinDays: v })} options={[0, 1, 2, 3, 4, 5, 6, 7].map(v => ({ v, t: String(v) }))} />
        </div>
        <label className="f" style={{ marginTop: 14 }}>Wins this week <textarea rows={2} value={a.wins || ""} onChange={e => set({ wins: e.target.value })} placeholder="A PR, a habit you kept, anything" /></label>
        <label className="f">What was hard? <textarea rows={2} value={a.hard || ""} onChange={e => set({ hard: e.target.value })} placeholder="Sleep, schedule, food, a niggle…" /></label>
        <label className="f">Anything for Euro? <textarea rows={2} value={a.note || ""} onChange={e => set({ note: e.target.value })} placeholder="Questions, travel next week, changes" /></label>
        {err && <p className="small" style={{ color: "var(--warn)" }}>{err}</p>}
        <button className="btn block" style={{ marginTop: 12 }} disabled={busy || answered < SCALES.length || a.proteinDays == null} onClick={send}>
          {busy ? "Sending…" : answered < SCALES.length ? `Rate all five (${answered}/${SCALES.length})` : a.proteinDays == null ? "Add your protein days" : "Send to Euro"}
        </button>
      </div>
    </div>
  );
}
