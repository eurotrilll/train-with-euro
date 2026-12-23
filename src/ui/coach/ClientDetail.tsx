import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { downloadJson, exportClientData, exportFileName } from "../../lib/export";
import { proteinGoal } from "../../lib/checkin";
import { ClientSessionsPanel } from "../Sessions";
import { TYPE_NAME, typePrefix } from "../../lib/sets";
import { INTAKE_FORM, type Activity, type Booking, type CheckIn, type ClientSettings, type MobilityCheck, type Profile, type Program, type Rx, type Session, type SetLog, type Workout } from "../../lib/types";
import { balanceFor } from "../../lib/balance";
import { BalancePanel } from "./Balance";
import { checkState, ladderFor, levelOf, splitStep } from "../../lib/mobility";
import MobilityTable from "../MobilityTable";
import { store } from "../../lib/store";
import { addDays, fmtDate, fromYmd, uid, workoutDate, ymd } from "../../lib/util";
import { INTENSITY, fmtMins, weekStart } from "../client/Activities";
import { Empty, Err, Loading, useLoad } from "../common";
import { adherence } from "../../lib/adherence";
import { AdherenceStats, FlagTag } from "./CoachHome";
import { fmtClock } from "../../lib/engine";
import { CheckinHistory, DAYS } from "./CheckIns";
import PhonePreview from "./PhonePreview";
import { assignProgram, convertProgramUnits, defaultStart, nextMonday, switchClientUnits } from "../../lib/library";
import { convertBlocks, convertLoad } from "../../lib/units";
import { programStats, useLibrary } from "./Programs";

export default function ClientDetail() {
  const { id = "" } = useParams();
  const { data, error, reload } = useLoad(async () => {
    const [clients, settings, programs, workouts, sessions, activities, checks, checkins, bookings] = await Promise.all([
      store.listClients(), store.getSettings(id), store.listPrograms(id), store.listWorkouts(id), store.listSessions(id),
      store.listActivities(id, ymd(addDays(new Date(), -34))).catch(() => [] as Activity[]),
      store.listMobilityChecks(id).catch(() => [] as MobilityCheck[]),
      store.listCheckins({ clientId: id, since: ymd(addDays(new Date(), -84)) }).catch(() => [] as CheckIn[]),
      store.listBookings({ clientId: id }).catch(() => [] as Booking[]),
    ]);
    return { client: clients.find(c => c.id === id), clients, settings, programs, workouts, sessions, activities, checks, checkins, bookings };
  }, [id]);
  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;
  if (!data.client) return <Empty>Client not found.</Empty>;
  const program = data.programs[data.programs.length - 1];

  return (
    <div>
      <div className="hero">
        <Link to="/coach/clients" className="link">← Clients</Link>
        <h1 style={{ marginTop: 12 }}>{data.client.name}</h1>
        <p className="mute" style={{ margin: "4px 0 0" }}>{data.client.email}</p>
      </div>
      {program && (() => {
        const a = adherence(program, data.workouts, data.sessions, new Date(), data.bookings);
        return (
          <div className="card flat" style={{ marginBottom: 16 }}>
            <div className="row"><h3 className="grow">Training</h3><FlagTag a={a} /></div>
            <AdherenceStats a={a} />
            {a.missed > 0 && <p className="small mute" style={{ margin: "8px 0 0" }}>{a.missed} workout{a.missed === 1 ? "" : "s"} missed in this program so far.</p>}
          </div>
        );
      })()}
      <ClientSessionsPanel settings={data.settings} bookings={data.bookings} onChange={reload} />
      <IntakePanel client={data.client} settings={data.settings} hasProgram={!!program} onChange={reload} />
      <BalancePanel b={balanceFor(program, data.workouts)} />
      <MobilityPanel checks={data.checks} settings={data.settings} />
      {(data.settings.trackActivities || data.activities.length > 0) && <ActivitySummary sessions={data.sessions} workouts={data.workouts} activities={data.activities} />}
      <h2 style={{ marginTop: 8 }}>Check-ins</h2>
      <CheckinHistory clientId={id} settings={data.settings} />
      <div style={{ height: 20 }} />
      <Settings key={JSON.stringify(data.settings)} s={data.settings} autoProtein={proteinGoal({ units: data.settings.units }, data.checkins)?.grams} onSaved={reload} />
      <h2 style={{ marginTop: 28 }}>Program</h2>
      {program && <LooseSessions program={program} workouts={data.workouts} sessions={data.sessions} clientId={id} onChange={reload} />}
      {program
        ? <ProgramView program={program} workouts={data.workouts.filter(w => w.programId === program.id)} sessions={data.sessions} units={data.settings.units} clientId={id} onChange={reload} />
        : <p className="mute">No program yet.</p>}
      {program && <CopyProgram program={program} workouts={data.workouts.filter(w => w.programId === program.id)} from={data.client} clients={data.clients} units={data.settings.units} onDone={reload} />}
      <ImportProgram clientId={id} onDone={reload} hasProgram={!!program} />
      <ClientData client={data.client} />
    </div>
  );
}

/* ---------- workouts logged outside the current program ---------- */

