import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type {
  Block, ClientSettings, Exercise as LibExercise, Feel, MuscleFeedback, Profile, Readiness, Rx, Session, SetLog, Suggestion, Workout,
} from "../../lib/types";
import { ladderFor, levelOf, splitStep } from "../../lib/mobility";
import { exKey, store } from "../../lib/store";
import ExerciseDemo from "../ExerciseDemo";
import WorkoutOverview from "../WorkoutOverview";
import { warmupDoneToday } from "../../lib/warmup";
import CardioLog from "./Cardio";
import { finishSession, startSession } from "../../lib/actions";
import { fmtClock, painSwap, parseReps, trainedMuscles, type PR } from "../../lib/engine";
import { extractFrames } from "../../lib/frames";
import { notify } from "../../lib/push";
import { fmtDate, uid, workoutDate } from "../../lib/util";
import { Chips, Err, Loading, useLoad, useSync } from "../common";

const AREAS = ["knee", "shoulder", "low back", "hip", "elbow", "wrist", "ankle", "neck"];

export default function WorkoutPage({ me }: { me: Profile }) {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, error } = useLoad(async () => {
    const [workouts, settings, programs, sessions, library] = await Promise.all([
      store.listWorkouts(me.id), store.getSettings(me.id), store.listPrograms(me.id), store.listSessions(me.id),
      store.listExercises().catch(() => [] as LibExercise[]), // library is optional: workouts still load without it
    ]);
    const lib = new Map(library.map(e => [exKey(e.name), e]));
    const w = workouts.find(x => x.id === id);
    if (!w) throw new Error("Workout not found");
    const program = programs.find(p => p.id === w.programId)!;
    // last time this slot was trained, for "last time" hints
    const prevW = workouts.filter(x => x.week < w.week && (x.day === w.day || x.title === w.title)).sort((a, b) => b.week - a.week)[0];
    const prev = prevW ? sessions.find(s => s.workoutId === prevW.id) : undefined;
    const session = sessions.find(s => s.workoutId === w.id) || null;
    return { w, settings, program, prev, session, prevW, lib };
  }, [id, me.id]);
  const [session, setSession] = useState<Session | null>(null);
  const [stage, setStage] = useState<"overview" | "check" | "train" | "feedback" | "done">("overview");
  const [filed, setFiled] = useState<Suggestion[]>([]);
  const [prs, setPrs] = useState<PR[]>([]);

  useEffect(() => {
    if (!data) return;
    setSession(data.session);
    setStage(data.session?.done ? "done" : data.session ? "train" : "overview"); // a session only exists once they've started
  }, [data]);

  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;
  const { w, settings, program, prev, prevW, lib } = data;
  const date = workoutDate(program.startDate, w.week, w.day);

  if (stage === "overview") {
    return (
      <WorkoutOverview title={w.title} minutes={w.minutes} blocks={w.blocks} units={settings.units} lib={lib} note={w.note}
        eyebrow={`Week ${w.week} · ${fmtDate(date)}`} onBack={() => nav("/")} onStart={() => setStage("check")}
        warmupLink={warmupDoneToday() ? undefined : () => nav("/warmup")} />
    );
  }

  return (
    <div>
      <div className="hero">
        <Link to="/" className="link">← Back</Link>
        <div className="eyebrow" style={{ marginTop: 12 }}>Week {w.week} · {fmtDate(date)} · ~{w.minutes} min</div>
        <h1 style={{ marginTop: 4 }}>{w.title}</h1>
        {session && session.mode !== "normal" && <span className="tag dark" style={{ marginTop: 8 }}>{modeName[session.mode]}</span>}
      </div>

      {stage === "check" && (
        <ReadinessForm w={w} settings={settings} onDone={async r => {
          const s = await startSession(me.id, w, r);
          setSession(s); setStage("train");
        }} />
      )}
      {stage === "train" && session && (
        <Train session={session} setSession={setSession} settings={settings} prev={prev} prevW={prevW} lib={lib}
          onFinish={() => setStage(session.done ? "done" : "feedback")} />
      )}
      {stage === "feedback" && session && (
        <Feedback session={session} onDone={async fb => {
          const s = { ...session, feedback: fb };
          const out = await finishSession(s, w);
          notify("coach", `${me.name.split(" ")[0]} finished ${w.title}`, [
            out.prs.length ? `PR: ${out.prs.map(p => p.name).join(", ")}` : null,
            s.pain.length ? `Pain: ${s.pain.map(p => `${p.area} ${p.score}/10`).join(", ")}` : null,
            out.suggestions.length ? `${out.suggestions.length} change${out.suggestions.length > 1 ? "s" : ""} to review` : null,
            s.note || null,
          ].filter(Boolean).join(" · ") || "Workout done.", "/coach/review");
          setSession(s); setFiled(out.suggestions); setPrs(out.prs); setStage("done");
        }} />
      )}
      {stage === "done" && session && <Done session={session} filed={filed} prs={prs} units={settings.units} onReopen={() => setStage("train")} />}
    </div>
  );
}

const modeName = { normal: "Normal", light: "Lighter today", short: "Short version", travel: "Travel version" } as const;

/* ---------- readiness check ---------- */

