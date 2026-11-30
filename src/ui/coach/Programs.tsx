import { useState } from "react";
import { Link } from "react-router-dom";
import type { Profile } from "../../lib/types";
import { LIBRARY, assignProgram, defaultStart, type ProgramFile } from "../../lib/library";
import { Empty, Err, Loading, useLoad } from "../common";
import PhonePreview from "./PhonePreview";

/** Load every library program (each is a separate small download). */
export function useLibrary() {
  return useLoad(async () => {
    const all = await Promise.all(LIBRARY.map(async e => ({ slug: e.slug, p: await e.load() })));
    return all.sort((a, b) => a.p.title.localeCompare(b.p.title));
  }, []);
}

export const programStats = (p: ProgramFile) => {
  const weeks = p.weeks || Math.max(...p.workouts.map(w => w.week));
  const perWeek = Math.round(p.workouts.length / weeks);
  const days = new Set(p.workouts.filter(w => w.week === 1).map(w => w.day)).size;
  return { weeks, perWeek, days };
};

export default function Programs({ clients }: { clients: Profile[] }) {
  const { data, error } = useLibrary();
  const [open, setOpen] = useState<string | null>(null);
  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty>No programs in your library yet.</Empty>;
  return (
    <div className="stack">
      <p className="small mute" style={{ margin: 0 }}>Your saved programs. Give one to a client with a start date: they get their own copy, so changes for one client never touch the others.</p>
      {data.map(({ slug, p }) => {
        const st = programStats(p);
        return (
          <div key={slug} className="card flat">
            <div className="row">
              <div className="grow">
                <h3>{p.title}</h3>
                <div className="small mute">{st.weeks} weeks · {st.days} training day{st.days === 1 ? "" : "s"} a week · {st.perWeek} sessions a week{p.units ? ` · ${p.units}` : ""}</div>
              </div>
              <button className="btn ghost small" onClick={() => setOpen(open === slug ? null : slug)}>{open === slug ? "Close" : "Open"}</button>
            </div>
            {p.description && <p className="small" style={{ margin: "8px 0 0" }}>{p.description}</p>}
            {open === slug && <ProgramOpen slug={slug} p={p} clients={clients} />}
          </div>
        );
      })}
    </div>
  );
}

function ProgramOpen({ slug, p, clients }: { slug: string; p: ProgramFile; clients: Profile[] }) {
  const [week, setWeek] = useState(1);
  const [preview, setPreview] = useState<(ProgramFile["workouts"][number]) | null>(null);
  const st = programStats(p);
  const ws = p.workouts.filter(w => w.week === week).sort((a, b) => a.day - b.day);
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      <div className="chips">{Array.from({ length: st.weeks }, (_, i) => <button key={i} className="chip" aria-pressed={week === i + 1} onClick={() => setWeek(i + 1)}>W{i + 1}</button>)}</div>
      {preview && <PhonePreview w={{ ...preview, eyebrow: `Week ${preview.week} · Day ${preview.day}` }} units={p.units || "kg"} onClose={() => setPreview(null)} />}
      {ws.map((w, i) => (
        <details key={i} className="wk">
          <summary><b>Day {w.day}</b> · {w.title} <span className="mute small">· ~{w.minutes} min</span>
            <button className="link small" style={{ marginLeft: 10 }} onClick={e => { e.preventDefault(); setPreview(w as any); }}>Preview</button></summary>
          {w.blocks.map((b, bi) => (
            <div key={bi} className="small" style={{ marginTop: 6 }}>
              <div className="eyebrow">{b.title}</div>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {b.items.map((it, k) => <li key={k}>{it.name} · {it.warmup ? it.reps : `${it.sets}×${it.reps}${it.eachSide ? "/side" : ""}`}{it.load != null ? ` @ ${it.load} ${p.units || ""}` : ""}</li>)}
              </ul>
            </div>
          ))}
        </details>
      ))}
      <AssignForm slug={slug} p={p} clients={clients} />
    </div>
  );
}

function AssignForm({ slug, p, clients }: { slug: string; p: ProgramFile; clients: Profile[] }) {
  const [to, setTo] = useState(clients[0]?.id || "");
  const [start, setStart] = useState(defaultStart(p));
  const [title, setTitle] = useState(p.title);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: string; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!clients.length) return <p className="small mute">Clients show up here once they've signed in to the app.</p>;
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      await assignProgram(to, p, { startDate: start, title, setUnits: true, from: "your library" });
      setDone({ id: to, name: clients.find(c => c.id === to)?.name || "client" });
    } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };
  return (
    <div className="card stack" style={{ background: "var(--paper)" }} data-slug={slug}>
      <b>Give to a client</b>
      <label className="f">Client
        <select value={to} onChange={e => { setTo(e.target.value); setDone(null); }}>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </label>
      <div className="row">
        <label className="f grow">Starts <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label className="f grow">Title <input type="text" value={title} onChange={e => setTitle(e.target.value)} /></label>
      </div>
      {p.units && <p className="small mute" style={{ margin: 0 }}>Weights are in {p.units}. A new client switches to {p.units}; a client who's already training keeps their units and the weights are converted.</p>}
      {err && <p className="small" style={{ color: "var(--warn)", margin: 0 }}>{err}</p>}
      {done
        ? <p className="small" role="status" style={{ margin: 0 }}>Added for {done.name}. <Link to={`/client/${done.id}`}>Open {done.name} →</Link></p>
        : <button className="btn small" disabled={busy || !start || !to} onClick={go}>{busy ? "Adding…" : "Add program"}</button>}
    </div>
  );
}
