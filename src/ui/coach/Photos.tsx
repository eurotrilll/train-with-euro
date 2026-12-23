import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { store } from "../../lib/store";
import { daysBetween, dueFor, EVERY_DAYS, POSES, setsOf, shiftDay, shrinkPhoto, type PhotoClient, type PhotoSet, type Pose } from "../../lib/photos";
import { fmtDate, fromYmd, uid, ymd } from "../../lib/util";
import { Chips, Empty, Err, Loading, useLoad } from "../common";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const nice = (d: string) => fmtDate(fromYmd(d), { month: "short", day: "numeric", year: "numeric" });
const today = () => ymd(new Date());
const SHOW = "twe-photos-show";

/* Photos need the coach's sign-in, so a plain <img src> can't load them. Kept in memory only, until the page closes. */
const loaded = new Map<string, Promise<string>>();
function urlFor(key: string): Promise<string> {
  let p = loaded.get(key);
  if (!p) {
    p = store.loadPhoto(key).then(b => URL.createObjectURL(b));
    p.catch(() => loaded.delete(key));
    loaded.set(key, p);
  }
  return p;
}
async function removePhoto(key: string) {
  await store.deletePhoto(key);
  loaded.get(key)?.then(u => URL.revokeObjectURL(u)).catch(() => undefined);
  loaded.delete(key);
}

function Photo({ k, alt }: { k: string; alt: string }) {
  const [url, setUrl] = useState<string>();
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let live = true;
    setUrl(undefined); setBad(false);
    urlFor(k).then(u => live && setUrl(u)).catch(() => live && setBad(true));
    return () => { live = false; };
  }, [k]);
  return url ? <img src={url} alt={alt} /> : <span>{bad ? "Couldn't load" : "Loading…"}</span>;
}

/** Dashboard: who needs photos now */
export function PhotosCard() {
  const { data, error } = useLoad(() => store.listPhotos(), []);
  if (!data && !error) return null;
  const due = (data?.clients || []).filter(c => !c.archived && dueFor(c, setsOf(data!.sets, c.id), today()).now);
  return (
    <Link to="/coach/photos" className="card photo-card row">
      <span className="grow"><b>Progress photos</b><small className="mute">{error || (!data!.clients.length ? "Front, side and back, every 4 weeks. Add your first client." : due.length ? `Due now: ${due.map(c => c.name).join(", ")}` : "Everyone is up to date.")}</small></span>
      {due.length > 0 && <span className="tag warn">{due.length} due</span>}
      <span aria-hidden="true">→</span>
    </Link>
  );
}

export default function Photos() {
  const [params, setParams] = useSearchParams();
  const { data, error, reload } = useLoad(() => store.listPhotos(), []);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <Err msg={error} />;
  if (!data) return <Loading />;

  /** One change at a time. `f` returns what to say when it worked; true = it worked. */
  const run = async (doing: string, f: () => Promise<string>) => {
    if (busy) return false;
    setBusy(true); setMsg({ text: doing });
    try { setMsg({ text: await f() }); return true; }
    catch (e: any) { setMsg({ text: e?.message || String(e), bad: true }); return false; }
    finally { setBusy(false); reload(); }
  };
  const open = (id?: string) => { setMsg(null); setParams(id ? { c: id } : {}); window.scrollTo(0, 0); };
  const one = data.clients.find(c => c.id === params.get("c"));
  return (
    <div className="stack">
      {msg && <div className={`card small photo-msg${msg.bad ? " warn" : ""}`} role={msg.bad ? "alert" : "status"}>{msg.text}</div>}
      {one ? <Folder key={one.id} c={one} sets={setsOf(data.sets, one.id)} busy={busy} run={run} back={() => open()} />
        : <Board clients={data.clients} sets={data.sets} busy={busy} run={run} open={open} />}
    </div>
  );
}

type Run = (doing: string, f: () => Promise<string>) => Promise<boolean>;