function ReadinessForm({ w, settings, onDone }: { w: Workout; settings: ClientSettings; onDone: (r: Readiness | undefined) => void }) {
  const [r, setR] = useState<Readiness>({ sleep: 3, energy: 3, soreness: 2, minutes: w.minutes, location: "gym", pain: [] });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Readiness>) => setR(x => ({ ...x, ...p }));
  const scale = (lo: string, hi: string) => [1, 2, 3, 4, 5].map(v => ({ v, t: v === 1 ? `1 ${lo}` : v === 5 ? `5 ${hi}` : String(v) }));
  const areas = Array.from(new Set([...(settings.painLimits || []).map(p => p.area), ...w.blocks.flatMap(b => b.items.flatMap(i => i.painAreas || []))]));
  const go = async (x: Readiness | undefined) => { setBusy(true); try { await onDone(x); } finally { setBusy(false); } };

  return (
    <div className="card stack">
      <h2>Quick check-in</h2>
      <p className="small mute" style={{ margin: 0 }}>30 seconds. Your session adjusts to today.</p>
      <div><b>Sleep last night</b><Chips label="Sleep" value={r.sleep} onChange={v => set({ sleep: v })} options={scale("awful", "great")} /></div>
      <div><b>Energy</b><Chips label="Energy" value={r.energy} onChange={v => set({ energy: v })} options={scale("drained", "great")} /></div>
      <div><b>Soreness</b><Chips label="Soreness" value={r.soreness} onChange={v => set({ soreness: v })} options={scale("none", "very")} /></div>
      <div><b>Time you have</b><Chips label="Time" value={r.minutes} onChange={v => set({ minutes: v })}
        options={[20, 30, 45, 60, 75, 90].filter(m => m <= Math.max(w.minutes, 30) + 15).map(m => ({ v: m, t: m + " min" }))} /></div>
      <div><b>Where are you training?</b><Chips label="Location" value={r.location} onChange={v => set({ location: v })}
        options={[{ v: "gym", t: "Gym" }, { v: "hotel", t: "Hotel gym" }, { v: "home", t: "Home" }]} /></div>
      {settings.painEnabled && (
        <div className="card flat stack">
          <b>Pain check</b>
          <p className="small mute" style={{ margin: 0 }}>0 = nothing, 10 = worst. Your limits: {(settings.painLimits || []).map(p => `${p.area} ${p.max}`).join(", ") || "3 for everything"}.</p>
          {(areas.length ? areas : ["knee", "shoulder"]).map(a => {
            const cur = r.pain?.find(p => p.area === a)?.score ?? 0;
            return (
              <div key={a}>
                <span style={{ textTransform: "capitalize", fontWeight: 700 }}>{a}</span>
                <Chips label={`${a} pain`} value={cur} onChange={v => set({ pain: [...(r.pain || []).filter(p => p.area !== a), { area: a, score: v }] })}
                  options={[0, 1, 2, 3, 4, 5, 6, 8, 10].map(v => ({ v, t: String(v) }))} />
              </div>
            );
          })}
        </div>
      )}
      <button className="btn block" disabled={busy} onClick={() => go(r)}>{busy ? "Setting up…" : "Start workout"}</button>
      <button className="link" onClick={() => go(undefined)}>Skip the check-in</button>
    </div>
  );
}

/* ---------- training ---------- */

function Train({ session, setSession, settings, prev, prevW, lib, onFinish }: {
  session: Session; setSession: (s: Session) => void; settings: ClientSettings;
  prev?: Session; prevW?: Workout; lib: Map<string, LibExercise>; onFinish: () => void;
}) {
  const timer = useRef<number>();
  const [saved, setSaved] = useState(true);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const sync = useSync();
  const update = (fn: (s: Session) => Session) => {
    const next = fn(JSON.parse(JSON.stringify(session)));
    setSession(next); setSaved(false);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => store.saveSession(next).then(() => { setSaved(true); setSaveErr(null); }).catch(e => setSaveErr(String(e?.message || e))), 500);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const [rest, setRest] = useState<{ until: number; total: number; label: string } | null>(null);
  const startRest = (rx: Rx, b: Block) => {
    // in a superset, go straight to the next move; rest after the last one
    const last = b.items[b.items.length - 1];
    const src = b.superset && last.id !== rx.id ? null : b.superset ? (b.items.find(i => i.restSec)?.restSec ?? rx.restSec) : rx.restSec;
    if (!src) { if (b.superset) setRest(null); return; }
    setRest({ until: Date.now() + src * 1000, total: src, label: b.superset ? b.title || "Superset" : rx.name });
  };
  const painOn = settings.painEnabled || !!session.painOpened;
  // the welcome-back card already says it's lighter today
  const changesShown = session.comeback != null && !session.done ? session.todayChanges.filter(c => !/Back after \d+ days/.test(c)) : session.todayChanges;

  const lastLogs = (rx: Rx): SetLog[] | undefined => {
    if (!prev || !prevW) return undefined;
    const old = prevW.blocks.flatMap(b => b.items).find(i => i.name === rx.name);
    return old ? prev.logs[old.id] : undefined;
  };

  return (
    <div>
      {session.comeback != null && !session.done && (
        <div className="card dark" style={{ marginBottom: 12 }}>
          <div className="eyebrow" style={{ color: "#bdb9b1" }}>Welcome back</div>
          <h3 style={{ marginTop: 4 }}>Your strength is still there.</h3>
          <p className="small" style={{ margin: "6px 0 0", color: "#d8d4cc" }}>{session.comeback} days off barely touches it. {session.todayChanges.some(c => c.startsWith("Asked Euro"))
            ? "Euro's been asked to start you about 10% lighter today so your joints catch up, then we build straight back."
            : "Today starts about 10% lighter so your joints catch up, then we build straight back."}</p>
        </div>
      )}
      {changesShown.length > 0 && (
        <div className="banner">
          <b>Adjusted for today</b>
          <ul>{changesShown.map((c, i) => <li key={i}>{c}</li>)}</ul>
        </div>
      )}
      {session.blocks.map((b, bi) => (
        <section key={bi}>
          <div className="block-h"><h3>{b.title}</h3>{b.superset && <span className="tag">Superset</span>}</div>
          {b.items.map(rx => (
            <Exercise key={rx.id} rx={rx} session={session} update={update} last={lastLogs(rx)} settings={settings} painOn={painOn} libEx={lib.get(exKey(rx.name))}
              onSetDone={() => startRest(rx, b)} />
          ))}
        </section>
      ))}
      <label className="f" style={{ marginTop: 20 }}>Notes for Euro
        <textarea value={session.note || ""} onChange={e => update(s => ({ ...s, note: e.target.value }))} placeholder="How it felt, sleep, anything to change" />
      </label>
      <p className={`small center${saveErr ? "" : " mute"}`} role="status" style={saveErr ? { color: "var(--warn)" } : undefined}>
        {saveErr ? `Couldn't save: ${saveErr}` : !saved ? "Saving…" : sync.pending ? "Saved on this phone · sends when you have signal" : "Saved"}
      </p>
      <button className="btn block" onClick={() => store.saveSession(session).then(onFinish)}>Finish workout</button>
      {rest && <RestTimer rest={rest} onChange={setRest} />}
    </div>
  );
}