/** Workouts logged on the current program's dates but filed under an older program: move each onto a day of this one. */
function LooseSessions({ program, workouts, sessions, clientId, onChange }: { program: Program; workouts: Workout[]; sessions: Session[]; clientId: string; onChange: () => void }) {
  const byId = new Map(workouts.map(w => [w.id, w]));
  const mine = workouts.filter(w => w.programId === program.id).sort((a, b) => a.week - b.week || a.day - b.day);
  const taken = new Set(sessions.map(x => x.workoutId));
  const first = program.startDate, last = ymd(workoutDate(program.startDate, program.weeks, 7));
  const loose = sessions.filter(x => { const w = byId.get(x.workoutId); return w && w.programId !== program.id && x.done && x.date >= first && x.date <= last; })
    .sort((a, b) => a.date.localeCompare(b.date));
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!loose.length) return null;
  const label = (w: Workout) => `${fmtDate(workoutDate(program.startDate, w.week, w.day))} · ${w.title}`;
  return (
    <div className="card flat warn stack" style={{ marginBottom: 16 }}>
      <h3>Logged outside this program</h3>
      <p className="small mute" style={{ margin: 0 }}>Done on days of {program.title}, but filed under an older program. Move each onto the workout it was, so it counts and shows on their calendar.</p>
      {loose.map(x => {
        const sameDay = mine.filter(w => !taken.has(w.id) && ymd(workoutDate(program.startDate, w.week, w.day)) === x.date);
        const choice = pick[x.id] ?? sameDay[0]?.id ?? "";
        return (
          <div key={x.id} className="row">
            <span className="small grow"><b>{fmtDate(fromYmd(x.date))}</b> · {byId.get(x.workoutId)?.title}</span>
            <select value={choice} onChange={e => setPick({ ...pick, [x.id]: e.target.value })} aria-label="Move to" style={{ width: "auto", maxWidth: 260 }}>
              <option value="">Move to…</option>
              {mine.filter(w => !taken.has(w.id)).map(w => <option key={w.id} value={w.id}>{label(w)}</option>)}
            </select>
            <button className="btn small" disabled={busy || !choice} onClick={async () => {
              setBusy(true); setErr(null);
              try {
                await store.moveSession(x.id, choice);
                await store.addLog({ clientId, by: "coach", text: `Moved what they logged on ${x.date} to ${label(byId.get(choice)!)}` });
                onChange();
              } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(false); }
            }}>Move</button>
          </div>
        );
      })}
      {err && <p className="small" role="alert" style={{ color: "var(--warn)", margin: 0 }}>{err}</p>}
    </div>
  );
}

/* ---------- their data: download, delete ---------- */

function ClientData({ client }: { client: Profile }) {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const first = client.name.trim().split(/\s+/)[0] || client.name;
  const download = async () => {
    setBusy("Getting everything together…"); setErr(null);
    try { downloadJson(exportFileName(client.name), await exportClientData(client.id)); } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(null); }
  };
  const remove = async () => {
    setBusy("Deleting…"); setErr(null);
    try {
      await store.deleteClient(client.id);
      nav("/coach/clients", { replace: true });
    } catch (e: any) { setErr(e?.message || String(e)); setBusy(null); }
  };
  return (
    <div className="card flat stack" style={{ marginTop: 20 }}>
      <h3>Their data</h3>
      <p className="small mute" style={{ margin: 0 }}>Download a copy of everything the app holds for {first} (one file), for your records or when they ask for it.</p>
      <button className="btn ghost small" style={{ alignSelf: "flex-start" }} disabled={!!busy} onClick={download}>Download their data</button>
      {!open ? (
        <button className="link small" style={{ alignSelf: "flex-start", color: "var(--warn)" }} onClick={() => setOpen(true)}>Delete {first} and everything they logged…</button>
      ) : (
        <div className="card flat stack" style={{ borderColor: "var(--warn)" }}>
          <b style={{ color: "var(--warn)" }}>Delete {client.name}?</b>
          <p className="small" style={{ margin: 0 }}>This removes their account, programs, every logged workout, check-ins, activity, mobility checks, form checks and notes. It can't be undone. Download their data first if you might need it. Progress photos are kept separately: delete those on the Progress photos page.</p>
          <label className="f small">Type <b>{first}</b> to confirm
            <input type="text" value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" aria-label={`Type ${first} to confirm`} />
          </label>
          <div className="row">
            <button className="btn warn small" disabled={!!busy || typed.trim().toLowerCase() !== first.toLowerCase()} onClick={remove}>Delete forever</button>
            <button className="link small" onClick={() => { setOpen(false); setTyped(""); }}>Cancel</button>
          </div>
        </div>
      )}
      {busy && <p className="small" role="status" style={{ margin: 0 }}>{busy}</p>}
      {err && <p className="small" role="alert" style={{ color: "var(--warn)", margin: 0 }}>{err}</p>}
    </div>
  );
}

/* ---------- intake (Jotform) ---------- */