function Board({ clients, sets, busy, run, open }: { clients: PhotoClient[]; sets: PhotoSet[]; busy: boolean; run: Run; open: (id: string) => void }) {
  const [name, setName] = useState("");
  // hidden until asked, so nobody's photos are on screen when the page opens on a gym floor
  const [show, setShow] = useState(() => { try { return sessionStorage.getItem(SHOW) === "1"; } catch { return false; } });
  const { data: relay } = useLoad(() => store.relayStatus().catch(() => null), []);
  const have = new Set(clients.map(c => c.name.trim().toLowerCase()));
  const fromRelay = (relay?.snapshot?.athletes || []).filter(a => !a.isCoach && !have.has(a.name.trim().toLowerCase()));
  const add = (n: string) => store.savePhotoClient({ id: uid(), name: n, due: today(), post: "", archived: false });
  const rows = clients.filter(c => !c.archived).map(c => ({ c, s: setsOf(sets, c.id) })).map(r => ({ ...r, d: dueFor(r.c, r.s, today()) }))
    .sort((a, b) => (a.d.days === b.d.days ? a.c.name.localeCompare(b.c.name) : a.d.days - b.d.days));
  const past = clients.filter(c => c.archived), due = rows.filter(r => r.d.now).length;
  return (
    <>
      <p className="mute">{!rows.length ? "Front, side and back, every 4 weeks." : due ? `${due} client${due === 1 ? " needs" : "s need"} photos now.` : "Everyone is up to date."}</p>
      <div className="row">
        <form className="row grow photo-add" onSubmit={async e => {
          e.preventDefault();
          const n = name.trim();
          if (n && await run("Adding…", async () => { if (have.has(n.toLowerCase())) throw new Error(`${n} already has a folder.`); await add(n); return `${n} added.`; })) setName("");
        }}>
          <input type="text" className="grow" value={name} onChange={e => setName(e.target.value)} placeholder="New client name" aria-label="New client name" maxLength={120} autoComplete="off" />
          <button className="btn" disabled={busy || !name.trim()}>Add client</button>
        </form>
        {sets.length > 0 && <button className="btn ghost" aria-pressed={show} onClick={() => { setShow(!show); try { sessionStorage.setItem(SHOW, show ? "0" : "1"); } catch { /* ignore */ } }}>{show ? "Hide photos" : "Show photos"}</button>}
      </div>
      {fromRelay.length > 0 && (
        <div className="card flat row"><span className="grow small">{fromRelay.length} Relay client{fromRelay.length === 1 ? " has" : "s have"} no folder: {fromRelay.map(a => a.name).join(", ")}</span>
          <button className="btn ghost small" disabled={busy} onClick={() => run("Adding…", async () => { for (const a of fromRelay) await add(a.name); return `${fromRelay.length} added.`; })}>Add {fromRelay.length === 1 ? "them" : "all"}</button></div>
      )}
      {!rows.length && <Empty>No clients yet. Add your first one above.</Empty>}
      <div className="photo-board">
        {rows.map(({ c, s, d }) => (
          <button key={c.id} className="photo-folder" onClick={() => open(c.id)}>
            <span className="photo-strip">{POSES.map(p => <span key={p} className="photo-frame">{show && s[0]?.[p] ? <Photo k={s[0][p]!} alt={`${c.name}, ${p}`} /> : <span>{cap(p)}{s[0]?.[p] ? " ✓" : ""}</span>}</span>)}</span>
            <span className="row"><b className="grow">{c.name}</b><span className={`tag${d.now ? " warn" : ""}`}>{d.text}</span></span>
            <small className="mute">{s[0] ? `Last set ${nice(s[0].date)}` : "No photos yet"}{d.date ? ` · ${d.now ? "due" : "next"} ${nice(d.date)}` : ""}</small>
          </button>
        ))}
      </div>
      {past.length > 0 && <div className="row small"><span className="mute">Past clients:</span>{past.map(c => <button key={c.id} className="link" onClick={() => open(c.id)}>{c.name}</button>)}</div>}
    </>
  );
}