function RestTimer({ rest, onChange }: {
  rest: { until: number; total: number; label: string };
  onChange: (r: { until: number; total: number; label: string } | null) => void;
}) {
  const [now, setNow] = useState(Date.now());
  const buzzed = useRef(false);
  useEffect(() => {
    buzzed.current = false;
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [rest.until]);
  const left = Math.max(0, Math.ceil((rest.until - now) / 1000));
  useEffect(() => {
    if (left > 0 || buzzed.current) return;
    buzzed.current = true;
    try { navigator.vibrate?.([200, 100, 200]); } catch { /* not supported */ }
    const t = window.setTimeout(() => onChange(null), 4000);
    return () => window.clearTimeout(t);
  }, [left, onChange]);
  const pct = Math.min(100, 100 - (left / rest.total) * 100);
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <div className={`resttimer${left === 0 ? " go" : ""}`} role="timer" aria-live={left === 0 ? "assertive" : "off"}>
      <div className="bar" style={{ width: pct + "%" }} />
      <div className="row">
        <div className="grow">
          <div className="small">{left === 0 ? "Rest's up" : "Rest"} · {rest.label}</div>
          <b className="clock">{left === 0 ? "Go" : mmss}</b>
        </div>
        <button className="chip" onClick={() => onChange({ ...rest, until: rest.until + 15000, total: rest.total + 15 })}>+15s</button>
        <button className="chip" onClick={() => onChange(null)}>{left === 0 ? "Close" : "Skip"}</button>
      </div>
    </div>
  );
}