function IntakePanel({ client, settings, hasProgram, onChange }: { client: Profile; settings: ClientSettings; hasProgram: boolean; onChange: () => void }) {
  const [copied, setCopied] = useState(false);
  const when = client.intakeAt ? fmtDate(new Date(client.intakeAt), { month: "short", day: "numeric" }) : "";
  const status = client.intake === "done" ? `Filled out the intake form${when ? ` · ${when}` : ""}`
    : client.intake === "later" ? "Said they'll fill it out later" : "Hasn't answered yet";
  // once they're training and you've matched it, keep this out of the way
  if (hasProgram && settings.intakeMatched) return null;
  return (
    <div className={`card flat${client.intake === "done" && !settings.intakeMatched ? " warn" : ""}`} style={{ marginBottom: 16 }}>
      <div className="row">
        <h3 className="grow">Intake</h3>
        {settings.intakeMatched ? <span className="tag ok">Matched</span> : client.intake === "done" ? <span className="tag warn">To match</span> : <span className="tag">Waiting</span>}
      </div>
      <p className="small" style={{ margin: "6px 0 0" }}>{status}</p>
      <div className="row" style={{ marginTop: 10 }}>
        <a className="btn ghost small" href={INTAKE_FORM.submissions} target="_blank" rel="noopener" style={{ textDecoration: "none" }}>Open submissions in Jotform</a>
        <button className="link small" onClick={async () => { try { await navigator.clipboard.writeText(INTAKE_FORM.url); setCopied(true); } catch { /* ignore */ } }}>{copied ? "Form link copied" : "Copy the form link"}</button>
      </div>
      <label className="switch small" style={{ marginTop: 10 }}>
        <input type="checkbox" checked={!!settings.intakeMatched} onChange={async e => {
          await store.saveSettings({ ...settings, intakeMatched: e.target.checked });
          await store.addLog({ clientId: client.id, by: "coach", text: e.target.checked ? "Intake matched in Jotform" : "Intake un-matched" });
          onChange();
        }} /> Matched to their Jotform answers
      </label>
      {!hasProgram && <p className="small mute" style={{ margin: "8px 0 0" }}>When it's matched, add their program below.</p>}
    </div>
  );
}

/* ---------- total activity ---------- */

function ActivitySummary({ sessions, workouts, activities }: { sessions: Session[]; workouts: Workout[]; activities: Activity[] }) {
  const byW = new Map(workouts.map(w => [w.id, w]));
  const weeks = [0, 1, 2, 3].map(k => {
    const start = addDays(fromYmd(weekStart()), -7 * k), end = addDays(start, 7);
    const inWk = (d: string) => d >= ymd(start) && d < ymd(end);
    const gym = sessions.filter(s => s.done && inWk(s.date)).reduce((n, s) => n + (byW.get(s.workoutId)?.minutes || 0), 0);
    const acts = activities.filter(a => inWk(a.date));
    const other = acts.reduce((n, a) => n + a.minutes, 0);
    const hard = acts.filter(a => a.intensity === 3).length;
    return { label: k === 0 ? "This week" : k === 1 ? "Last week" : fmtDate(start, { month: "short", day: "numeric" }), gym, other, hard, acts };
  });
  const max = Math.max(60, ...weeks.map(w => w.gym + w.other));
  const recent = activities.slice(0, 6);
  return (
    <div className="card flat" style={{ marginBottom: 16 }}>
      <h3>Total activity</h3>
      <p className="small mute" style={{ margin: "4px 0 10px" }}>Program workouts plus what they log outside the gym. Weigh hard classes when you approve heavier weeks.</p>
      <div className="stack" style={{ marginTop: 0 }}>
        {weeks.map(w => (
          <div key={w.label} className="actweek">
            <span className="small">{w.label}</span>
            <span className="bar" aria-hidden="true"><i className="g" style={{ width: (w.gym / max) * 100 + "%" }} /><i className="o" style={{ width: (w.other / max) * 100 + "%" }} /></span>
            <span className="small"><b>{fmtMins(w.gym + w.other)}</b>{w.other ? <span className="mute"> · {fmtMins(w.other)} outside{w.hard ? `, ${w.hard} hard` : ""}</span> : null}</span>
          </div>
        ))}
      </div>
      <p className="small mute" style={{ margin: "8px 0 0" }}><span className="key g" /> Program <span className="key o" style={{ marginLeft: 10 }} /> Outside the gym</p>
      {recent.length > 0 && (
        <ul className="actlist">
          {recent.map(a => <li key={a.id}><b>{a.type}</b> · {fmtMins(a.minutes)} · {INTENSITY[a.intensity]}<span className="mute"> · {fmtDate(fromYmd(a.date))}</span>{a.note ? <div className="mute">“{a.note}”</div> : null}</li>)}
        </ul>
      )}
    </div>
  );
}

/* ---------- mobility check ---------- */

function MobilityPanel({ checks, settings }: { checks: MobilityCheck[]; settings: ClientSettings }) {
  const st = checkState(checks, settings);
  if (st.state === "off" && !checks.length) return null;
  const tag = st.state === "off" ? <span className="tag">Off</span>
    : st.state === "baseline" ? <span className="tag">Not done yet</span>
    : st.state === "due" ? <span className="tag warn">Due</span>
    : <span className="tag ok">Next {fmtDate(st.next, { month: "short", day: "numeric" })}</span>;
  const notes = checks.filter(c => c.note).slice(0, 3);
  return (
    <div className="card flat" style={{ marginBottom: 16 }}>
      <div className="row"><h3 className="grow">Mobility check</h3>{tag}</div>
      {checks.length ? <div style={{ marginTop: 8 }}><MobilityTable checks={checks} units={settings.units} /></div>
        : <p className="small mute" style={{ margin: "6px 0 0" }}>They get a card on their home screen to do their first one (5 tests, about 5 minutes). Then every 8 weeks.</p>}
      {notes.map(c => <p key={c.id} className="small" style={{ margin: "8px 0 0" }}>“{c.note}” <span className="mute">· {fmtDate(fromYmd(c.date), { month: "short", day: "numeric" })}</span></p>)}
    </div>
  );
}

/* ---------- settings ---------- */

function Settings({ s, autoProtein, onSaved }: { s: ClientSettings; autoProtein?: number; onSaved: () => void }) {
  const [x, setX] = useState<ClientSettings>(s);
  const [msg, setMsg] = useState("");
  const set = (p: Partial<ClientSettings>) => { setX(v => ({ ...v, ...p })); setMsg(""); };
  const save = async () => {
    if (x.units !== s.units) {
      const eg = `${s.units === "kg" ? 60 : 135} ${s.units} → ${convertLoad(s.units === "kg" ? 60 : 135, s.units, x.units, "barbell")} ${x.units}`;
      if (!confirm(`Switch to ${x.units}? Their program weights and everything they've logged convert too (e.g. ${eg}).`)) { setMsg("Units not changed"); return; }
      await switchClientUnits(x.clientId, s.units, x.units);
    }
    await store.saveSettings(x);
    const diff: string[] = [];
    if (x.painEnabled !== s.painEnabled) diff.push(`pain tracking ${x.painEnabled ? "on" : "off"}`);
    if (JSON.stringify(x.painLimits) !== JSON.stringify(s.painLimits)) diff.push(`pain limits: ${x.painLimits.map(p => `${p.area} ≤${p.max}`).join(", ") || "none"}`);
    if (x.autoApplyToday !== s.autoApplyToday) diff.push(`today's changes ${x.autoApplyToday ? "apply right away" : "wait for approval"}`);
    if (x.units !== s.units) diff.push(`units ${x.units}`);
    if (x.rules !== s.rules) diff.push("rules updated");
    if ((x.tags || []).join() !== (s.tags || []).join()) diff.push(`tags: ${(x.tags || []).join(", ") || "none"}`);
    if ((x.checkinDay ?? 0) !== (s.checkinDay ?? 0) || !!x.checkinsOff !== !!s.checkinsOff) diff.push(x.checkinsOff ? "weekly check-in off" : `weekly check-in on ${DAYS[x.checkinDay ?? 0]}`);
    if (!!x.trackActivities !== !!s.trackActivities) diff.push(`activity outside the gym ${x.trackActivities ? "shown" : "hidden"}`);
    if (!!x.mobilityChecksOff !== !!s.mobilityChecksOff) diff.push(`mobility check ${x.mobilityChecksOff ? "off" : "on (every 8 weeks)"}`);
    if (x.weightGoal !== s.weightGoal) diff.push(`weight goal ${x.weightGoal || "none"}`);
    if (x.proteinTarget !== s.proteinTarget) diff.push(`daily protein goal ${x.proteinTarget ? x.proteinTarget + " g" : "from body weight"}`);
    if (diff.length) await store.addLog({ clientId: x.clientId, by: "coach", text: "Settings · " + diff.join("; ") });
    setMsg("Saved"); onSaved();
  };
  return (
    <div className="card stack">
      <h3>Settings</h3>
      <label className="f">Tags
        <input type="text" placeholder="e.g. 1:1, 3-Day, Online" defaultValue={(x.tags || []).join(", ")}
          onChange={e => set({ tags: [...new Set(e.target.value.split(",").map(t => t.trim()).filter(Boolean))] })} />
      </label>
      <p className="small mute" style={{ margin: 0 }}>Comma-separated. Filter your client list by these.</p>
      <label className="switch"><input type="checkbox" checked={x.painEnabled} onChange={e => set({ painEnabled: e.target.checked })} /> Pain tracking</label>
      <p className="small mute" style={{ margin: 0 }}>Off: hidden. The client only sees a small "Something hurts?" link. On: pain check before each session and a Pain button on every exercise.</p>
      {x.painEnabled && (
        <div className="stack">
          {x.painLimits.map((p, i) => (
            <div key={i} className="row">
              <input type="text" className="grow" style={{ width: "auto" }} aria-label="Area" value={p.area} onChange={e => set({ painLimits: x.painLimits.map((q, k) => k === i ? { ...q, area: e.target.value } : q) })} />
              <span className="small">max</span>
              <input type="number" min={0} max={10} style={{ width: 70 }} aria-label="Max pain" value={p.max} onChange={e => set({ painLimits: x.painLimits.map((q, k) => k === i ? { ...q, max: Number(e.target.value) } : q) })} />
              <button className="link" onClick={() => set({ painLimits: x.painLimits.filter((_, k) => k !== i) })}>Remove</button>
            </div>
          ))}
          <button className="btn ghost small" style={{ alignSelf: "flex-start" }} onClick={() => set({ painLimits: [...x.painLimits, { area: "knee", max: 3 }] })}>+ Pain limit</button>
        </div>
      )}
      <label className="f">Weekly check-in
        <select value={x.checkinsOff ? "off" : String(x.checkinDay ?? 0)} onChange={e => set(e.target.value === "off" ? { checkinsOff: true } : { checkinsOff: false, checkinDay: Number(e.target.value) })}>
          {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
          <option value="off">Off</option>
        </select>
      </label>
      <p className="small mute" style={{ margin: 0 }}>Pops up when they open the app that day; a catch-up card for two days after.</p>
      <label className="switch"><input type="checkbox" checked={!!x.trackActivities} onChange={e => set({ trackActivities: e.target.checked })} /> Track activity outside the gym</label>
      <p className="small mute" style={{ margin: 0 }}>For clients who also do pilates, yoga, climbing, swimming, boxing, dance and so on. On: an "Outside the gym" log on their home screen. Off: they only see a small link, and it turns on by itself once they log something.</p>
      <div className="row">
        <label className="f grow">Daily protein goal (g)
          <input type="number" inputMode="numeric" min={0} max={400} placeholder={autoProtein ? `${autoProtein} (from body weight)` : "from body weight"} value={x.proteinTarget ?? ""}
            onChange={e => set({ proteinTarget: e.target.value === "" ? undefined : Math.max(0, Math.round(Number(e.target.value))) })} />
        </label>
        <label className="f grow">Body weight goal
          <select value={x.weightGoal || ""} onChange={e => set({ weightGoal: (e.target.value || undefined) as ClientSettings["weightGoal"] })}>
            <option value="">None</option><option value="lose">Lose</option><option value="gain">Gain</option><option value="maintain">Maintain</option>
          </select>
        </label>
      </div>
      <p className="small mute" style={{ margin: 0 }}>Every client gets a daily protein goal and the check-in asks how many days they hit it. Leave it empty to use about 0.8 g per lb of body weight from their latest check-in. Weight goal is only for clients working on their weight: Lose or Gain flags weight that hasn't moved in 3 weeks.</p>
      <label className="switch"><input type="checkbox" checked={!x.mobilityChecksOff} onChange={e => set({ mobilityChecksOff: !e.target.checked })} /> Mobility check every 8 weeks</label>
      <p className="small mute" style={{ margin: 0 }}>Five quick tests (ankles, toe touch, deep squat, sit to stand, arms up the wall). A card on their home screen when it's due; results on their page and yours.</p>
      <label className="switch"><input type="checkbox" checked={x.autoApplyToday} onChange={e => set({ autoApplyToday: e.target.checked })} /> Apply today's check-in changes right away</label>
      <p className="small mute" style={{ margin: 0 }}>Only affects that day's session (lighter, shorter, travel, pain swaps). You still see each one. Changes to the program always wait for your approval.</p>
      <label className="f">Units
        <select value={x.units} onChange={e => set({ units: e.target.value as "kg" | "lb" })}><option value="kg">kg</option><option value="lb">lb</option></select>
      </label>
      <p className="small mute" style={{ margin: 0 }}>Every weight they see is in this unit. Changing it converts their program and their logged weights.</p>
      <label className="f">Rules for this client
        <textarea value={x.rules} onChange={e => set({ rules: e.target.value })} placeholder="e.g. No overhead pulling until the shoulder settles" />
      </label>
      <div className="row"><button className="btn small" onClick={save}>Save settings</button><span className="small">{msg}</span></div>
    </div>
  );
}

/* ---------- program ---------- */

function ProgramView({ program, workouts, sessions, units, clientId, onChange }: {
  program: Program; workouts: Workout[]; sessions: Session[];
  units: string; clientId: string; onChange: () => void;
}) {
  const [week, setWeek] = useState(1);
  const [editing, setEditing] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [preview, setPreview] = useState<Workout | null>(null);
  const ws = workouts.filter(w => w.week === week).sort((a, b) => a.day - b.day);
  return (
    <div className="stack" style={{ marginTop: 10 }}>
      <div className="row">
        <div className="grow"><b>{program.title}</b><div className="small mute">Starts {fmtDate(workoutDate(program.startDate, 1, 1))} · {program.weeks} weeks</div></div>
        <button className="link" onClick={async () => {
          if (!confirm(`Delete "${program.title}" and all its workouts?`)) return;
          await store.deleteProgram(program.id);
          await store.addLog({ clientId, by: "coach", text: `Deleted program ${program.title}` });
          onChange();
        }}>Delete</button>
      </div>
      <UnitsFix program={program} workouts={workouts} units={units as "kg" | "lb"} clientId={clientId} onChange={onChange} />
      <div className="chips">
        {Array.from({ length: program.weeks }, (_, i) => (
          <button key={i} className="chip" aria-pressed={week === i + 1} onClick={() => setWeek(i + 1)}>W{i + 1}</button>
        ))}
      </div>
      {preview && <PhonePreview w={{ ...preview, eyebrow: `Week ${preview.week} · ${fmtDate(workoutDate(program.startDate, preview.week, preview.day))}` }} units={units as "kg" | "lb"} onClose={() => setPreview(null)} />}
      {ws.map(w => {
        const s = sessions.find(x => x.workoutId === w.id);
        return (
          <div key={w.id} className="card flat">
            <div className="row">
              <div className="grow">
                <div className="eyebrow">{fmtDate(workoutDate(program.startDate, w.week, w.day))}</div>
                <h3 style={{ marginTop: 4 }}>{w.title}</h3>
              </div>
              {s?.done ? <span className="tag dark">Done{s.mode !== "normal" ? " · " + s.mode : ""}</span> : null}
              <button className="btn ghost small" onClick={() => setPreview(preview?.id === w.id ? null : w)} aria-pressed={preview?.id === w.id}>Preview</button>
              <button className="btn ghost small" onClick={() => { setViewing(null); setEditing(editing === w.id ? null : w.id); }}>{editing === w.id ? "Close" : "Edit"}</button>
            </div>
            {s?.pain?.length ? <p className="small" style={{ color: "var(--warn)" }}>Pain: {s.pain.map(p => `${p.area} ${p.score}/10`).join(", ")}</p> : null}
            {s?.note ? <p className="small" style={{ margin: "6px 0 0" }}>“{s.note}”</p> : null}
            {s && (s.done || Object.keys(s.logs).length > 0) && editing !== w.id && (
              <button className="link small" onClick={() => setViewing(viewing === w.id ? null : w.id)}>{viewing === w.id ? "Hide what they did" : "What they did"}</button>
            )}
            {viewing === w.id && s && editing !== w.id && <SessionView s={s} units={units} />}
            {editing === w.id
              ? <WorkoutEditor w={w} units={units} clientId={clientId} onSaved={() => { setEditing(null); onChange(); }} />
              : <ul className="small" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                  {w.blocks.flatMap(b => b.items).filter(i => !i.warmup).map(i => (
                    <li key={i.id}>{i.locked ? "🔒 " : ""}{i.name} · {i.sets}×{i.reps}{i.load != null ? ` @ ${i.load} ${units}` : ""}</li>
                  ))}
                </ul>}
          </div>
        );
      })}
    </div>
  );
}

/** For a program whose weights were typed in the other unit: convert the numbers, or switch the client's units. */
function UnitsFix({ program, workouts, units, clientId, onChange }: { program: Program; workouts: Workout[]; units: "kg" | "lb"; clientId: string; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const other = units === "kg" ? "lb" : "kg";
  const sample = workouts.flatMap(w => w.blocks.flatMap(b => b.items)).filter(i => i.load != null && !i.warmup).sort((a, b) => (b.load ?? 0) - (a.load ?? 0))[0];
  if (!sample) return null;
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); setOpen(false); onChange(); } finally { setBusy(false); } };
  return (
    <div className="small">
      <span className="mute">Weights in {units} (heaviest: {sample.name} {sample.load} {units}). </span>
      <button className="link small" onClick={() => setOpen(!open)}>{open ? "Close" : "Wrong unit?"}</button>
      {open && (
        <div className="card flat" style={{ marginTop: 8, display: "grid", gap: 6, justifyItems: "start" }}>
          <button className="btn ghost small" disabled={busy} onClick={() => run(() => convertProgramUnits(clientId, workouts, other, units, program.title))}>
            These numbers are {other}: convert to {units}
          </button>
          <span className="mute">{sample.name}: {sample.load} {other} → {convertLoad(sample.load!, other, units, sample.equipment)} {units}. Only this program changes.</span>
          <button className="btn ghost small" disabled={busy} style={{ marginTop: 6 }} onClick={() => run(async () => {
            const st = await store.getSettings(clientId);
            await store.saveSettings({ ...st, units: other });
            await store.addLog({ clientId, by: "coach", text: `Settings · units ${other} (program numbers were already ${other})` });
          })}>
            They train in {other}: switch them to {other}
          </button>
          <span className="mute">The numbers stay; the label becomes {other} everywhere for this client.</span>
        </div>
      )}
    </div>
  );
}