function Folder({ c, sets, busy, run, back }: { c: PhotoClient; sets: PhotoSet[]; busy: boolean; run: Run; back: () => void }) {
  const d = dueFor(c, sets, today());
  const save = (patch: Partial<PhotoClient>) => run("Saving…", async () => { await store.savePhotoClient({ ...c, ...patch }); return "Saved."; });
  const remind = () => run("Copying…", async () => {
    const t = `Hey ${c.name.split(" ")[0]}! It's progress photo time 📸 Please send me 3: front, side and back. Stand tall and relaxed, full body in frame, same spot and same light each time. These are just for us to track your progress.`;
    try { await navigator.clipboard.writeText(t); return "Reminder copied. Paste it into a text."; } catch { return t; }
  });
  return (
    <>
      <button className="link" onClick={back}>← All clients</button>
      <div className="row"><h2 className="grow" style={{ margin: 0 }}>{c.name}</h2><span className={`tag${d.now ? " warn" : ""}`}>{d.text}</span></div>
      {d.date && <p className="small mute">{d.now ? "Due" : "Next set"} {nice(d.date)}</p>}
      <div className="row">
        <button className="btn ghost" disabled={busy} onClick={remind}>Copy reminder text</button>
        <label className="f">OK to post?
          <select value={c.post} disabled={busy} onChange={e => save({ post: e.target.value as PhotoClient["post"] })}>
            <option value="">Not asked yet</option><option value="no">No, keep private</option><option value="noface">Yes, face hidden</option><option value="yes">Yes</option>
          </select>
        </label>
        {!sets.length && <label className="f">First set due<DateBox value={c.due || ""} disabled={busy} onSave={v => save({ due: v || undefined })} /></label>}
      </div>
      <NewSet c={c} sets={sets} busy={busy} run={run} />
      {sets.length > 1 && <Compare sets={sets} />}
      <section className="stack">
        <h3>Date log</h3>
        {!sets.length && <p className="small mute">Nothing here yet. The first set you save becomes the starting point.</p>}
        {sets.map(s => <SetCard key={s.id} s={s} first={sets[sets.length - 1]} busy={busy} run={run} />)}
      </section>
      <div className="row">
        <button className="btn ghost small" disabled={busy} onClick={() => save({ archived: !c.archived })}>{c.archived ? "Move back to current clients" : "Move to past clients"}</button>
        <button className="btn ghost small" disabled={busy} onClick={async () => {
          if (!confirm(`Delete ${c.name}'s folder and every photo in it? This can't be undone.`)) return;
          // files first: if one can't be deleted, the folder stays so you can try again
          if (await run("Deleting…", async () => { for (const s of sets) for (const p of POSES) if (s[p]) await removePhoto(s[p]!); await store.deletePhotoClient(c.id); return "Folder deleted."; })) back();
        }}>Delete folder</button>
      </div>
    </>
  );
}

/** Saves when you leave the box: while a year is being typed, the browser reports dates like 0002-11-23. */
function DateBox({ value, onSave, label, ...rest }: { value: string; onSave: (v: string) => Promise<boolean>; label?: string; max?: string; disabled?: boolean }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input type="date" aria-label={label} value={v} {...rest} onChange={e => setV(e.target.value)} onBlur={async () => { if (v !== value && !(await onSave(v))) setV(value); }} />;
}

const pick = (f: (file: File) => void) => (e: ChangeEvent<HTMLInputElement>) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) f(x); };

function NewSet({ c, sets, busy, run }: { c: PhotoClient; sets: PhotoSet[]; busy: boolean; run: Run }) {
  const [files, setFiles] = useState<Partial<Record<Pose, { file: File; url: string }>>>({});
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const live = useRef(files);
  live.current = files;
  useEffect(() => () => { for (const p of POSES) if (live.current[p]) URL.revokeObjectURL(live.current[p]!.url); }, []);
  const chosen = POSES.filter(p => files[p]);
  const save = () => run(`Saving ${chosen.length} photo${chosen.length === 1 ? "" : "s"}…`, async () => {
    if (!date || date > today()) throw new Error("Pick a date that isn't in the future.");
    const same = sets.find(s => s.date === date), up: Partial<Record<Pose, string>> = {};
    try {
      for (const p of chosen) up[p] = await store.uploadPhoto(await shrinkPhoto(files[p]!.file));
      await store.savePhotoSet({ ...(same || { id: uid(), clientId: c.id, date }), note: note.trim() || same?.note || "", ...up });
    } catch (e) { // don't leave photos behind that no set points to
      await Promise.all(Object.values(up).map(k => store.deletePhoto(k).catch(() => undefined)));
      throw e;
    }
    for (const p of chosen) URL.revokeObjectURL(files[p]!.url);
    setFiles({}); setNote(""); setDate(today());
    if (same) for (const p of chosen) if (same[p]) await removePhoto(same[p]!);
    const last = sets[0] && sets[0].date > date ? sets[0].date : date;
    return `Saved. Next set is due ${nice(shiftDay(last, EVERY_DAYS))}.`;
  });
  return (
    <section className="card stack" aria-label="New set">
      <h3>New set</h3>
      <div className="photo-trio">
        {POSES.map(p => (
          <label key={p} className="photo-slot">
            {files[p] ? <img src={files[p]!.url} alt={`${cap(p)} preview`} /> : <span>Add {p}</span>}
            <input type="file" accept="image/*" aria-label={`Choose ${p} photo`} disabled={busy} onChange={pick(file => {
              if (files[p]) URL.revokeObjectURL(files[p]!.url);
              setFiles({ ...files, [p]: { file, url: URL.createObjectURL(file) } });
            })} />
          </label>
        ))}
      </div>
      <label className="f">Date taken<input type="date" value={date} max={today()} onChange={e => setDate(e.target.value)} /></label>
      <label className="f">Note<input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="Lighting, what changed, how they feel" /></label>
      <button className="btn block" disabled={busy || !chosen.length} onClick={save}>Save set</button>
    </section>
  );
}