function Exercise({ rx, session, update, last, settings, painOn, libEx, onSetDone }: {
  rx: Rx; session: Session; update: (fn: (s: Session) => Session) => void; last?: SetLog[]; settings: ClientSettings; painOn: boolean;
  libEx?: LibExercise; onSetDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pain, setPain] = useState(false);
  const [fc, setFc] = useState(false);
  const [painMsg, setPainMsg] = useState<string | null>(null);
  const logs = session.logs[rx.id] || [];
  const [collapsed, setCollapsed] = useState(() => allSetsDone(rx, logs));
  const wasDone = useRef(allSetsDone(rx, logs));
  useEffect(() => {
    // fold the exercise away a moment after its last set is ticked
    const now = allSetsDone(rx, logs);
    if (now && !wasDone.current) { const t = window.setTimeout(() => setCollapsed(true), 700); wasDone.current = now; return () => window.clearTimeout(t); }
    wasDone.current = now;
  }, [logs, rx]);
  const skipped = session.skipped?.includes(rx.id);
  const unit = settings.units;
  const rows: { side?: "L" | "R"; i: number }[] = [];
  for (let s = 0; s < rx.sets; s++) {
    if (rx.eachSide) { rows.push({ side: "L", i: rows.length }); rows.push({ side: "R", i: rows.length }); }
    else rows.push({ i: rows.length });
  }
  const setMany = (changes: { i: number; p: Partial<SetLog>; side?: "L" | "R" }[]) => update(s => {
    const arr = [...(s.logs[rx.id] || [])];
    for (const { i, p, side } of changes) arr[i] = { ...(arr[i] || {}), ...p, ...(side ? { side } : {}) };
    return { ...s, logs: { ...s.logs, [rx.id]: arr } };
  });
  const setLog = (i: number, p: Partial<SetLog>, side?: "L" | "R") => setMany([{ i, p, side }]);
  const rxLine = rx.kind === "cardio" ? [
    rx.sets > 1 ? `${rx.sets} × ${rx.reps}` : rx.reps,
    rx.rpe ? `effort ${rx.rpe}/10` : null,
    rx.restSec ? `rest ${rx.restSec}s` : null,
  ].filter(Boolean).join(" · ") : [
    `${rx.sets} × ${rx.reps}${rx.eachSide ? "/side" : ""}`,
    rx.load != null ? `${rx.load} ${unit}` : null,
    rx.rpe ? `RPE ${rx.rpe}` : null,
    rx.tempo ? `tempo ${rx.tempo}` : null,
    rx.restSec ? `rest ${rx.restSec >= 60 ? Math.round(rx.restSec / 60 * 10) / 10 + " min" : rx.restSec + "s"}` : null,
  ].filter(Boolean).join(" · ");

  if (rx.warmup) {
    const done = !!logs[0]?.reps;
    const ladder = ladderFor(rx);
    const lvl = ladder ? levelOf(rx, ladder) : 0;
    const step = ladder ? splitStep(ladder[lvl]) : null;
    const feel = session.feel?.[rx.id];
    return (
      <div className="ex warm">
        <div className="row">
          <div className="grow">
            <div className="name" style={{ fontSize: 16 }}>{rx.name}</div>
            <div className="rx">{rx.reps}</div>
            {ladder && step && (
              <div className="lvl"><span className="lvlpill">Level {lvl + 1} of {ladder.length}</span> <b>{step.title}</b>{step.detail ? <span className="mute"> · {step.detail}</span> : null}</div>
            )}
            {open && (libEx ? <ExerciseDemo ex={libEx} extraCue={rx.cue} /> : rx.cue && <div className="cue">{rx.cue}</div>)}
            {(rx.cue || libEx) && <button className="link small" onClick={() => setOpen(!open)}>{open ? "Hide how-to" : libEx?.videoKey || libEx?.youtubeUrl ? "▶ Watch how" : "How to"}</button>}
          </div>
          <button className="chip" aria-pressed={done} onClick={() => setLog(0, { reps: done ? undefined : 1 })}>{done ? "Done ✓" : "Done?"}</button>
        </div>
        {done && ladder && (
          <div className="askrow">
            <span className="small">How did it feel?</span>
            <Chips label={`${rx.name}: how it felt`} value={feel} onChange={(v: Feel) => update(s => ({ ...s, feel: { ...s.feel, [rx.id]: v } }))}
              options={[{ v: "hard", t: "Hard to hold" }, { v: "right", t: "Just right" }, { v: "easy", t: "Easy, in control" }]} />
          </div>
        )}
      </div>
    );
  }

  const doneRows = rx.kind === "cardio"
    ? Array.from({ length: rx.sets }, (_, i) => logs[i]?.sec != null).filter(Boolean).length
    : (rx.eachSide
      ? Array.from({ length: rx.sets }, (_, s) => isDone(logs[2 * s]) && isDone(logs[2 * s + 1])).filter(Boolean).length
      : Array.from({ length: rx.sets }, (_, i) => isDone(logs[i])).filter(Boolean).length);
  const allDone = !skipped && doneRows >= rx.sets;
  return (
    <div className={`ex${skipped ? " skipped" : ""}${collapsed ? " folded" : ""}`}>
      <button className="exhead" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed}>
        <div className="grow">
          <div className="name">{rx.name}</div>
          <div className="rx">{collapsed && doneRows ? setSummary(rx, logs, unit) : rxLine}</div>
        </div>
        {rx.locked && <span className="tag">Set by Euro</span>}
        {!skipped && <span className={`exprog${allDone ? " done" : ""}`}>{allDone ? "✓" : `${doneRows}/${rx.sets}`}</span>}
        <span className={`exchev${collapsed ? "" : " up"}`} aria-hidden="true">⌄</span>
      </button>
      {allDone && rx.kind !== "cardio" && <RangeAsk value={session.range?.[rx.id]} name={rx.name}
        onChange={v => update(s => ({ ...s, range: { ...s.range, [rx.id]: v } }))} />}
      {!collapsed && <>
      {open && (libEx ? <ExerciseDemo ex={libEx} extraCue={rx.cue} /> : rx.cue && <div className="cue">{rx.cue}</div>)}
      {(rx.cue || libEx) && <button className="link small" onClick={() => setOpen(!open)}>{open ? "Hide how-to" : libEx?.videoKey || libEx?.youtubeUrl ? "▶ Watch how" : "How to"}</button>}
      {skipped ? <p className="small" style={{ color: "var(--warn)" }}>Stopped today because of pain. Euro has a note.</p> : rx.kind === "cardio" ? (
        <CardioLog rx={rx} logs={logs} units={settings.units} setLog={(i, p) => setLog(i, p)} />
      ) : (
        <LiftSets rx={rx} logs={logs} last={last} unit={unit} setMany={setMany} onSetDone={onSetDone} />
      )}
      {rows.some(({ i }) => oddWeight(logs[i]?.weight, last?.[i]?.weight ?? rx.load)) && <p className="small" role="status" style={{ color: "var(--warn)", margin: "8px 0 0" }}>One weight is more than double last time. Typo?</p>}
      {rx.kind === "cardio" && last?.some(l => l?.sec) && <p className="small mute" style={{ margin: "8px 0 0" }}>Last time: {last.filter(l => l?.sec).map(l => fmtClock(l.sec) + (l.dist ? ` · ${l.dist} ${settings.units === "kg" ? "km" : "mi"}` : "") + (l.rpe ? ` @${l.rpe}` : "")).join(", ")}</p>}
      {rx.kind !== "cardio" && last && last.length > 0 && <p className="small mute" style={{ margin: "8px 0 0" }}>Last time: {last.filter(x => x?.weight != null).map(x => `${x.weight}×${x.reps ?? "?"}`).join(", ")}</p>}
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn ghost small" onClick={() => setFc(!fc)}>📹 Form check</button>
        {painOn
          ? <button className="btn ghost small" style={{ borderColor: "var(--warn)", color: "var(--warn)" }} onClick={() => setPain(!pain)}>Pain</button>
          : <button className="link small" onClick={() => { setPain(true); update(s => ({ ...s, painOpened: true })); }}>Something hurts?</button>}
      </div>
      {pain && <PainPanel rx={rx} settings={settings} onSubmit={(area, score) => {
        const res = painSwap(rx, area, score, settings);
        update(s => {
          const out = { ...s, pain: [...s.pain, { rxId: rx.id, area, score, swappedTo: res.to }] };
          if (res.action === "swap") out.blocks = s.blocks.map(b => ({ ...b, items: b.items.map(i => i.id === rx.id ? { ...i, name: res.to!, load: undefined } : i) }));
          if (res.action === "stop") out.skipped = [...(s.skipped || []), rx.id];
          out.todayChanges = [...s.todayChanges, `${rx.name}: ${area} ${score}/10 · ${res.action === "swap" ? "switched to " + res.to : res.action === "stop" ? "stopped" : "kept going"}`];
          return out;
        });
        store.addLog({ clientId: session.clientId, by: "client", text: `Pain ${area} ${score}/10 on ${rx.name}: ${res.message}` });
        setPain(false);
        setPainMsg(res.message);
      }} />}
      {painMsg && <p className="small" role="status" style={{ color: "var(--warn)", fontWeight: 700 }}>{painMsg}</p>}
      {fc && <FormCheckPanel rx={rx} session={session} onClose={() => setFc(false)} />}
      </>}
    </div>
  );
}

