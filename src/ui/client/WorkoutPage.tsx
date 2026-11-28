import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type {
  Block, ClientSettings, Exercise as LibExercise, MuscleFeedback, Profile, Readiness, Rx, Session, SetLog, Suggestion, Workout,
} from "../../lib/types";
import { exKey, store } from "../../lib/store";
import ExerciseDemo from "../ExerciseDemo";
import WorkoutOverview from "../WorkoutOverview";
import CardioLog from "./Cardio";
import { finishSession, startSession } from "../../lib/actions";
import { fmtClock, painSwap, trainedMuscles, type PR } from "../../lib/engine";
import { extractFrames } from "../../lib/frames";
import { fmtDate, uid, workoutDate } from "../../lib/util";
import { Chips, Err, Loading, useLoad } from "../common";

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
        eyebrow={`Week ${w.week} · ${fmtDate(date)}`} onBack={() => nav("/")} onStart={() => setStage("check")} />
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
  const update = (fn: (s: Session) => Session) => {
    const next = fn(JSON.parse(JSON.stringify(session)));
    setSession(next); setSaved(false);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => store.saveSession(next).then(() => setSaved(true)), 500);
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

  const lastLogs = (rx: Rx): SetLog[] | undefined => {
    if (!prev || !prevW) return undefined;
    const old = prevW.blocks.flatMap(b => b.items).find(i => i.name === rx.name);
    return old ? prev.logs[old.id] : undefined;
  };

  return (
    <div>
      {session.todayChanges.length > 0 && (
        <div className="banner">
          <b>Adjusted for today</b>
          <ul>{session.todayChanges.map((c, i) => <li key={i}>{c}</li>)}</ul>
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
      <p className="small mute center">{saved ? "Saved" : "Saving…"}</p>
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
  const skipped = session.skipped?.includes(rx.id);
  const unit = settings.units;
  const rows: { side?: "L" | "R"; i: number }[] = [];
  for (let s = 0; s < rx.sets; s++) {
    if (rx.eachSide) { rows.push({ side: "L", i: rows.length }); rows.push({ side: "R", i: rows.length }); }
    else rows.push({ i: rows.length });
  }
  const setLog = (i: number, p: Partial<SetLog>, side?: "L" | "R") => update(s => {
    const arr = [...(s.logs[rx.id] || [])];
    arr[i] = { ...(arr[i] || {}), ...p, ...(side ? { side } : {}) };
    return { ...s, logs: { ...s.logs, [rx.id]: arr } };
  });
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
    return (
      <div className="ex warm row">
        <div className="grow">
          <div className="name" style={{ fontSize: 16 }}>{rx.name}</div>
          <div className="rx">{rx.reps}</div>
          {open && (libEx ? <ExerciseDemo ex={libEx} extraCue={rx.cue} /> : rx.cue && <div className="cue">{rx.cue}</div>)}
          {(rx.cue || libEx) && <button className="link small" onClick={() => setOpen(!open)}>{open ? "Hide how-to" : libEx?.videoKey || libEx?.youtubeUrl ? "▶ Watch how" : "How to"}</button>}
        </div>
        <button className="chip" aria-pressed={done} onClick={() => setLog(0, { reps: done ? undefined : 1 })}>{done ? "Done ✓" : "Done?"}</button>
      </div>
    );
  }

  return (
    <div className={`ex${skipped ? " skipped" : ""}`}>
      <div className="row">
        <div className="grow">
          <div className="name">{rx.name}</div>
          <div className="rx">{rxLine}</div>
        </div>
        {rx.locked && <span className="tag">Set by Euro</span>}
      </div>
      {open && (libEx ? <ExerciseDemo ex={libEx} extraCue={rx.cue} /> : rx.cue && <div className="cue">{rx.cue}</div>)}
      {(rx.cue || libEx) && <button className="link small" onClick={() => setOpen(!open)}>{open ? "Hide how-to" : libEx?.videoKey || libEx?.youtubeUrl ? "▶ Watch how" : "How to"}</button>}
      {skipped ? <p className="small" style={{ color: "var(--warn)" }}>Stopped today because of pain. Euro has a note.</p> : rx.kind === "cardio" ? (
        <CardioLog rx={rx} logs={logs} units={settings.units} setLog={(i, p) => setLog(i, p)} />
      ) : (
        <div className="sets">
          <span className="h">Set</span><span className="h">{unit}</span><span className="h">Reps</span><span className="h">RPE</span><span className="h">✓</span>
          {rows.map(({ side, i }) => {
            const l = logs[i] || {};
            const lastW = last?.[i]?.weight, lastR = last?.[i]?.reps;
            const state = l.failed ? "fail" : l.reps != null && l.weight != null ? "ok" : "";
            return [
              <span key={i + "n"} className="n">{side ? `${Math.floor(i / 2) + 1}${side}` : i + 1}</span>,
              <input key={i + "w"} inputMode="decimal" aria-label={`Set ${i + 1} weight`} value={l.weight ?? ""}
                className={oddWeight(l.weight, lastW ?? rx.load) ? "odd" : undefined} title={oddWeight(l.weight, lastW ?? rx.load) ? "That's more than double last time. Typo?" : undefined} placeholder={String(lastW ?? rx.load ?? "")}
                onFocus={e => {
                  // prefill the suggested weight and select it in the same tick, so the first keystroke replaces it
                  const el = e.target;
                  if (!el.value && el.placeholder) { el.value = el.placeholder; setLog(i, { weight: Number(el.placeholder) }, side); }
                  el.select();
                }}
                onChange={e => setLog(i, { weight: e.target.value === "" ? undefined : Number(e.target.value) }, side)} />,
              <input key={i + "r"} inputMode="numeric" aria-label={`Set ${i + 1} reps`} value={l.reps ?? ""} placeholder={lastR != null ? String(lastR) : rx.reps}
                onChange={e => setLog(i, { reps: e.target.value === "" ? undefined : Number(e.target.value) }, side)} />,
              <input key={i + "p"} inputMode="decimal" aria-label={`Set ${i + 1} RPE`} value={l.rpe ?? ""} placeholder={rx.rpe ? String(rx.rpe) : "RPE"}
                onChange={e => setLog(i, { rpe: e.target.value === "" ? undefined : Math.min(10, Number(e.target.value)) }, side)} />,
              <button key={i + "x"} className="x" data-on={state} aria-label={`Set ${i + 1}: tap for done, tap again for failed`}
                onClick={() => {
                  if (state === "") onSetDone();
                  setLog(i, state === "fail" ? { failed: false } : state === "ok" ? { failed: true } : { weight: l.weight ?? lastW ?? rx.load, reps: l.reps ?? (lastR ?? undefined), failed: false }, side);
                }}>
                {state === "fail" ? "✗" : state === "ok" ? "✓" : ""}
              </button>,
              l.failed ? (
                <div key={i + "d"} style={{ gridColumn: "2 / span 4" }} className="row small">
                  <span className="mute">Drop set:</span>
                  <input style={{ width: 70 }} inputMode="decimal" placeholder={unit} value={l.drop?.weight ?? ""} onChange={e => setLog(i, { drop: { ...l.drop, weight: Number(e.target.value) || undefined } }, side)} />
                  <input style={{ width: 60 }} inputMode="numeric" placeholder="reps" value={l.drop?.reps ?? ""} onChange={e => setLog(i, { drop: { ...l.drop, reps: Number(e.target.value) || undefined } }, side)} />
                </div>
              ) : null,
            ];
          })}
        </div>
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
    </div>
  );
}

/** A weight more than double the reference is probably a typo (e.g. "1616"). */
const oddWeight = (w?: number, ref?: number) => w != null && ref != null && ref > 0 && w > ref * 2;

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
  return (
    <div className="stack">
      <div className="card dark"><h2>How did it go?</h2><p className="mute small" style={{ margin: "6px 0 0" }}>This sets how many sets you get next week. Euro checks every change.</p></div>
      {muscles.map(m => (
        <div key={m} className="card stack">
          <h3 style={{ textTransform: "capitalize" }}>{m}</h3>
          <div><span className="small mute">Pump</span><Chips label={`${m} pump`} value={fb[m]?.pump} onChange={v => set(m, { pump: v })} options={PUMP as any} /></div>
          <div><span className="small mute">Soreness after last time</span><Chips label={`${m} soreness`} value={fb[m]?.soreness} onChange={v => set(m, { soreness: v })} options={SORE as any} /></div>
          <div><span className="small mute">Workload</span><Chips label={`${m} workload`} value={fb[m]?.workload} onChange={v => set(m, { workload: v })} options={LOAD as any} /></div>
          <label className="switch small"><input type="checkbox" checked={!!fb[m]?.jointPain} onChange={e => set(m, { jointPain: e.target.checked })} /> Joints hurt</label>
        </div>
      ))}
      <button className="btn block" disabled={busy} onClick={() => submit()}>{busy ? "Saving…" : `Save${complete.length < muscles.length ? ` (${complete.length}/${muscles.length} answered)` : ""}`}</button>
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