function Compare({ sets }: { sets: PhotoSet[] }) {
  const [pose, setPose] = useState<Pose>("front");
  const [ids, setIds] = useState({ a: "", b: "" });
  const side = (x: "a" | "b") => {
    const s = sets.find(q => q.id === ids[x]) || (x === "a" ? sets[sets.length - 1] : sets[0]);
    return (
      <div>
        <select value={s.id} aria-label={x === "a" ? "First date" : "Second date"} onChange={e => setIds({ ...ids, [x]: e.target.value })}>{sets.map(q => <option key={q.id} value={q.id}>{nice(q.date)}</option>)}</select>
        <div className="photo-frame whole">{s[pose] ? <Photo k={s[pose]!} alt={`${cap(pose)}, ${nice(s.date)}`} /> : <span>No {pose} photo</span>}</div>
      </div>
    );
  };
  return (
    <section className="card stack" aria-label="Compare">
      <h3>Compare</h3>
      <Chips label="Pose" value={pose} options={POSES.map(p => ({ v: p, t: cap(p) }))} onChange={setPose} />
      <div className="photo-compare">{side("a")}{side("b")}</div>
    </section>
  );
}

function SetCard({ s, first, busy, run }: { s: PhotoSet; first: PhotoSet; busy: boolean; run: Run }) {
  const [note, setNote] = useState(s.note);
  const put = (p: Pose, file: File) => run("Saving photo…", async () => {
    const key = await store.uploadPhoto(await shrinkPhoto(file));
    try { await store.savePhotoSet({ ...s, [p]: key }); } catch (e) { await store.deletePhoto(key).catch(() => undefined); throw e; }
    if (s[p]) await removePhoto(s[p]!);
    return "Saved.";
  });
  const del = (p: Pose) => {
    if (!confirm(`Delete the ${p} photo from ${nice(s.date)}? This can't be undone.`)) return;
    run("Deleting…", async () => {
      await removePhoto(s[p]!);
      if (POSES.some(q => q !== p && s[q])) await store.savePhotoSet({ ...s, [p]: undefined }); else await store.deletePhotoSet(s.id);
      return "Photo deleted.";
    });
  };
  return (
    <article className="card flat stack" aria-label={`Set from ${nice(s.date)}`}>
      <div className="row">
        <DateBox label="Date of this set" value={s.date} max={today()} disabled={busy} onSave={date => run("Saving…", async () => {
          if (!date || date > today()) throw new Error("Pick a date that isn't in the future.");
          await store.savePhotoSet({ ...s, date }); return "Saved.";
        })} />
        <span className="small mute">{s.id === first.id ? "First set" : `${Math.round(daysBetween(first.date, s.date) / 7)} weeks in`}</span>
      </div>
      <div className="photo-trio">
        {POSES.map(p => (
          <div key={p}>
            <label className="photo-slot">
              {s[p] ? <Photo k={s[p]!} alt={`${cap(p)}, ${nice(s.date)}`} /> : <span>Add {p}</span>}
              <input type="file" accept="image/*" aria-label={`${s[p] ? "Replace" : "Add"} ${p} photo, ${nice(s.date)}`} disabled={busy} onChange={pick(f => put(p, f))} />
            </label>
            {s[p] && <button className="link small" disabled={busy} aria-label={`Delete ${p} photo, ${nice(s.date)}`} onClick={() => del(p)}>Delete</button>}
          </div>
        ))}
      </div>
      <label className="f">Note<textarea value={note} onChange={e => setNote(e.target.value)} onBlur={() => { if (note !== s.note) run("Saving…", async () => { await store.savePhotoSet({ ...s, note }); return "Saved."; }); }} /></label>
    </article>
  );
}