const SCALE = ["", "1", "2", "3", "4", "5"];
const fmtSet = (l: SetLog, units = "kg") => l.sec != null || l.dist != null
  ? [l.type ? TYPE_NAME[l.type] : null, l.sec != null ? fmtClock(l.sec) : null, l.dist != null ? `${l.dist} ${units === "kg" ? "km" : "mi"}` : null, l.hr ? `${l.hr} bpm` : null, l.rpe != null ? `effort ${l.rpe}` : null].filter(Boolean).join(" · ")
  : fmtSetLift(l);
const fmtSetLift = (l: SetLog) => `${typePrefix(l)}${l.side ? l.side + " " : ""}${l.weight ?? "—"}×${l.reps ?? "?"}${l.rpe != null ? " @" + l.rpe : ""}${l.failed ? " ✗" : ""}${l.drop?.weight ? ` → drop ${l.drop.weight}×${l.drop.reps ?? "?"}` : ""}`;
const PUMP = ["none", "mild", "good", "amazing"], SORE = ["never sore", "healed early", "healed on time", "still sore"], LOADW = ["easy", "just right", "pushed limits", "too much"];

function SessionView({ s, units }: { s: Session; units: string }) {
  const r = s.readiness;
  return (
    <div className="stack small" style={{ marginTop: 10 }}>
      {r ? (
        <div className="mute">Check-in: sleep {SCALE[r.sleep]}/5 · energy {SCALE[r.energy]}/5 · soreness {SCALE[r.soreness]}/5 · {r.minutes} min · {r.location}</div>
      ) : <div className="mute">Skipped the check-in</div>}
      {s.todayChanges.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{s.todayChanges.map((c, i) => <li key={i}>{c}</li>)}</ul>}
      <table className="logt">
        <tbody>
          {s.blocks.flatMap(b => b.items).filter(i => !i.warmup).map(i => {
            const logs = (s.logs[i.id] || []).filter(l => l && (l.weight != null || l.reps != null || l.sec != null || l.dist != null || l.rpe != null));
            const skipped = s.skipped?.includes(i.id);
            return (
              <tr key={i.id}>
                <th>{i.name}<div className="mute">{i.sets}×{i.reps}{i.load != null ? ` @ ${i.load} ${units}` : ""}</div></th>
                <td>{skipped ? <span style={{ color: "var(--warn)" }}>Stopped (pain)</span> : logs.length ? logs.map(l => fmtSet(l, units)).join(", ") : <span className="mute">Not logged</span>}
                  {s.range?.[i.id] === "short" && <div style={{ color: "var(--warn)" }}>Range cut short on some reps: weight held</div>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {(() => {
        const mob = s.blocks.flatMap(b => b.items).filter(i => s.feel?.[i.id]);
        if (!mob.length) return null;
        const FEEL = { hard: "hard to hold", right: "just right", easy: "easy, in control" } as const;
        return (
          <div>
            <b>Mobility</b>
            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
              {mob.map(i => { const l = ladderFor(i); return <li key={i.id}>{i.name}{l ? ` · level ${levelOf(i, l) + 1} (${splitStep(l[levelOf(i, l)]).title})` : ""}: {FEEL[s.feel![i.id]]}</li>; })}
            </ul>
          </div>
        );
      })()}
      {s.feedback?.length ? (
        <div>
          <b>Feedback</b>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
            {s.feedback.map(f => <li key={f.muscle} style={{ textTransform: "capitalize" }}>{f.muscle}: pump {PUMP[f.pump]}, {SORE[f.soreness]}, {LOADW[f.workload]}{f.jointPain ? ", joints hurt" : ""}</li>)}
          </ul>
        </div>
      ) : null}
      {!s.done && <div className="mute">Not finished yet.</div>}
    </div>
  );
}

function WorkoutEditor({ w, units, clientId, onSaved }: { w: Workout; units: string; clientId: string; onSaved: () => void }) {
  const [x, setX] = useState<Workout>(JSON.parse(JSON.stringify(w)));
  const setRx = (id: string, p: Partial<Rx>) => setX(v => ({ ...v, blocks: v.blocks.map(b => ({ ...b, items: b.items.map(i => i.id === id ? { ...i, ...p } : i) })) }));
  const save = async () => {
    const before = new Map(w.blocks.flatMap(b => b.items).map(i => [i.id, i]));
    const lines: string[] = [];
    for (const i of x.blocks.flatMap(b => b.items)) {
      const o = before.get(i.id); if (!o) continue;
      const ch: string[] = [];
      if (o.sets !== i.sets) ch.push(`${o.sets}→${i.sets} sets`);
      if (o.reps !== i.reps) ch.push(`reps ${o.reps}→${i.reps}`);
      if (o.load !== i.load) ch.push(`${o.load ?? "—"}→${i.load ?? "—"} ${units}`);
      if (!!o.locked !== !!i.locked) ch.push(i.locked ? "locked" : "unlocked");
      if (ch.length) lines.push(`${i.name}: ${ch.join(", ")}`);
    }
    await store.saveWorkout(x);
    if (lines.length) await store.addLog({ clientId, by: "coach", text: `Edited Week ${w.week} ${w.title} · ${lines.join("; ")}` });
    onSaved();
  };
  return (
    <div className="stack" style={{ marginTop: 10 }}>
      {x.blocks.flatMap(b => b.items).filter(i => !i.warmup).map(i => (
        <div key={i.id} className="card flat stack">
          <b>{i.name}</b>
          <div className="row small">
            <label>Sets <input type="number" min={1} max={10} style={{ width: 64 }} value={i.sets} onChange={e => setRx(i.id, { sets: Number(e.target.value) })} /></label>
            <label>Reps <input type="text" style={{ width: 80 }} value={i.reps} onChange={e => setRx(i.id, { reps: e.target.value })} /></label>
            <label>{units} <input type="number" step="0.5" style={{ width: 80 }} value={i.load ?? ""} onChange={e => setRx(i.id, { load: e.target.value === "" ? undefined : Number(e.target.value) })} /></label>
          </div>
          <label className="switch small"><input type="checkbox" checked={!!i.locked} onChange={e => setRx(i.id, { locked: e.target.checked })} /> Lock (the app never suggests changes to this one)</label>
        </div>
      ))}
      <button className="btn small" onClick={save}>Save workout</button>
    </div>
  );
}

/* ---------- copy ---------- */

function CopyProgram({ program, workouts, from, clients, units, onDone }: {
  program: Program; workouts: Workout[]; from: Profile; clients: Profile[]; units: "kg" | "lb"; onDone: () => void;
}) {
  const nextMonday = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return addDays(d, ((8 - d.getDay()) % 7) || 7); })();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(from.id);
  const [start, setStart] = useState(ymd(nextMonday));
  const [title, setTitle] = useState(program.title);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setMsg(null);
    try {
      const target = clients.find(c => c.id === to)!;
      const toUnits = to === from.id ? units : (await store.getSettings(to)).units;
      const ws = workouts.map(({ id: _id, programId: _p, ...w }) => ({
        ...w, blocks: convertBlocks(w.blocks.map(b => ({ ...b, items: b.items.map(i => ({ ...JSON.parse(JSON.stringify(i)), id: uid() })) })), units, toUnits),
      }));
      await store.createProgram({ clientId: to, title: title.trim() || program.title, startDate: start, weeks: program.weeks }, ws);
      await store.addLog({ clientId: to, by: "coach", text: `Added program ${title} (copied from ${target.id === from.id ? "their last program" : from.name}, starts ${start})` });
      setMsg(to === from.id ? "Copied. The new program is now the one they see." : `Copied to ${target.name}${toUnits !== units ? ` (weights converted to ${toUnits})` : ""}.`);
      setOpen(false); onDone();
    } catch (e: any) { setMsg(e?.message || String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="card flat stack" style={{ marginTop: 20 }}>
      <div className="row"><h3 className="grow">Copy this program</h3><button className="link" onClick={() => setOpen(!open)}>{open ? "Hide" : "Open"}</button></div>
      {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
      {open && (<>
        <p className="small mute" style={{ margin: 0 }}>Run it again with a new start date, or give it to another client. Weights and sets copy as they are now, including any changes you've approved.</p>
        <label className="f">For
          <select value={to} onChange={e => setTo(e.target.value)}>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}{c.id === from.id ? " (this client)" : ""}</option>)}
          </select>
        </label>
        <label className="f">Title <input type="text" value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label className="f">Starts <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <button className="btn small" disabled={busy || !start} onClick={run}>{busy ? "Copying…" : "Copy program"}</button>
      </>)}
    </div>
  );
}

/* ---------- import ---------- */

const EXAMPLE = `{
  "title": "Winter Strength",
  "startDate": "2026-12-01",
  "weeks": 4,
  "workouts": [
    { "week": 1, "day": 1, "title": "Full-Body Strength", "minutes": 60,
      "blocks": [
        { "title": "Main strength", "items": [
          { "name": "Goblet squat", "muscles": ["quads","glutes"], "equipment": "kettlebell",
            "sets": 3, "reps": "8-10", "load": 16, "rpe": 7, "restSec": 90,
            "painAreas": ["knee"], "swaps": ["Box squat"], "travelSwap": "Hotel DB goblet squat",
            "cue": "Sit straight down for 3 seconds, pause, stand up." }
        ] }
      ] }
  ]
}`;

function ImportProgram({ clientId, onDone, hasProgram }: { clientId: string; onDone: () => void; hasProgram: boolean }) {
  const [open, setOpen] = useState(!hasProgram);
  const [mode, setMode] = useState<"library" | "paste">("library");
  const [text, setText] = useState("");
  const [slug, setSlug] = useState("");
  const [start, setStart] = useState(nextMonday());
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: lib } = useLibrary();
  const picked = lib?.find(x => x.slug === slug)?.p;
  const run = async () => {
    setErr(null); setBusy(true);
    try {
      if (mode === "library") {
        if (!picked) throw new Error("Pick a program.");
        await assignProgram(clientId, picked, { startDate: start, setUnits: true, from: "your library" });
      } else {
        const j = JSON.parse(text);
        await assignProgram(clientId, j, { startDate: j.startDate || start, setUnits: !!j.units });
        setText("");
      }
      setOpen(false); onDone();
    } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="card flat stack" style={{ marginTop: 20 }}>
      <div className="row"><h3 className="grow">Add a program</h3><button className="link" onClick={() => setOpen(!open)}>{open ? "Hide" : "Open"}</button></div>
      {open && (<>
        <div className="chips" role="group" aria-label="Where from">
          <button className="chip" aria-pressed={mode === "library"} onClick={() => setMode("library")}>From your library</button>
          <button className="chip" aria-pressed={mode === "paste"} onClick={() => setMode("paste")}>Paste</button>
        </div>
        {mode === "library" ? (<>
          <label className="f">Program
            <select value={slug} onChange={e => { setSlug(e.target.value); setStart(defaultStart(lib?.find(x => x.slug === e.target.value)?.p)); }}>
              <option value="">{lib ? "Choose…" : "Loading…"}</option>
              {lib?.map(({ slug: s, p }) => { const st = programStats(p); return <option key={s} value={s}>{p.title} · {st.weeks} wk · {st.perWeek}/wk</option>; })}
            </select>
          </label>
          {picked?.description && <p className="small mute" style={{ margin: 0 }}>{picked.description}</p>}
          <label className="f">Starts <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
          {picked?.units && <p className="small mute" style={{ margin: 0 }}>Weights are in {picked.units}. A new client switches to {picked.units}; a client who's already training keeps their units and the weights are converted.</p>}
        </>) : (<>
          <p className="small mute" style={{ margin: 0 }}>Paste a program in this format. Claude can write it for you from any log or plan. The newest program is the one the client sees.</p>
          <textarea style={{ minHeight: 200, fontFamily: "ui-monospace, monospace", fontSize: 12 }} value={text} onChange={e => setText(e.target.value)} placeholder={EXAMPLE} />
        </>)}
        {err && <p className="small" style={{ color: "var(--warn)" }}>{err}</p>}
        <button className="btn small" disabled={busy || (mode === "paste" ? !text.trim() : !slug)} onClick={run}>{busy ? "Adding…" : "Add program"}</button>
      </>)}
    </div>
  );
}