/** Range over ego: after the last set, "Full range on every rep?" A no holds the weight next week. */
function RangeAsk({ value, name, onChange }: { value?: "full" | "short"; name: string; onChange: (v: "full" | "short") => void }) {
  const [editing, setEditing] = useState(false);
  if (value === "full" && !editing) return <button className="rangedone small" onClick={() => setEditing(true)} aria-label={`${name}: full range on every rep. Tap to change.`}>Full range ✓</button>;
  return (
    <div className="askrow">
      <span className="small"><b>Full range on every rep?</b></span>
      <Chips label={`${name}: full range on every rep?`} value={value} onChange={v => { setEditing(false); onChange(v); }}
        options={[{ v: "full", t: "Yes" }, { v: "short", t: "Cut some short" }]} />
      {value === "short" && <p className="small mute" style={{ margin: "4px 0 0", flexBasis: "100%" }}>Honest answer, thank you. Same weight next time until every rep is full range. Range over ego.</p>}
    </div>
  );
}

/** A weight more than double the reference is probably a typo (e.g. "1616"). */
const oddWeight = (w?: number, ref?: number) => w != null && ref != null && ref > 0 && w > ref * 2;

/* ---------- set logging ---------- */

/** Ticked ✓ (or failed). Logs from before the ✓ flag count as done once weight and reps are in. */
const isDone = (l?: SetLog) => !!l && (!!l.failed || l.done === true || (l.done === undefined && l.reps != null && l.weight != null));
/** Typed in but not ticked yet */
const isFilled = (l?: SetLog) => !!l && !isDone(l) && l.weight != null && l.reps != null;
/** What ✓ fills in for reps: last time's, else the low end of the prescription ("8-10" → 8) */
const defaultReps = (rx: Rx, lastR?: number) => lastR ?? parseReps(rx.reps)?.min;

function allSetsDone(rx: Rx, logs: SetLog[]): boolean {
  if (rx.warmup) return false;
  if (rx.kind === "cardio") return Array.from({ length: rx.sets }, (_, i) => logs[i]?.sec != null).every(Boolean);
  const n = rx.eachSide ? rx.sets * 2 : rx.sets;
  return Array.from({ length: n }, (_, i) => isDone(logs[i])).every(Boolean);
}

/** One line for a folded exercise: "20 lb × 8, 8, 8, 7" or "20 lb × 8/8, 8/7" (left/right) */
function setSummary(rx: Rx, logs: SetLog[], unit: string): string {
  if (rx.kind === "cardio") return logs.filter(l => l?.sec).map(l => fmtClock(l.sec)).join(", ");
  const sets = rx.eachSide
    ? Array.from({ length: rx.sets }, (_, s) => [logs[2 * s], logs[2 * s + 1]] as const).filter(([a, b]) => isDone(a) || isDone(b))
      .map(([a, b]) => ({ w: a?.weight ?? b?.weight, w2: b?.weight, txt: `${a?.reps ?? "–"}/${b?.reps ?? "–"}`, f: a?.failed || b?.failed }))
    : logs.filter(isDone).map(l => ({ w: l.weight, w2: l.weight, txt: String(l.reps ?? "–"), f: l.failed }));
  if (!sets.length) return "";
  const sameW = sets.every(x => x.w === sets[0].w && (x.w2 == null || x.w2 === x.w));
  const body = sets.map(x => (sameW ? "" : `${x.w}×`) + x.txt + (x.f ? "✗" : "")).join(", ");
  return sameW && sets[0].w != null ? `${sets[0].w} ${unit} × ${body}` : body;
}

/**
 * Weight · reps · RPE per set. Exercises done each side get one row per set
 * (one weight, left reps, right reps), unless "different weight each side" is on.
 */
