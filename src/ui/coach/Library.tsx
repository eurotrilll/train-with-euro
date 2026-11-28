import { useRef, useState } from "react";
import { MUSCLES, type Equipment, type Exercise, type Muscle } from "../../lib/types";
import { exKey, store } from "../../lib/store";
import { Chips, Empty, Err, Loading, useLoad } from "../common";
import MuscleMap from "../LazyMuscleMap";
import { DemoVideo } from "../ExerciseDemo";

const EQUIPMENT: { v: Equipment; t: string }[] = [
  { v: "kettlebell", t: "Kettlebell" }, { v: "dumbbell", t: "Dumbbell" }, { v: "barbell", t: "Barbell" },
  { v: "bodyweight", t: "Bodyweight" }, { v: "band", t: "Band" }, { v: "cable", t: "Cable" },
  { v: "machine", t: "Machine" }, { v: "other", t: "Other" },
];

const blank = (): Exercise => ({ id: "", name: "", primary: [], secondary: [], equipment: "kettlebell", cues: "", tags: [] });

export default function Library() {
  const { data, error, reload } = useLoad(() => store.listExercises(), []);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Exercise | null>(null);
  if (error) return <Err msg={error.includes("exercises") ? `${error}. Run supabase/migrations/002_exercise_library.sql in Supabase first.` : error} />;
  if (!data) return <Loading />;

  if (editing) {
    return <Editor start={editing} existing={data} onClose={changed => { setEditing(null); if (changed) reload(); }} />;
  }

  const needle = exKey(q);
  const shown = data.filter(e => !needle || exKey(e.name).includes(needle) || e.primary.some(m => m.includes(needle)) || e.equipment.includes(needle));
  const withVideo = data.filter(e => e.videoKey || e.youtubeUrl).length;

  return (
    <div className="stack">
      <div className="row">
        <input type="text" className="grow" placeholder="Search moves or muscles" value={q} onChange={e => setQ(e.target.value)} aria-label="Search library" style={{ flex: 1 }} />
        <button className="btn" onClick={() => setEditing(blank())}>+ New</button>
      </div>
      <p className="small mute" style={{ margin: 0 }}>{data.length} move{data.length === 1 ? "" : "s"} · {withVideo} with video</p>
      {!data.length && <Empty>Your library is empty. Add your first move: name, a short demo video, plain cues and the muscles it works.</Empty>}
      {shown.map(e => (
        <button key={e.id} className="card flat tap row libitem" onClick={() => setEditing(e)}>
          <div className="thumb">
            {e.videoKey ? <video src={`/api/videos/${e.videoKey}#t=0.5`} muted playsInline preload="metadata" /> : <span>{e.youtubeUrl ? "▶" : "No video"}</span>}
          </div>
          <div className="grow" style={{ textAlign: "left" }}>
            <h3>{e.name}</h3>
            <div className="small mute" style={{ textTransform: "capitalize" }}>{[...e.primary, e.equipment].join(" · ")}</div>
          </div>
          <span>→</span>
        </button>
      ))}
      {data.length > 0 && !shown.length && <Empty>Nothing matches “{q}”.</Empty>}
    </div>
  );
}

