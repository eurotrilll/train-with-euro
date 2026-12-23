import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Booking, FormCheck, Patch, Profile, Suggestion, Workout } from "../../lib/types";
import { addDays, ymd } from "../../lib/util";
import { store } from "../../lib/store";
import { approve, reject } from "../../lib/actions";
import { describePatch } from "../../lib/engine";
import { Empty, Err, Loading, useLoad } from "../common";
import Library from "./Library";
import Programs from "./Programs";
import Invites from "./Invites";
import CheckIns from "./CheckIns";
import WeeklyReview from "./WeeklyReview";
import Problems from "./Problems";
import RelayDashboard from "./RelayDashboard";
import Photos, { PhotosCard } from "./Photos";
import { CoachSessions } from "../Sessions";
import { refreshCounts } from "./CoachShell";
import { notify } from "../../lib/push";
import { adherence, type Adherence } from "../../lib/adherence";
import { balanceFor } from "../../lib/balance";
import { BalanceTag } from "./Balance";

const TABS = [
  { k: "dashboard", t: "Dashboard" },
  { k: "approvals", t: "Approvals" },
  { k: "review", t: "Weekly review" },
  { k: "clients", t: "Clients" },
  { k: "form", t: "Form checks" },
  { k: "checkins", t: "Check-ins" },
  { k: "library", t: "Exercises" },
  { k: "programs", t: "Programs" },
  { k: "log", t: "Change log" },
  { k: "problems", t: "Problems" },
  { k: "sessions", t: "Sessions" },
  { k: "photos", t: "Progress photos" },
] as const;

export default function CoachHome() {
  const { tab = "approvals" } = useParams();
  const { data, error, reload: load } = useLoad(async () => {
    const [clients, pending, forms] = await Promise.all([
      store.listClients(), store.listSuggestions({ status: "pending" }), store.listFormChecks(),
    ]);
    return { clients, pending, forms };
  }, []);
  const reload = () => { load(); refreshCounts(); };
  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;
  const newForms = data.forms.filter(f => f.status === "new").length;

  const title = TABS.find(t => t.k === tab)?.t || "Approvals";
  return (
    <div>
      <div className="hero">
        <div className="eyebrow">{tab === "approvals" ? "Hey Euro" : "Coach"}</div>
        <h1>{title}</h1>
        {tab === "approvals" && <p className="mute" style={{ margin: "6px 0 0" }}>{data.pending.length} to approve · {newForms} form check{newForms === 1 ? "" : "s"} · {data.clients.length} client{data.clients.length === 1 ? "" : "s"}</p>}
      </div>
      {tab === "approvals" && <Approvals pending={data.pending} clients={data.clients} onChange={reload} />}
      {tab === "dashboard" && <><PhotosCard /><RelayDashboard /></>}
      {tab === "photos" && <Photos />}
      {tab === "clients" && <Clients clients={data.clients} />}
      {tab === "form" && <FormChecks forms={data.forms} clients={data.clients} onChange={reload} />}
      {tab === "log" && <Log clients={data.clients} />}
      {tab === "library" && <Library />}
      {tab === "programs" && <Programs clients={data.clients} />}
      {tab === "checkins" && <CheckIns clients={data.clients} />}
      {tab === "review" && <WeeklyReview clients={data.clients} />}
      {tab === "problems" && <Problems clients={data.clients} />}
      {tab === "sessions" && <CoachSessions clients={data.clients} />}
    </div>
  );
}

/* ---------- approvals ---------- */

function Approvals({ pending, clients, onChange }: { pending: Suggestion[]; clients: Profile[]; onChange: () => void }) {
  const ids = [...new Set(pending.map(p => p.clientId))];
  const { data: workouts } = useLoad(async () => {
    const lists = await Promise.all(ids.map(id => store.listWorkouts(id)));
    return new Map(lists.flat().map(w => [w.id, w]));
  }, [ids.join(",")]);
  if (!pending.length) return <Empty>Nothing waiting. When clients finish workouts, the changes the app suggests land here.</Empty>;
  if (!workouts) return <Loading />;
  const name = (id: string) => clients.find(c => c.id === id)?.name || "Client";
  return (
    <div className="stack">
      {pending.map(s => <SuggestionCard key={s.id} s={s} who={name(s.clientId)} workouts={workouts} onDone={onChange} />)}
    </div>
  );
}

