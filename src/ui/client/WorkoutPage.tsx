import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type {
  Block, ClientSettings, Exercise as LibExercise, Feel, MuscleFeedback, Profile, Readiness, Rx, Session, SetLog, SetType, Suggestion, Workout,
} from "../../lib/types";
import { ladderFor, levelOf, splitStep } from "../../lib/mobility";
import { TYPE_NAME, TYPE_SHORT, displayOrder, isWorking, labels } from "../../lib/sets";
import { exKey, store } from "../../lib/store";
import ExerciseDemo from "../ExerciseDemo";
import WorkoutOverview from "../WorkoutOverview";
import { warmupDoneToday } from "../../lib/warmup";
import CardioLog from "./Cardio";
import SwordCut, { CUT_MS, reducedMotion } from "./SwordCut";
import { finishSession, startSession } from "../../lib/actions";
import { fmtClock, painSwap, parseReps, sessionPRs, trainedMuscles, type PR } from "../../lib/engine";
import { extractFrames } from "../../lib/frames";
import { checkinDefaults, recap } from "../../lib/recap";
import { shareCard, sharePicture } from "../../lib/shareCard";
import { notify } from "../../lib/push";
import { fmtDate, fromYmd, uid, workoutDate, ymd } from "../../lib/util";
import { Chips, Err, Loading, NumInput, useLoad, useSync } from "../common";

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
    return { w, settings, program, prev, session, prevW, lib, workouts, sessions };
  }, [id, me.id]);
  const [session, setSession] = useState<Session | null>(null);
  const [stage, setStage] = useState<"overview" | "check" | "train" | "feedback" | "done">("overview");
  const [filed, setFiled] = useState<Suggestion[]>([]);
  const [prs, setPrs] = useState<PR[] | null>(null);
  const [cut, setCut] = useState(false); // the sword cut plays once, right after finishing

  useEffect(() => {
    if (!data) return;
    setSession(data.session);
    setStage(data.session?.done ? "done" : data.session ? "train" : "overview"); // a session only exists once they've started
  }, [data]);

  useEffect(() => { window.scrollTo(0, 0); }, [stage]); // each step starts at the top

  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;
  const { w, settings, program, prev, prevW, lib, workouts, sessions } = data;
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
        <ReadinessForm w={w} settings={settings} sessions={sessions} onDone={async r => {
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
          setSession(s); setFiled(out.suggestions); setPrs(out.prs); setCut(!reducedMotion()); setStage("done");
        }} />
      )}
      {stage === "done" && session && (
        <Done session={session} drawAfter={cut ? CUT_MS : 0} title={w.title} filed={filed} units={settings.units} onReopen={() => setStage("train")}
          prs={prs ?? sessionPRs(session, sessions.filter(h => h.done && h.date <= session.date), workouts)} />
      )}
      {cut && <SwordCut onEnd={() => setCut(false)} />}
    </div>
  );
}

const modeName = { normal: "Normal", light: "Lighter today", short: "Short version", travel: "Travel version" } as const;

/* ---------- readiness check ---------- */

const PLACES = [{ v: "gym", t: "Gym" }, { v: "hotel", t: "Hotel gym" }, { v: "home", t: "Home" }] as const;

/** 1 to 5 in one tap */
function Scale({ label, lo, hi, value, onChange }: { label: string; lo: string; hi: string; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <b>{label}</b>
      <div className="seg5" role="group" aria-label={label}>
        {[1, 2, 3, 4, 5].map(v => (
          <button key={v} type="button" aria-pressed={value === v} aria-label={v === 1 ? `1, ${lo}` : v === 5 ? `5, ${hi}` : String(v)} onClick={() => onChange(v)}>{v}</button>
        ))}
      </div>
      <div className="segends" aria-hidden="true"><span>{lo}</span><span>{hi}</span></div>
    </div>
  );
}

