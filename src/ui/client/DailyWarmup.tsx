import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Profile } from "../../lib/types";
import { store } from "../../lib/store";
import { WARMUP, markWarmupDone, warmupDoneToday, warmupMinutes, warmupStreak } from "../../lib/warmup";

/**
 * Euro's daily dynamic warm-up, guided: each move loops its part of his video,
 * with his cue, a timer that moves on by itself, and an easier version for anyone who needs it.
 */
export default function DailyWarmup({ me }: { me: Profile }) {
  const nav = useNavigate();
  const [step, setStep] = useState<"intro" | "go" | "done">("intro");
  const [i, setI] = useState(0);
  const [left, setLeft] = useState(WARMUP.moves[0].seconds);
  const [paused, setPaused] = useState(false);
  const [easier, setEasier] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const move = WARMUP.moves[i];
  useEffect(() => { window.scrollTo(0, 0); }, [step]);

  // play this move's slice of the video on a loop
  useEffect(() => {
    const v = video.current;
    if (!v || step !== "go") return;
    const seek = () => { try { v.currentTime = move.start; } catch { /* not loaded yet */ } };
    seek();
    const loop = () => { if (v.currentTime >= move.end || v.currentTime < move.start - 0.5) seek(); };
    v.addEventListener("timeupdate", loop);
    v.addEventListener("loadedmetadata", seek);
    if (!paused) v.play().catch(() => undefined);
    return () => { v.removeEventListener("timeupdate", loop); v.removeEventListener("loadedmetadata", seek); };
  }, [i, step, move.start, move.end, paused]);

  // the timer: counts down, then moves on by itself
  useEffect(() => {
    if (step !== "go" || paused) return;
    const t = window.setInterval(() => setLeft(s => s - 1), 1000);
    return () => window.clearInterval(t);
  }, [step, paused, i]);
  useEffect(() => {
    if (step !== "go" || left > 0) return;
    if (i < WARMUP.moves.length - 1) { try { navigator.vibrate?.(80); } catch { /* ignore */ } go(i + 1); }
    else finish();
  });

  const go = (n: number) => { setI(n); setLeft(WARMUP.moves[n].seconds); };
  const finish = async () => {
    setStep("done");
    video.current?.pause();
    markWarmupDone();
    store.addLog({ clientId: me.id, by: "client", text: "Did the morning warm-up" }).catch(() => undefined);
  };

  if (step === "intro") {
    return (
      <div>
        <div className="hero">
          <Link to="/" className="link">← Back</Link>
          <div className="eyebrow" style={{ marginTop: 12 }}>Every day · about {warmupMinutes()} min</div>
          <h1 style={{ marginTop: 4 }}>{WARMUP.title}</h1>
          <p className="mute" style={{ margin: "6px 0 0" }}>{WARMUP.subtitle}. Do it in the morning or before you train.</p>
        </div>
        <img src={WARMUP.poster} alt="" className="wu-poster" />
        <ol className="wu-list">
          {WARMUP.moves.map(m => <li key={m.name}><b>{m.name}</b> <span className="mute">· {m.cue.toLowerCase()} · {m.seconds}s</span></li>)}
        </ol>
        <label className="switch" style={{ marginTop: 12 }}><input type="checkbox" checked={easier} onChange={e => setEasier(e.target.checked)} /> Show the easier version of each move</label>
        <button className="btn block" style={{ marginTop: 16 }} onClick={() => { setStep("go"); go(0); }}>Start</button>
        {warmupStreak() > 0 && <p className="small mute center">{warmupStreak()} day{warmupStreak() === 1 ? "" : "s"} in a row</p>}
      </div>
    );
  }

  if (step === "done") {
    const streak = warmupStreak();
    return (
      <div className="wu-done">
        <div className="card dark center">
          <div style={{ fontSize: 40 }}>✓</div>
          <h2>Warm-up done</h2>
          <p style={{ color: "#dcd8d0", margin: "10px 0 0" }}>{WARMUP.outro}</p>
          {streak > 1 && <p className="small" style={{ color: "#bdb9b1", margin: "10px 0 0" }}>{streak} days in a row</p>}
        </div>
        <button className="btn block" style={{ marginTop: 16 }} onClick={() => nav("/")}>Home</button>
      </div>
    );
  }

  const total = move.seconds;
  return (
    <div className="wu">
      <div className="wu-top">
        <button className="link" onClick={() => { video.current?.pause(); setStep("intro"); }}>✕ Stop</button>
        <span className="small mute">{i + 1} / {WARMUP.moves.length}</span>
      </div>
      <div className="wu-video">
        <video ref={video} src={WARMUP.video} poster={WARMUP.poster} muted playsInline autoPlay preload="auto" aria-label={`${move.name} demo`} />
        <div className="wu-bar"><span style={{ width: `${Math.max(0, Math.min(100, ((total - left) / total) * 100))}%` }} /></div>
      </div>
      <div className="wu-info">
        <h2>{move.name}</h2>
        <div className="wu-cue">{move.cue}</div>
        <p className="small" style={{ margin: "8px 0 0" }}>{easier ? <><b>Easier:</b> {move.easier}</> : move.how}</p>
        <button className="link small" onClick={() => setEasier(!easier)}>{easier ? "Show the full version" : "Need it easier?"}</button>
      </div>
      <div className="wu-clock" aria-live="off">{Math.max(0, left)}</div>
      <div className="row wu-controls">
        <button className="btn ghost small" disabled={i === 0} onClick={() => go(i - 1)} aria-label="Previous move">‹ Back</button>
        <button className="btn small grow" onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"}</button>
        <button className="btn ghost small" onClick={() => setLeft(s => s + 10)}>+10s</button>
        <button className="btn ghost small" onClick={() => (i < WARMUP.moves.length - 1 ? go(i + 1) : finish())} aria-label="Next move">Next ›</button>
      </div>
      {i < WARMUP.moves.length - 1 && <p className="small mute center" style={{ marginTop: 10 }}>Next: {WARMUP.moves[i + 1].name}</p>}
    </div>
  );
}

/** Home-screen card: once a day. */
export function WarmupCard() {
  const days = warmupStreak();
  const doneToday = warmupDoneToday();
  return (
    <Link to="/warmup" className="card flat tap row wu-card">
      <img src={WARMUP.poster} alt="" />
      <div className="grow">
        <div className="eyebrow">{doneToday ? "Done today ✓" : "Every day · 5 min"}</div>
        <h3 style={{ marginTop: 4 }}>{WARMUP.title}</h3>
        <div className="small mute">{days > 1 ? `${days} days in a row` : "Wake up your joints, open your hips"}</div>
      </div>
      <span aria-hidden="true">›</span>
    </Link>
  );
}