function Editor({ start, existing, onClose }: { start: Exercise; existing: Exercise[]; onClose: (changed: boolean) => void }) {
  const [e, setE] = useState<Exercise>(start);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [ytOpen, setYtOpen] = useState(!!start.youtubeUrl);
  const uploaded = useRef<string[]>([]); // keys uploaded in this edit, cleaned up if not kept
  const file = useRef<HTMLInputElement>(null);
  const set = (p: Partial<Exercise>) => setE(x => ({ ...x, ...p }));

  const toggle = (m: Muscle, which: "primary" | "secondary") => setE(x => {
    const other = which === "primary" ? "secondary" : "primary";
    const on = x[which].includes(m);
    return { ...x, [which]: on ? x[which].filter(v => v !== m) : [...x[which], m], [other]: x[other].filter(v => v !== m) };
  });

  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 95 * 1024 * 1024) { setMsg("That video is over 95 MB. Trim it to the key reps (10–30 seconds is ideal)."); return; }
    setMsg(null); setPct(0);
    try {
      const key = await store.uploadVideo(f, setPct);
      uploaded.current.push(key);
      set({ videoKey: key });
    } catch (err: any) {
      setMsg(err.message || String(err));
    } finally {
      setPct(null);
      if (file.current) file.current.value = "";
    }
  };

  const cleanup = (keep?: string) =>
    Promise.all(uploaded.current.filter(k => k !== keep).map(k => store.deleteVideo(k)));

  const save = async () => {
    const name = e.name.trim();
    if (!name) { setMsg("Give the move a name."); return; }
    if (existing.some(x => x.id !== e.id && exKey(x.name) === exKey(name))) { setMsg(`"${name}" is already in your library.`); return; }
    setBusy(true); setMsg(null);
    try {
      const saved = await store.saveExercise({ ...e, name, youtubeUrl: e.youtubeUrl?.trim() || undefined });
      await cleanup(saved.videoKey);
      if (start.videoKey && start.videoKey !== saved.videoKey) await store.deleteVideo(start.videoKey);
      onClose(true);
    } catch (err: any) { setMsg(err.message || String(err)); setBusy(false); }
  };

  const cancel = async () => { await cleanup(start.videoKey); onClose(false); };

  const remove = async () => {
    if (!confirm(`Delete "${start.name}" from your library? Programs that use it keep working; they just lose the demo.`)) return;
    setBusy(true);
    try {
      await store.deleteExercise(start.id);
      await cleanup();
      if (start.videoKey) await store.deleteVideo(start.videoKey);
      onClose(true);
    } catch (err: any) { setMsg(err.message || String(err)); setBusy(false); }
  };

  return (
    <div className="card stack">
      <div className="row">
        <h2 className="grow">{start.id ? "Edit move" : "New move"}</h2>
        <button className="link" onClick={cancel}>Cancel</button>
      </div>

      <label className="f">Name
        <input type="text" value={e.name} onChange={x => set({ name: x.target.value })} placeholder="e.g. Kettlebell Gorilla Row" />
      </label>
      <p className="small mute" style={{ margin: "4px 0 0" }}>Use the exact name from your programs so the demo shows up for clients automatically.</p>

      <div>
        <b>Demo video</b>
        {(e.videoKey || e.youtubeUrl) && <div style={{ marginTop: 8 }}><DemoVideo ex={e} /></div>}
        {pct != null && (
          <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${pct}%` }} />
            <em>{pct < 100 ? `Uploading… ${pct}%` : "Finishing…"}</em>
          </div>
        )}
        <input ref={file} type="file" accept="video/mp4,video/quicktime,video/webm,video/*" hidden onChange={x => pick(x.target.files?.[0])} />
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn small" disabled={pct != null} onClick={() => file.current?.click()}>{e.videoKey ? "Replace video" : "Upload video"}</button>
          {e.videoKey && <button className="btn ghost small" disabled={pct != null} onClick={() => set({ videoKey: undefined })}>Remove video</button>}
          {!e.videoKey && !ytOpen && <button className="link" onClick={() => setYtOpen(true)}>Use a YouTube link instead</button>}
        </div>
        <p className="small mute" style={{ margin: "6px 0 0" }}>Short clips work best: 10–30 seconds, filmed side-on, MP4 or iPhone video.</p>
        {!e.videoKey && ytOpen && (
          <label className="f" style={{ marginTop: 8 }}>YouTube link
            <input type="text" value={e.youtubeUrl || ""} onChange={x => set({ youtubeUrl: x.target.value })} placeholder="https://youtube.com/shorts/…" />
          </label>
        )}
      </div>

      <label className="f">How to do it
        <textarea value={e.cues} onChange={x => set({ cues: x.target.value })} rows={5}
          placeholder={"One step per line, in plain words. For example:\nStand with feet a bit wider than your hips\nKeep your chest up and lower until your thighs are level with the floor\nPush the floor away to stand back up"} />
      </label>

      <div>
        <b>Equipment</b>
        <Chips label="Equipment" value={e.equipment} onChange={v => set({ equipment: v })} options={EQUIPMENT} />
      </div>

      <div>
        <b>Main muscles</b> <span className="small mute">(red)</span>
        <div className="chips" role="group" aria-label="Main muscles">
          {MUSCLES.map(m => <button key={m} type="button" className="chip cap" aria-pressed={e.primary.includes(m)} onClick={() => toggle(m, "primary")}>{m}</button>)}
        </div>
      </div>
      <div>
        <b>Helping muscles</b> <span className="small mute">(light red)</span>
        <div className="chips" role="group" aria-label="Helping muscles">
          {MUSCLES.map(m => <button key={m} type="button" className="chip cap soft" aria-pressed={e.secondary.includes(m)} onClick={() => toggle(m, "secondary")}>{m}</button>)}
        </div>
      </div>
      <MuscleMap primary={e.primary} secondary={e.secondary} />

      {msg && <p className="small" style={{ color: "var(--warn)", margin: 0 }}>{msg}</p>}
      <button className="btn block" disabled={busy || pct != null} onClick={save}>{busy ? "Saving…" : "Save move"}</button>
      {start.id && <button className="link" style={{ color: "var(--warn)" }} disabled={busy} onClick={remove}>Delete this move</button>}
    </div>
  );
}