function ReadinessForm({ w, settings, sessions, onDone }: { w: Workout; settings: ClientSettings; sessions: Session[]; onDone: (r: Readiness | undefined) => void }) {
  const [start] = useState(() => checkinDefaults(sessions, w.id, w.minutes, ymd(new Date())));
  const [r, setR] = useState<Readiness>(start.readiness);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Readiness>) => setR(x => ({ ...x, ...p }));
  const areas = Array.from(new Set([...(settings.painLimits || []).map(p => p.area), ...w.blocks.flatMap(b => b.items.flatMap(i => i.painAreas || []))]));
  const go = async (x: Readiness | undefined) => { setBusy(true); try { await onDone(x); } finally { setBusy(false); } };

  return (
    <div className="card stack">
      <h2>Quick check-in</h2>
      <p className="small mute" style={{ margin: "6px 0 0" }}>{start.from
        ? `Filled in from ${fmtDate(fromYmd(start.from), { weekday: "long" })}. Change what's different today.`
        : "Your session adjusts to how you feel today."}</p>
      <Scale label="Sleep last night" lo="Awful" hi="Great" value={r.sleep} onChange={v => set({ sleep: v })} />
      <Scale label="Energy" lo="Drained" hi="Great" value={r.energy} onChange={v => set({ energy: v })} />
      <Scale label="Soreness" lo="None" hi="Very sore" value={r.soreness} onChange={v => set({ soreness: v })} />
      {more ? (
        <>
          <div><b>Time you have</b><Chips label="Time" value={r.minutes} onChange={v => set({ minutes: v })}
            options={[...[20, 30, 45, 60, 75].filter(m => m < w.minutes - 5).map(m => ({ v: m, t: `${m} min` })), { v: w.minutes, t: `All of it, ${w.minutes} min` }]} /></div>
          <div><b>Where are you training?</b><Chips label="Location" value={r.location} onChange={v => set({ location: v })} options={[...PLACES]} /></div>
        </>
      ) : (
        <div className="row">
          <span className="grow"><b>{r.minutes} min</b> at <b>{r.location === "home" ? "home" : r.location === "hotel" ? "a hotel gym" : "the gym"}</b></span>
          <button className="btn ghost small" style={{ minHeight: 44 }} onClick={() => setMore(true)}>Change</button>
        </div>
      )}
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
      <button className="btn block" onClick={() => {
        window.clearTimeout(timer.current); // this save includes everything typed so far
        const s = session.finishedAt ? session : { ...session, finishedAt: new Date().toISOString() };
        setSession(s);
        store.saveSession(s).then(onFinish).catch(e => setSaveErr(String(e?.message || e)));
      }}>Finish workout</button>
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
  /** Add or remove whole sets */
  const edit = (fn: (arr: (SetLog | null)[]) => (SetLog | null)[]) => update(s => ({ ...s, logs: { ...s.logs, [rx.id]: fn([...(s.logs[rx.id] || [])]) as SetLog[] } }));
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

  const doneRows = workingDone(rx, logs);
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
        <CardioLog rx={rx} logs={logs} units={settings.units} setLog={(i, p) => setLog(i, p)} edit={edit} />
      ) : (
        <LiftSets rx={rx} logs={logs} last={last} unit={unit} setMany={setMany} edit={edit} onSetDone={onSetDone} />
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

/** Working sets (or run reps) done: warm-ups, drop sets and cool-downs don't count toward "3/3". */
function workingDone(rx: Rx, logs: SetLog[]): number {
  if (rx.kind === "cardio") return logs.filter(l => l && isWorking(l) && l.sec != null).length;
  return setUnits(rx, logs).filter(u => !u.type && u.idx.every(i => isDone(logs[i]))).length;
}

function allSetsDone(rx: Rx, logs: SetLog[]): boolean {
  if (rx.warmup) return false;
  return workingDone(rx, logs) >= rx.sets;
}

/** One line for a folded exercise: "20 lb × 8, 8, 8, 7" or "20 lb × 8/8, 8/7" (left/right) */
function setSummary(rx: Rx, logs: SetLog[], unit: string): string {
  if (rx.kind === "cardio") return logs.filter(l => l?.sec).map(l => (l.type ? TYPE_SHORT[l.type] + " " : "") + fmtClock(l.sec)).join(", ");
  const t = (l?: SetLog | null) => (l?.type ? TYPE_SHORT[l.type] : "");
  const sets = rx.eachSide
    ? displayOrder(setUnits(rx, logs)).map(u => [logs[u.idx[0]], logs[u.idx[1]]] as const).filter(([a, b]) => isDone(a) || isDone(b))
      .map(([a, b]) => ({ w: a?.weight ?? b?.weight, w2: b?.weight, txt: `${t(a) || t(b)}${a?.reps ?? "–"}/${b?.reps ?? "–"}`, f: a?.failed || b?.failed }))
    : displayOrder(setUnits(rx, logs)).map(u => logs[u.idx[0]]).filter(isDone).map(l => ({ w: l!.weight, w2: l!.weight, txt: `${t(l)}${l!.side || ""}${l!.reps ?? "–"}`, f: l!.failed }));
  if (!sets.length) return "";
  const sameW = sets.every(x => x.w === sets[0].w && (x.w2 == null || x.w2 === x.w));
  const body = sets.map(x => (sameW ? "" : `${x.w}×`) + x.txt + (x.f ? "✗" : "")).join(", ");
  return sameW && sets[0].w != null ? `${sets[0].w} ${unit} × ${body}` : body;
}

/** One set (or, for exercises done each side, one left + right pair) and the log rows it uses. */
interface SetUnit { i: number; idx: number[]; side?: "L" | "R"; type?: SetType; base: boolean }

/** Every set to show: the prescribed ones plus any the client added, paired left/right for each-side moves. */
export function setUnits(rx: Rx, logs: SetLog[]): SetUnit[] {
  const out: SetUnit[] = [];
  if (rx.eachSide) {
    const pairs = Math.max(rx.sets, Math.ceil(logs.length / 2));
    for (let s = 0; s < pairs; s++) out.push({ i: s, idx: [2 * s, 2 * s + 1], type: logs[2 * s]?.type ?? logs[2 * s + 1]?.type ?? undefined, base: s < rx.sets });
  } else {
    const n = Math.max(rx.sets, logs.length);
    for (let i = 0; i < n; i++) out.push({ i, idx: [i], side: logs[i]?.side ?? undefined, type: logs[i]?.type ?? undefined, base: i < rx.sets });
  }
  return out;
}

/**
 * The set number, tappable: Working set, Warm-up, Drop set, Left, Right (one side), and Remove for added sets.
 * A real select underneath, so a phone opens its own picker.
 */
function SetLabel({ text, sub, unit, sides, onPick, name }: {
  text: string; sub?: string; unit: SetUnit; sides: boolean; onPick: (v: string) => void; name: string;
}) {
  return (
    <span className={`n setlab${unit.type ? " t-" + unit.type : ""}`}>
      <span className="lab">{text}{sub && <small>{sub}</small>}</span>
      <select aria-label={`${name}: change set type`} value="" onChange={e => { const v = e.target.value; e.target.value = ""; if (v) onPick(v); }}>
        <option value="" disabled>{name}</option>
        <option value="work">{unit.type ? "Working set" : "Working set ✓"}</option>
        <option value="warmup">{unit.type === "warmup" ? "Warm-up set ✓" : "Warm-up set"}</option>
        <option value="drop">{unit.type === "drop" ? "Drop set ✓" : "Drop set"}</option>
        {sides && <option value="L">{unit.side === "L" ? "Left side ✓" : "Left side"}</option>}
        {sides && <option value="R">{unit.side === "R" ? "Right side ✓" : "Right side"}</option>}
        {sides && unit.side && <option value="both">Both sides</option>}
        {!unit.base && <option value="remove">Remove this set</option>}
      </select>
    </span>
  );
}

/**
 * Weight · reps · RPE per set. Exercises done each side get one row per set
 * (one weight, left reps, right reps), unless "different weight each side" is on.
 * Tap a set number to make it a warm-up, a drop set or one side; "+ Add set" adds one.
 */
function LiftSets({ rx, logs, last, unit, setMany, edit, onSetDone }: {
  rx: Rx; logs: SetLog[]; last?: SetLog[]; unit: string;
  setMany: (c: { i: number; p: Partial<SetLog>; side?: "L" | "R" }[]) => void;
  edit: (fn: (arr: (SetLog | null)[]) => (SetLog | null)[]) => void; onSetDone: () => void;
}) {
  const differs = rx.eachSide && Array.from({ length: rx.sets }, (_, s) => logs[2 * s]?.weight != null && logs[2 * s + 1]?.weight != null && logs[2 * s]!.weight !== logs[2 * s + 1]!.weight).some(Boolean);
  const [split, setSplit] = useState(differs);
  const units = displayOrder(setUnits(rx, logs));
  const labs = labels(units);
  const name = (k: number) => (units[k].type ? TYPE_NAME[units[k].type!] + " set" : `Set ${labs[k]}`);
  const pick = (u: SetUnit) => (v: string) => {
    if (v === "remove") { edit(arr => { const x = [...arr]; x.splice(u.idx[0], u.idx.length); return x; }); return; }
    if (v === "L" || v === "R") { setMany([{ i: u.idx[0], p: { side: v } }]); return; }
    if (v === "both") { setMany([{ i: u.idx[0], p: { side: undefined } }]); return; }
    setMany(u.idx.map(i => ({ i, p: { type: v === "work" ? undefined : (v as SetType) }, side: (rx.eachSide ? (i % 2 ? "R" : "L") : undefined) as "L" | "R" | undefined })));
  };
  const addSet = () => edit(arr => {
    const x = [...arr];
    const len = rx.eachSide ? 2 * Math.max(rx.sets, Math.ceil(x.length / 2)) : Math.max(rx.sets, x.length);
    while (x.length < len) x.push(null);
    if (rx.eachSide) x.push({ side: "L" }, { side: "R" }); else x.push({});
    return x;
  });
  const prefill = (el: HTMLInputElement, write: (w: number) => void) => {
    // prefill the suggested weight and select it in the same tick, so the first keystroke replaces it
    if (!el.value && el.placeholder) { el.value = el.placeholder; write(Number(el.placeholder)); }
    el.select();
  };
  const dropRow = (i: number, l: SetLog, side?: "L" | "R", key = String(i)) => l.failed ? (
    <div key={key + "d"} className="droprow small">
      <span className="mute">Drop set{side ? ` (${side === "L" ? "left" : "right"})` : ""}:</span>
      <NumInput style={{ width: 70 }} placeholder={unit} aria-label="Drop set weight" value={l.drop?.weight} onValue={v => setMany([{ i, p: { drop: { ...l.drop, weight: v || undefined } }, side }])} />
      <NumInput style={{ width: 60 }} decimals={false} placeholder="reps" aria-label="Drop set reps" value={l.drop?.reps} onValue={v => setMany([{ i, p: { drop: { ...l.drop, reps: v || undefined } }, side }])} />
    </div>
  ) : null;
  const footer = (
    <div className="row" style={{ marginTop: 6 }}>
      <button className="link small" onClick={addSet}>+ Add set</button>
      {rx.eachSide && <button className="link small" onClick={() => setSplit(!split)}>{split ? "Same weight both sides" : "Different weight each side?"}</button>}
      <span className="small mute grow" style={{ textAlign: "right" }}>Tap a set number to change it</span>
    </div>
  );

  // --- both sides on one row ---
  if (rx.eachSide && !split) {
    return (
      <>
        <div className="sets sides">
          <span className="h">Set</span><span className="h">{unit}</span><span className="h">Left</span><span className="h">Right</span><span className="h">RPE</span><span className="h">✓</span>
          {units.map((u, k) => {
            const s = u.i, Li = 2 * s, Ri = 2 * s + 1;
            const L = logs[Li] || {}, R = logs[Ri] || {};
            const prevW = s > 0 ? logs[2 * s - 2]?.weight ?? logs[2 * s - 1]?.weight : undefined;
            const lastW = prevW ?? last?.[Li]?.weight ?? last?.[Ri]?.weight;
            const w = L.weight ?? R.weight;
            const state = L.failed || R.failed ? "fail" : isDone(L) && isDone(R) ? "ok" : isFilled(L) || isFilled(R) ? "filled" : "";
            // typing keeps a ticked set ticked, and leaves an unticked one waiting for ✓
            const both = (p: Partial<SetLog>) => setMany([{ i: Li, p: { ...p, done: L.done === true || (L.done === undefined && isDone(L)) }, side: "L" }, { i: Ri, p: { ...p, done: R.done === true || (R.done === undefined && isDone(R)) }, side: "R" }]);
            const nm = name(k);
            return [
              <SetLabel key={s + "n"} text={labs[k]} unit={u} sides={false} onPick={pick(u)} name={nm} />,
              <NumInput key={s + "w"} aria-label={`${nm} weight, both sides`} value={w} placeholder={String(lastW ?? rx.load ?? "")}
                className={oddWeight(w, lastW ?? rx.load) ? "odd" : undefined}
                onFocus={e => prefill(e.target, v => both({ weight: v }))} onValue={v => both({ weight: v })} />,
              <NumInput key={s + "l"} decimals={false} aria-label={`${nm} left reps`} value={L.reps} placeholder={String(last?.[Li]?.reps ?? rx.reps)}
                onValue={v => setMany([{ i: Li, p: { reps: v, done: isDone(L) && !L.failed }, side: "L" }])} />,
              <NumInput key={s + "r"} decimals={false} aria-label={`${nm} right reps`} value={R.reps} placeholder={String(last?.[Ri]?.reps ?? rx.reps)}
                onValue={v => setMany([{ i: Ri, p: { reps: v, done: isDone(R) && !R.failed }, side: "R" }])} />,
              <NumInput key={s + "p"} aria-label={`${nm} RPE`} value={L.rpe ?? R.rpe} placeholder={rx.rpe ? String(rx.rpe) : "RPE"}
                max={10} onValue={v => both({ rpe: v })} />,
              <button key={s + "x"} className="x" data-on={state} aria-label={`${nm}, both sides: tap for done, tap again for failed`}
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
        {footer}
      </>
    );
  }

  // --- one row per set (or per side, when weights differ) ---
  const rows: { side?: "L" | "R"; i: number; k: number; first: boolean }[] = [];
  units.forEach((u, k) => {
    if (rx.eachSide) { rows.push({ side: "L", i: u.idx[0], k, first: true }); rows.push({ side: "R", i: u.idx[1], k, first: false }); }
    else rows.push({ side: u.side, i: u.idx[0], k, first: true });
  });
  return (
    <>
      <div className="sets">
        <span className="h">Set</span><span className="h">{unit}</span><span className="h">Reps</span><span className="h">RPE</span><span className="h">✓</span>
        {rows.map(({ side, i, k, first }, r) => {
          const l = logs[i] || {};
          const u = units[k];
          // the weight they just used this session beats last time's
          const prevW = logs[rx.eachSide ? i - 2 : i - 1]?.weight;
          const lastW = prevW ?? last?.[i]?.weight, lastR = last?.[i]?.reps;
          const state = l.failed ? "fail" : isDone(l) ? "ok" : isFilled(l) ? "filled" : "";
          const one = (p: Partial<SetLog>) => setMany([{ i, p: { ...p, done: l.done === true || (l.done === undefined && isDone(l) && !l.failed) }, side: rx.eachSide ? side : undefined }]);
          const nm = name(k) + (side ? (side === "L" ? " left" : " right") : "");
          const lastRow = r === rows.length - 1;
          return [
            rx.eachSide && !first
              ? <span key={i + "n"} className="n sub"><small>R</small></span>
              : <SetLabel key={i + "n"} text={labs[k]} sub={side ? side : undefined} unit={u} sides={!rx.eachSide} onPick={pick(u)} name={name(k)} />,
            <NumInput key={i + "w"} aria-label={`${nm} weight`} value={l.weight}
              className={oddWeight(l.weight, lastW ?? rx.load) ? "odd" : undefined} title={oddWeight(l.weight, lastW ?? rx.load) ? "That's more than double last time. Typo?" : undefined} placeholder={String(lastW ?? rx.load ?? "")}
              onFocus={e => prefill(e.target, v => one({ weight: v }))} onValue={v => one({ weight: v })} />,
            <NumInput key={i + "r"} decimals={false} aria-label={`${nm} reps`} value={l.reps} placeholder={lastR != null ? String(lastR) : rx.reps}
              onValue={v => one({ reps: v })} />,
            <NumInput key={i + "p"} aria-label={`${nm} RPE`} value={l.rpe} placeholder={rx.rpe ? String(rx.rpe) : "RPE"}
              max={10} onValue={v => one({ rpe: v })} />,
            <button key={i + "x"} className="x" data-on={state} aria-label={`${nm}: tap for done, tap again for failed`}
              onClick={() => {
                const sd = rx.eachSide ? side : undefined;
                if (state === "" || state === "filled") { onSetDone(); setMany([{ i, p: { weight: l.weight ?? lastW ?? rx.load, reps: l.reps ?? defaultReps(rx, lastR), failed: false, done: true }, side: sd }]); }
                else if (state === "ok") setMany([{ i, p: { failed: true }, side: sd }]);
                else setMany([{ i, p: { failed: false, done: false }, side: sd }]);
              }}>{state === "fail" ? "✗" : state === "ok" || state === "filled" ? "✓" : ""}</button>,
            dropRow(i, l, side),
            rx.eachSide && !first && !lastRow ? <span key={i + "sep"} className="setsep" aria-hidden="true" /> : null,
          ];
        })}
      </div>
      {footer}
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

function Done({ session, title, filed, prs, units, drawAfter, onReopen }: { session: Session; drawAfter: number; title: string; filed: Suggestion[]; prs: PR[]; units: string; onReopen: () => void }) {
  const r = recap(session);
  const [pic, setPic] = useState<{ blob: Blob; url: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // drawn ahead of time: iPhones only open the share sheet straight from a tap
  useEffect(() => {
    let live = true, url = "";
    // wait for the sword cut to finish, so drawing the picture doesn't make it stutter
    const t = window.setTimeout(() => shareCard({ title, date: fmtDate(fromYmd(session.date), { weekday: "long", month: "long", day: "numeric" }), recap: recap(session), prs, units })
      .then(blob => { if (live) { url = URL.createObjectURL(blob); setPic({ blob, url }); } })
      .catch(() => { /* no picture: the rest of the screen still works */ }), drawAfter);
    return () => { live = false; window.clearTimeout(t); if (url) URL.revokeObjectURL(url); };
  }, [session.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="stack">
      <div className="donecard">
        <h2>Workout done</h2>
        <div className="nums">
          {r.minutes != null && <div><b>{r.minutes}</b><span>minutes</span></div>}
          {r.lifted > 0 && <div><b>{r.lifted.toLocaleString("en-US")}</b><span>{units} lifted</span></div>}
          <div><b>{r.sets}</b><span>{r.sets === 1 ? "set" : "sets"}</span></div>
        </div>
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
      {pic && r.sets > 0 && (
        <div className="card flat sharebox">
          <img src={pic.url} alt="Your workout card" />
          <div className="grow">
            <h3>Share your workout</h3>
            <p className="small mute" style={{ margin: "4px 0 0" }}>Sized for your story.</p>
            <button className="btn small" style={{ minHeight: 44 }} onClick={async () => { if (await sharePicture(pic.blob, "train-with-euro.png") === "saved") setMsg("Picture saved to your downloads."); }}>Share</button>
            {msg && <p className="small" role="status" style={{ margin: "8px 0 0" }}>{msg}</p>}
          </div>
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