function LiftSets({ rx, logs, last, unit, setMany, onSetDone }: {
  rx: Rx; logs: SetLog[]; last?: SetLog[]; unit: string;
  setMany: (c: { i: number; p: Partial<SetLog>; side?: "L" | "R" }[]) => void; onSetDone: () => void;
}) {
  const differs = rx.eachSide && Array.from({ length: rx.sets }, (_, s) => logs[2 * s]?.weight != null && logs[2 * s + 1]?.weight != null && logs[2 * s]!.weight !== logs[2 * s + 1]!.weight).some(Boolean);
  const [split, setSplit] = useState(differs);
  const num = (v: string, max?: number) => v === "" ? undefined : max ? Math.min(max, Number(v)) : Number(v);
  const prefill = (el: HTMLInputElement, write: (w: number) => void) => {
    // prefill the suggested weight and select it in the same tick, so the first keystroke replaces it
    if (!el.value && el.placeholder) { el.value = el.placeholder; write(Number(el.placeholder)); }
    el.select();
  };
  const dropRow = (i: number, l: SetLog, side?: "L" | "R", key = String(i)) => l.failed ? (
    <div key={key + "d"} className="droprow small">
      <span className="mute">Drop set{side ? ` (${side === "L" ? "left" : "right"})` : ""}:</span>
      <input style={{ width: 70 }} inputMode="decimal" placeholder={unit} value={l.drop?.weight ?? ""} onChange={e => setMany([{ i, p: { drop: { ...l.drop, weight: Number(e.target.value) || undefined } }, side }])} />
      <input style={{ width: 60 }} inputMode="numeric" placeholder="reps" value={l.drop?.reps ?? ""} onChange={e => setMany([{ i, p: { drop: { ...l.drop, reps: Number(e.target.value) || undefined } }, side }])} />
    </div>
  ) : null;

  // --- both sides on one row ---
  if (rx.eachSide && !split) {
    return (
      <>
        <div className="sets sides">
          <span className="h">Set</span><span className="h">{unit}</span><span className="h">Left</span><span className="h">Right</span><span className="h">RPE</span><span className="h">✓</span>
          {Array.from({ length: rx.sets }, (_, s) => {
            const Li = 2 * s, Ri = 2 * s + 1;
            const L = logs[Li] || {}, R = logs[Ri] || {};
            const prevW = s > 0 ? logs[2 * s - 2]?.weight ?? logs[2 * s - 1]?.weight : undefined;
            const lastW = prevW ?? last?.[Li]?.weight ?? last?.[Ri]?.weight;
            const w = L.weight ?? R.weight;
            const state = L.failed || R.failed ? "fail" : isDone(L) && isDone(R) ? "ok" : isFilled(L) || isFilled(R) ? "filled" : "";
            // typing keeps a ticked set ticked, and leaves an unticked one waiting for ✓
            const both = (p: Partial<SetLog>) => setMany([{ i: Li, p: { ...p, done: L.done === true || (L.done === undefined && isDone(L)) }, side: "L" }, { i: Ri, p: { ...p, done: R.done === true || (R.done === undefined && isDone(R)) }, side: "R" }]);
            return [
              <span key={s + "n"} className="n">{s + 1}</span>,
              <input key={s + "w"} inputMode="decimal" aria-label={`Set ${s + 1} weight, both sides`} value={w ?? ""} placeholder={String(lastW ?? rx.load ?? "")}
                className={oddWeight(w, lastW ?? rx.load) ? "odd" : undefined}
                onFocus={e => prefill(e.target, v => both({ weight: v }))} onChange={e => both({ weight: num(e.target.value) })} />,
              <input key={s + "l"} inputMode="numeric" aria-label={`Set ${s + 1} left reps`} value={L.reps ?? ""} placeholder={String(last?.[Li]?.reps ?? rx.reps)}
                onChange={e => setMany([{ i: Li, p: { reps: num(e.target.value), done: isDone(L) && !L.failed }, side: "L" }])} />,
              <input key={s + "r"} inputMode="numeric" aria-label={`Set ${s + 1} right reps`} value={R.reps ?? ""} placeholder={String(last?.[Ri]?.reps ?? rx.reps)}
                onChange={e => setMany([{ i: Ri, p: { reps: num(e.target.value), done: isDone(R) && !R.failed }, side: "R" }])} />,
              <input key={s + "p"} inputMode="decimal" aria-label={`Set ${s + 1} RPE`} value={L.rpe ?? R.rpe ?? ""} placeholder={rx.rpe ? String(rx.rpe) : "RPE"}
                onChange={e => both({ rpe: num(e.target.value, 10) })} />,
              <button key={s + "x"} className="x" data-on={state} aria-label={`Set ${s + 1}, both sides: tap for done, tap again for failed`}
                onClick={() => {
                  if (state === "" || state === "filled") {
                    onSetDone();
                    const ww = w ?? lastW ?? rx.load;
                    setMany([
                      { i: Li, p: { weight: ww, reps: L.reps ?? defaultReps(rx, last?.[Li]?.reps), failed: false, done: true }, side: "L" },
                      { i: Ri, p: { weight: ww, reps: R.reps ?? defaultReps(rx, last?.[Ri]?.reps), failed: false, done: true }, side: "R" },
                    ]);
                  } else if (state === "ok") setMany([{ i: Li, p: { failed: true }, side: "L" }, { i: Ri, p: { failed: true }, side: "R" }]);
                  else setMany([{ i: Li, p: { failed: false, done: false }, side: "L" }, { i: Ri, p: { failed: false, done: false }, side: "R" }]);
                }}>{state === "fail" ? "✗" : state === "ok" || state === "filled" ? "✓" : ""}</button>,
              dropRow(Li, L, undefined, `s${s}`),
            ];
          })}
        </div>
        <button className="link small" style={{ marginTop: 6 }} onClick={() => setSplit(true)}>Different weight each side?</button>
      </>
    );
  }

  // --- one row per set (or per side, when weights differ) ---
  const rows: { side?: "L" | "R"; i: number; set: number }[] = [];
  for (let k = 0; k < rx.sets; k++) {
    if (rx.eachSide) { rows.push({ side: "L", i: 2 * k, set: k }); rows.push({ side: "R", i: 2 * k + 1, set: k }); }
    else rows.push({ i: k, set: k });
  }
  return (
    <>
      <div className="sets">
        <span className="h">Set</span><span className="h">{unit}</span><span className="h">Reps</span><span className="h">RPE</span><span className="h">✓</span>
        {rows.map(({ side, i, set }) => {
          const l = logs[i] || {};
          // the weight they just used this session beats last time's
          const prevW = logs[rx.eachSide ? i - 2 : i - 1]?.weight;
          const lastW = prevW ?? last?.[i]?.weight, lastR = last?.[i]?.reps;
          const state = l.failed ? "fail" : isDone(l) ? "ok" : isFilled(l) ? "filled" : "";
          const one = (p: Partial<SetLog>) => setMany([{ i, p: { ...p, done: l.done === true || (l.done === undefined && isDone(l) && !l.failed) }, side }]);
          return [
            <span key={i + "n"} className={`n${side === "R" ? " sub" : ""}`}>{side ? (side === "L" ? <>{set + 1}<small>L</small></> : <small>R</small>) : set + 1}</span>,
            <input key={i + "w"} inputMode="decimal" aria-label={`Set ${set + 1}${side ? (side === "L" ? " left" : " right") : ""} weight`} value={l.weight ?? ""}
              className={oddWeight(l.weight, lastW ?? rx.load) ? "odd" : undefined} title={oddWeight(l.weight, lastW ?? rx.load) ? "That's more than double last time. Typo?" : undefined} placeholder={String(lastW ?? rx.load ?? "")}
              onFocus={e => prefill(e.target, v => one({ weight: v }))} onChange={e => one({ weight: num(e.target.value) })} />,
            <input key={i + "r"} inputMode="numeric" aria-label={`Set ${set + 1}${side ? (side === "L" ? " left" : " right") : ""} reps`} value={l.reps ?? ""} placeholder={lastR != null ? String(lastR) : rx.reps}
              onChange={e => one({ reps: num(e.target.value) })} />,
            <input key={i + "p"} inputMode="decimal" aria-label={`Set ${set + 1}${side ? (side === "L" ? " left" : " right") : ""} RPE`} value={l.rpe ?? ""} placeholder={rx.rpe ? String(rx.rpe) : "RPE"}
              onChange={e => one({ rpe: num(e.target.value, 10) })} />,
            <button key={i + "x"} className="x" data-on={state} aria-label={`Set ${set + 1}${side ? (side === "L" ? " left" : " right") : ""}: tap for done, tap again for failed`}
              onClick={() => {
                if (state === "" || state === "filled") { onSetDone(); setMany([{ i, p: { weight: l.weight ?? lastW ?? rx.load, reps: l.reps ?? defaultReps(rx, lastR), failed: false, done: true }, side }]); }
                else if (state === "ok") setMany([{ i, p: { failed: true }, side }]);
                else setMany([{ i, p: { failed: false, done: false }, side }]);
              }}>{state === "fail" ? "✗" : state === "ok" || state === "filled" ? "✓" : ""}</button>,
            dropRow(i, l, side),
            side === "R" && set < rx.sets - 1 ? <span key={i + "sep"} className="setsep" aria-hidden="true" /> : null,
          ];
        })}
      </div>
      {rx.eachSide && <button className="link small" style={{ marginTop: 6 }} onClick={() => setSplit(false)}>Same weight both sides</button>}
    </>
  );
}