const KIND: Record<Suggestion["kind"], string> = { load: "Weights", volume: "Sets", swap: "Swap", today: "Today", deload: "Deload", run: "Runs", recovery: "Recovery", level: "Mobility" };

function SuggestionCard({ s, who, workouts, onDone }: { s: Suggestion; who: string; workouts: Map<string, Workout>; onDone: () => void }) {
  const [patches, setPatches] = useState<Patch[]>(s.patches);
  const [busy, setBusy] = useState(false);
  const edit = (i: number, p: Partial<Patch>) => setPatches(ps => ps.map((x, k) => (k === i ? ({ ...x, ...p } as Patch) : x)));
  const act = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); onDone(); } finally { setBusy(false); } };
  return (
    <div className={`card${s.kind === "swap" ? " warn" : ""}`}>
      <div className="row">
        <span className="tag dark">{KIND[s.kind]}</span>
        <b className="grow">{who}</b>
        <span className="small mute">{new Date(s.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
      </div>
      <h3 style={{ marginTop: 10 }}>{s.summary}</h3>
      <p className="small mute" style={{ whiteSpace: "pre-wrap", margin: "6px 0" }}>{s.reason}</p>
      {s.autoApplied && <p className="small"><b>Already applied to today's session.</b> Have a look; it doesn't change the program.</p>}
      {s.kind !== "today" && (
        <div className="stack" style={{ marginTop: 8 }}>
          {patches.map((p, i) => {
            if (p.type === "today") return null;
            const w = workouts.get(p.workoutId);
            return (
              <div key={i} className="row small">
                <span className="grow">{describePatch(s.patches[i], w)}</span>
                {p.type === "sets" && <input type="number" min={1} max={8} style={{ width: 70 }} aria-label="Sets" value={p.to} onChange={e => edit(i, { to: Number(e.target.value) })} />}
                {p.type === "load" && <input type="number" step="0.5" style={{ width: 80 }} aria-label="Weight" value={p.to} onChange={e => edit(i, { to: Number(e.target.value) })} />}
                {p.type === "cardio" && p.toSec != null && <label className="row small">min <input type="number" min={1} style={{ width: 70 }} aria-label="Minutes" value={Math.round(p.toSec / 60)} onChange={e => edit(i, { toSec: Number(e.target.value) * 60 } as Partial<Patch>)} /></label>}
                {p.type === "cardio" && p.toSets != null && <label className="row small">reps <input type="number" min={1} max={12} style={{ width: 70 }} aria-label="Intervals" value={p.toSets} onChange={e => edit(i, { toSets: Number(e.target.value) } as Partial<Patch>)} /></label>}
                {p.type === "swap" && <input type="text" style={{ width: 160 }} aria-label="Swap to" value={p.to} onChange={e => edit(i, { to: e.target.value })} />}
              </div>
            );
          })}
        </div>
      )}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn small" disabled={busy} onClick={() => act(async () => { await approve(s, patches); if (s.kind !== "today") notify(s.clientId, "Euro updated your plan", s.summary, "/"); })}>{s.autoApplied ? "Got it" : "Approve"}</button>
        {!s.autoApplied && <button className="btn ghost small" disabled={busy} onClick={() => act(() => reject(s))}>Decline</button>}
      </div>
    </div>
  );
}

/* ---------- clients ---------- */

function Clients({ clients }: { clients: Profile[] }) {
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const { data } = useLoad(async () => {
    const bookings = await store.listBookings({ from: ymd(addDays(new Date(), -29)) }).catch(() => [] as Booking[]);
    const rows = await Promise.all(clients.map(async c => {
      const [programs, workouts, sessions, settings] = await Promise.all([
        store.listPrograms(c.id), store.listWorkouts(c.id), store.listSessions(c.id), store.getSettings(c.id),
      ]);
      const program = programs[programs.length - 1];
      return { c, program, tags: settings.tags || [], matched: !!settings.intakeMatched, a: adherence(program, workouts, sessions, new Date(), bookings.filter(b => b.clientId === c.id)), bal: balanceFor(program, workouts) };
    }));
    const rank = { off: 0, watch: 1, ok: 2 } as const;
    return rows.sort((x, y) => rank[x.a.flag] - rank[y.a.flag] || x.c.name.localeCompare(y.c.name));
  }, [clients.map(c => c.id).join(",")]);
  if (!data) return <Loading />;

  const allTags = [...new Set(data.flatMap(r => r.tags))].sort();
  const needle = q.trim().toLowerCase();
  const shown = data.filter(r => (!tag || r.tags.includes(tag))
    && (!needle || r.c.name.toLowerCase().includes(needle) || (r.c.email || "").toLowerCase().includes(needle) || r.tags.some(t => t.toLowerCase().includes(needle))));
  const trainingToday = data.filter(r => r.a.today).length;

  return (
    <div className="stack">
      <Invites />
      <input type="search" placeholder="Search name, email or tag" value={q} onChange={e => setQ(e.target.value)} aria-label="Search clients" />
      {allTags.length > 0 && (
        <div className="chips" role="group" aria-label="Filter by tag">
          <button className="chip" aria-pressed={!tag} onClick={() => setTag(null)}>All</button>
          {allTags.map(t => <button key={t} className="chip" aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>{t}</button>)}
        </div>
      )}
      <p className="small mute" style={{ margin: 0 }}>{data.length} client{data.length === 1 ? "" : "s"} · {trainingToday} training today</p>

      {/* computer: table */}
      <table className="members">
        <thead><tr><th>Name</th><th>Tags</th><th>Today</th><th>This week</th><th>4 weeks</th><th>Last workout</th><th>Balance</th><th>Status</th></tr></thead>
        <tbody>
          {shown.map(({ c, program, tags, a, matched, bal }) => (
            <tr key={c.id}>
              <td><Link to={`/client/${c.id}`} className="who"><span className="av dark">{c.name.slice(0, 1).toUpperCase()}</span><span><b>{c.name}</b><small>{program ? program.title : "No program yet"}</small></span></Link></td>
              <td><TagList tags={tags} /></td>
              <td><TodayPill a={a} /></td>
              <td>{program ? `${a.weekDone}/${a.weekTotal}` : "–"}</td>
              <td>{a.pct == null ? "–" : a.pct + "%"}</td>
              <td>{lastLabel(a)}</td>
              <td><BalanceTag b={bal} /></td>
              <td>{program ? <FlagTag a={a} /> : <IntakeTag c={c} matched={matched} />}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* phone: cards */}
      <div className="stack members-cards">
        {shown.map(({ c, program, tags, a, matched, bal }) => (
          <Link key={c.id} to={`/client/${c.id}`} className={`card flat tap${a.flag === "off" ? " warn" : ""}`}>
            <div className="row">
              <div className="grow"><h3>{c.name}</h3><div className="small mute">{program ? program.title : "No program yet"}</div></div>
              {program ? <FlagTag a={a} /> : <IntakeTag c={c} matched={matched} />}
            </div>
            {(tags.length > 0 || a.today || (bal && bal.flags.length > 0)) && <div className="row" style={{ marginTop: 8 }}><TagList tags={tags} /><TodayPill a={a} />{bal && bal.flags.length > 0 && <BalanceTag b={bal} />}</div>}
            {program && <AdherenceStats a={a} />}
          </Link>
        ))}
      </div>
      {!shown.length && <Empty>No clients match.</Empty>}


    </div>
  );
}

const lastLabel = (a: Adherence) => a.daysSince == null ? "Not yet" : a.daysSince === 0 ? "Today" : a.daysSince === 1 ? "Yesterday" : `${a.daysSince} days ago`;

/** New clients without a program: where their intake stands. */
function IntakeTag({ c, matched }: { c: Profile; matched: boolean }) {
  if (matched) return <span className="tag ok">Matched · add program</span>;
  if (c.intake === "done") return <span className="tag warn">Intake in · match it</span>;
  return <span className="tag">Waiting on intake</span>;
}

export function TagList({ tags }: { tags: string[] }) {
  if (!tags.length) return <span className="mute">–</span>;
  return <span className="taglist">{tags.map(t => <span key={t} className="pill">{t}</span>)}</span>;
}

function TodayPill({ a }: { a: Adherence }) {
  if (!a.today) return <span className="mute">–</span>;
  const mark = a.today.status === "done" ? "✓" : a.today.status === "started" ? "◐" : "○";
  return <span className={`pill today ${a.today.status}`} title={a.today.status === "done" ? "Done" : a.today.status === "started" ? "In progress" : "Not started"}>{mark} {a.today.title}</span>;
}

export function FlagTag({ a }: { a: Adherence }) {
  if (a.flag === "off") return <span className="tag warn">{a.missStreak >= 3 ? `Missed ${a.missStreak} in a row` : "Falling off"}</span>;
  if (a.flag === "watch") return <span className="tag">{a.pain.some(p => p.score >= 4) ? "Pain reported" : a.missStreak === 1 ? "Missed the last one" : a.missStreak > 1 ? `Missed last ${a.missStreak}` : "Keep an eye"}</span>;
  return <span className="tag ok">On track</span>;
}

export function AdherenceStats({ a }: { a: Adherence }) {
  const since = lastLabel(a);
  const worst = new Map<string, number>();
  for (const p of a.pain) worst.set(p.area, Math.max(worst.get(p.area) ?? 0, p.score));
  return (
    <>
      <div className="stat3">
        <div><b>{a.weekDone}/{a.weekTotal}</b><span>This week</span></div>
        <div><b>{a.pct == null ? "—" : a.pct + "%"}</b><span>Last 4 weeks</span></div>
        <div><b style={{ fontSize: 16 }}>{since}</b><span>Last workout</span></div>
      </div>
      {worst.size > 0 && <p className="small" style={{ color: "var(--warn)", margin: "8px 0 0" }}>Pain, last 2 weeks: {[...worst].map(([k, v]) => `${k} ${v}/10`).join(", ")}</p>}
    </>
  );
}

/* ---------- form checks ---------- */

function FormChecks({ forms, clients, onChange }: { forms: FormCheck[]; clients: Profile[]; onChange: () => void }) {
  if (!forms.length) return <Empty>No form checks yet.</Empty>;
  return <div className="stack">{forms.map(f => <FormCard key={f.id} f={f} who={clients.find(c => c.id === f.clientId)?.name || "Client"} onChange={onChange} />)}</div>;
}

function FormCard({ f, who, onChange }: { f: FormCheck; who: string; onChange: () => void }) {
  const [note, setNote] = useState(f.coachNote || "");
  const [big, setBig] = useState<string | null>(null);
  return (
    <div className="card stack">
      <div className="row">
        {f.status === "new" ? <span className="tag warn">New</span> : <span className="tag ok">Reviewed</span>}
        <b className="grow">{who} · {f.exercise}</b>
        <span className="small mute">{new Date(f.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
      </div>
      {f.note && <p className="small" style={{ margin: 0 }}>“{f.note}”</p>}
      <div className="frames">{f.frames.map((src, i) => <img key={i} src={src} alt={`Frame ${i + 1}`} onClick={() => setBig(src)} />)}</div>
      {big && <img src={big} alt="Frame, large" style={{ width: "100%", borderRadius: 10 }} onClick={() => setBig(null)} />}
      <textarea placeholder="Your feedback for them" value={note} onChange={e => setNote(e.target.value)} />
      <button className="btn small" onClick={async () => {
        await store.updateFormCheck({ ...f, coachNote: note, status: "reviewed" });
        await store.addLog({ clientId: f.clientId, by: "coach", text: `Form check reviewed · ${f.exercise}${note ? ": " + note : ""}` });
        onChange();
      }}>{f.status === "new" ? "Mark reviewed" : "Update note"}</button>
    </div>
  );
}

/* ---------- change log ---------- */

function Log({ clients }: { clients: Profile[] }) {
  const { data } = useLoad(() => store.listLog(), []);
  if (!data) return <Loading />;
  if (!data.length) return <Empty>Every plan change, approval and pain report gets a dated line here.</Empty>;
  return (
    <div className="stack">
      {data.map(l => (
        <div key={l.id} className="card flat small">
          <div className="row">
            <span className="tag">{l.by === "engine" ? "App" : l.by === "coach" ? "You" : "Client"}</span>
            <b className="grow">{clients.find(c => c.id === l.clientId)?.name}</b>
            <span className="mute">{new Date(l.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
          </div>
          <div style={{ marginTop: 6 }}>{l.text}</div>
        </div>
      ))}
    </div>
  );
}