function PainPanel({ rx, settings, onSubmit }: { rx: Rx; settings: ClientSettings; onSubmit: (area: string, score: number) => void }) {
  const opts = Array.from(new Set([...(rx.painAreas || []), ...(settings.painLimits || []).map(p => p.area), ...AREAS]));
  const [area, setArea] = useState(opts[0]);
  const [score, setScore] = useState<number>(3);
  return (
    <div className="card flat stack" style={{ marginTop: 10, borderColor: "var(--warn)" }}>
      <b>Where does it hurt?</b>
      <Chips label="Area" value={area} onChange={setArea} options={opts.map(a => ({ v: a, t: a }))} />
      <b>How bad? (0 = nothing, 10 = worst)</b>
      <Chips label="Score" value={score} onChange={setScore} options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(v => ({ v, t: String(v) }))} />
      <button className="btn warn" onClick={() => onSubmit(area, score)}>Tell me what to do</button>
    </div>
  );
}

function FormCheckPanel({ rx, session, onClose }: { rx: Rx; session: Session; onClose: () => void }) {
  const [frames, setFrames] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy("Pulling frames from your video…");
    try { setFrames(await extractFrames(f)); } catch (e: any) { alert(e?.message || "Couldn't read that video."); }
    finally { setBusy(null); }
  };
  const send = async () => {
    setBusy("Sending…");
    await store.addFormCheck({ id: uid(), clientId: session.clientId, sessionId: session.id, rxId: rx.id, exercise: rx.name, frames, note, status: "new", createdAt: new Date().toISOString() });
    notify("coach", `Form check: ${rx.name}`, note || "New video frames to look at.", "/coach/form");
    setBusy(null); setSent(true);
  };
  if (sent) return <div className="card flat" style={{ marginTop: 10 }}>Sent to Euro ✓ <button className="link" onClick={onClose}>Close</button></div>;
  return (
    <div className="card flat stack" style={{ marginTop: 10 }}>
      <b>Form check · {rx.name}</b>
      <p className="small mute" style={{ margin: 0 }}>Film one set from the side, about 10–20 seconds. Only still frames are sent, not the whole video.</p>
      <label className="btn ghost small" style={{ alignSelf: "flex-start" }}>
        Choose or record video
        <input type="file" accept="video/*" hidden onChange={e => pick(e.target.files?.[0])} />
      </label>
      {busy && <p className="small">{busy}</p>}
      {frames.length > 0 && <div className="frames">{frames.map((f, i) => <img key={i} src={f} alt={`Frame ${i + 1}`} />)}</div>}
      <textarea placeholder="Anything you want Euro to look at?" value={note} onChange={e => setNote(e.target.value)} />
      <div className="row"><button className="btn small" disabled={!frames.length || !!busy} onClick={send}>Send to Euro</button><button className="link" onClick={onClose}>Cancel</button></div>
    </div>
  );
}

/* ---------- per-muscle feedback ---------- */

const PUMP = [{ v: 0, t: "None" }, { v: 1, t: "Mild" }, { v: 2, t: "Good" }, { v: 3, t: "Amazing" }] as const;
const SORE = [{ v: 0, t: "Never got sore" }, { v: 1, t: "Healed early" }, { v: 2, t: "Healed just in time" }, { v: 3, t: "Still sore" }] as const;
const LOAD = [{ v: 0, t: "Easy" }, { v: 1, t: "Just right" }, { v: 2, t: "Pushed my limits" }, { v: 3, t: "Too much" }] as const;

function Feedback({ session, onDone }: { session: Session; onDone: (fb: MuscleFeedback[]) => Promise<void> }) {
  const muscles = trainedMuscles(session.blocks);
  const [fb, setFb] = useState<Record<string, Partial<MuscleFeedback>>>({});
  const [busy, setBusy] = useState(false);
  const set = (m: string, p: Partial<MuscleFeedback>) => setFb(x => ({ ...x, [m]: { ...x[m], ...p } }));
  const complete = muscles.filter(m => fb[m]?.pump != null && fb[m]?.soreness != null && fb[m]?.workload != null);
  const submit = async (skip = false) => {
    setBusy(true);
    try {
      await onDone(skip ? [] : complete.map(m => ({ muscle: m, pump: fb[m]!.pump!, soreness: fb[m]!.soreness!, workload: fb[m]!.workload!, jointPain: !!fb[m]!.jointPain } as MuscleFeedback)));
    } finally { setBusy(false); }
  };
  const isComplete = (m: string) => fb[m]?.pump != null && fb[m]?.soreness != null && fb[m]?.workload != null;
  const [openM, setOpenM] = useState<string | null>(muscles[0] ?? null);
  const answer = (m: string, p: Partial<MuscleFeedback>) => {
    const next = { ...fb[m], ...p };
    set(m, p);
    // all three answered: fold this one and open the next unanswered muscle
    if (next.pump != null && next.soreness != null && next.workload != null) {
      const after = [...muscles.slice(muscles.indexOf(m as any) + 1), ...muscles].find(x => x !== m && !isComplete(x));
      window.setTimeout(() => setOpenM(after ?? null), 350);
    }
  };
  const summary = (m: string) => {
    const f = fb[m];
    if (!f || (f.pump == null && f.soreness == null && f.workload == null)) return "Tap to answer";
    return [
      f.pump != null ? `${PUMP[f.pump].t} pump` : null,
      f.soreness != null ? SORE[f.soreness].t.toLowerCase() : null,
      f.workload != null ? LOAD[f.workload].t.toLowerCase() : null,
      f.jointPain ? "joints hurt" : null,
    ].filter(Boolean).join(" · ") + (isComplete(m) ? "" : " · …");
  };
  return (
    <div className="stack">
      <div className="card dark"><h2>How did it go?</h2><p className="mute small" style={{ margin: "6px 0 0" }}>One muscle at a time, three taps each. This sets how many sets you get next week; Euro checks every change.</p></div>
      <p className="small mute" style={{ margin: 0 }}>{complete.length} of {muscles.length} done</p>
      {muscles.map(m => {
        const isOpen = openM === m;
        return (
          <div key={m} className={`card fbcard${isOpen ? " open" : ""}${isComplete(m) ? " done" : ""}`}>
            <button className="fbhead" onClick={() => setOpenM(isOpen ? null : m)} aria-expanded={isOpen}>
              <span className={`fbdot${isComplete(m) ? " done" : ""}`} aria-hidden="true">{isComplete(m) ? "✓" : ""}</span>
              <span className="grow">
                <b style={{ textTransform: "capitalize" }}>{m}</b>
                {!isOpen && <span className="small mute fbsum">{summary(m)}</span>}
              </span>
              <span className={`exchev${isOpen ? " up" : ""}`} aria-hidden="true">⌄</span>
            </button>
            {isOpen && (
              <div className="stack" style={{ marginTop: 12 }}>
                <div><b className="small">Pump</b><Chips label={`${m} pump`} value={fb[m]?.pump} onChange={v => answer(m, { pump: v })} options={PUMP as any} /></div>
                <div><b className="small">Soreness after last time</b><Chips label={`${m} soreness`} value={fb[m]?.soreness} onChange={v => answer(m, { soreness: v })} options={SORE as any} /></div>
                <div><b className="small">Workload</b><Chips label={`${m} workload`} value={fb[m]?.workload} onChange={v => answer(m, { workload: v })} options={LOAD as any} /></div>
                <label className="switch small"><input type="checkbox" checked={!!fb[m]?.jointPain} onChange={e => set(m, { jointPain: e.target.checked })} /> Joints hurt</label>
              </div>
            )}
          </div>
        );
      })}
      <button className="btn block" disabled={busy} onClick={() => submit()}>{busy ? "Saving…" : complete.length < muscles.length ? `Save (${complete.length}/${muscles.length} answered)` : "Save"}</button>
      <button className="link" onClick={() => submit(true)}>Skip feedback</button>
    </div>
  );
}

function Done({ session, filed, prs, units, onReopen }: { session: Session; filed: Suggestion[]; prs: PR[]; units: string; onReopen: () => void }) {
  const sets = Object.values(session.logs).flat().filter(l => l && l.reps != null).length;
  return (
    <div className="stack">
      <div className="card dark center">
        <div style={{ fontSize: 44 }}>✓</div>
        <h2>Workout done</h2>
        <p className="mute">{sets} sets logged</p>
      </div>
      {prs.length > 0 && (
        <div className="card pr">
          <div className="eyebrow">New personal record{prs.length > 1 ? "s" : ""}</div>
          <ul className="small" style={{ margin: "8px 0 0" }}>
            {prs.map(p => (
              <li key={p.name}><b>{p.name}</b>: {p.kind === "weight" ? `heaviest yet, ${p.value} ${units} (was ${p.prev})` : `best estimated max, ${p.value} ${units} (was ${p.prev})`}</li>
            ))}
          </ul>
        </div>
      )}
      {filed.length > 0 && (
        <div className="card">
          <h3>Sent to Euro for approval</h3>
          <ul className="small">{filed.map(s => <li key={s.id}>{s.summary}</li>)}</ul>
          <p className="small mute">Nothing in your program changes until Euro approves it.</p>
        </div>
      )}
      <Link to="/" className="btn block">Home</Link>
      <button className="link" onClick={onReopen}>Edit what I logged</button>
    </div>
  );
}
