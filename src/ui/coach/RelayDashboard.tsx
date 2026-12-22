import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { store } from "../../lib/store";
import { flagFor, leftToday, pctDone, sortByNeed, type RelayAthlete, type RelaySnapshot, type RelayStatus, type RelayWorkout } from "../../lib/relay";
import { ymd } from "../../lib/util";
import { Empty, Err, Loading, useLoad } from "../common";
import { TagList } from "./CoachHome";

const STALE_MS = 10 * 60_000;
const RESULT: Record<string, string> = {
  denied: "You didn't allow access, so Relay isn't connected.",
  expired: "That sign-in link ran out. Tap Connect Relay again.",
  failed: "Relay's sign-in didn't go through. Try again.",
};
const day = (d: string, today: string) => {
  const n = Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  return n === 0 ? "Today" : n === -1 ? "Yesterday" : n === 1 ? "Tomorrow" : new Date(d + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};

/** Euro's clients in Relay, read live. Nothing here changes anything in Relay. */
export default function RelayDashboard() {
  const [params, setParams] = useSearchParams();
  const result = params.get("relay");
  const { data: st, error, reload } = useLoad(() => store.relayStatus(), []);
  if (error) return <Err msg={error} />;
  if (!st) return <Loading />;
  return (
    <div className="stack">
      {result && RESULT[result] && <div className="card warn row" role="alert"><span className="grow small">{RESULT[result]}</span><button className="link" onClick={() => setParams({}, { replace: true })}>OK</button></div>}
      {st.connected ? <Board st={st} onChange={reload} /> : <Connect again={!!st.needsReconnect} />}
    </div>
  );
}

function Connect({ again }: { again: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <section className="card stack">
      <h3>{again ? "Relay signed the app out" : "See your Relay clients here"}</h3>
      <p className="small mute">Who's training today, who's slipping, and who has nothing scheduled, read straight from Relay. The dashboard only reads: it never changes a program or a client.</p>
      <ol className="small" style={{ paddingLeft: 18 }}>
        <li>Tap <b>Connect Relay</b> and sign in with your Relay coach login.</li>
        <li>Check that the access goes to <b>{location.host}</b>, then tap <b>Allow access</b>. You'll come right back here.</li>
      </ol>
      <button className="btn" disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        try { location.href = await store.relayConnect(); } catch (e: any) { setErr(e?.message || String(e)); setBusy(false); }
      }}>{busy ? "Opening Relay…" : again ? "Connect again" : "Connect Relay"}</button>
      {err && <p className="small" role="alert" style={{ color: "var(--warn)" }}>{err}</p>}
    </section>
  );
}

type Show = "all" | "today" | "need" | "empty";

function Board({ st, onChange }: { st: RelayStatus; onChange: () => void }) {
  const [snap, setSnap] = useState<RelaySnapshot | undefined>(st.snapshot);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [show, setShow] = useState<Show>("all");
  const [q, setQ] = useState("");
  const refresh = async () => {
    setBusy(true); setErr(null);
    try { setSnap(await store.relayRefresh(ymd(new Date()))); }
    catch (e: any) { setErr(e?.message || String(e)); if (/signed the app out/.test(e?.message || "")) onChange(); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (!snap || snap.today !== ymd(new Date()) || Date.now() - Date.parse(snap.at) > STALE_MS) refresh();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const problem = err && <div className="card warn small" role="alert"><b>Couldn't update from Relay.</b> {err}{snap ? " Showing the last update." : ""}</div>;
  const foot = (
    <div className="row small mute">
      <span className="grow" aria-live="polite">{busy ? "Reading Relay…" : snap ? `Updated ${new Date(snap.at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}` : ""}</span>
      <button className="btn ghost small" disabled={busy} onClick={refresh}>Refresh</button>
      <a className="btn ghost small" href="https://www.relayathletic.com" target="_blank" rel="noreferrer">Open Relay</a>
    </div>
  );
  if (!snap) return <>{problem}{foot}{busy && <Loading />}</>;

  const clients = sortByNeed(snap.athletes.filter(a => !a.isCoach));
  const me = snap.athletes.filter(a => a.isCoach);
  const groups: Record<Show, RelayAthlete[]> = {
    all: clients,
    today: clients.filter(a => a.today.scheduled > 0),
    need: clients.filter(a => flagFor(a).level !== "ok"),
    empty: clients.filter(a => !a.next),
  };
  const doneToday = groups.today.filter(a => !leftToday(a) && a.today.done > 0).length;
  const needle = q.trim().toLowerCase();
  const shown = groups[show].filter(a => !needle || [a.name, ...a.tags, ...a.programs].some(t => t.toLowerCase().includes(needle)));
  const tile = (k: Show, big: string, label: string) => (
    <button className="tile" aria-pressed={show === k} onClick={() => setShow(show === k ? "all" : k)}><b>{big}</b><span>{label}</span></button>
  );
  return (
    <>
      {problem}
      {foot}
      <div className="tiles">
        {tile("all", String(clients.length), "Clients")}
        {tile("today", `${doneToday}/${groups.today.length}`, "Done today")}
        {tile("need", String(groups.need.length), "Need a look")}
        {tile("empty", String(groups.empty.length), "Nothing scheduled")}
      </div>
      {clients.length > 6 && <input type="search" placeholder="Search name, tag or program" value={q} onChange={e => setQ(e.target.value)} aria-label="Search Relay clients" />}
      {shown.map(a => <Client key={a.id} a={a} today={snap.today} />)}
      {!shown.length && <Empty>{clients.length ? "No clients here." : "No clients in Relay yet."}</Empty>}
      {show === "all" && !needle && me.length > 0 && <><h3 style={{ marginTop: 24 }}>Your own training</h3>{me.map(a => <Client key={a.id} a={a} today={snap.today} />)}</>}
      <p className="center"><button className="link small" onClick={async () => {
        if (!confirm("Disconnect Relay? The app forgets the sign-in and everything it read. Nothing changes in Relay.")) return;
        try { await store.relayDisconnect(); onChange(); } catch (e: any) { setErr(e?.message || String(e)); }
      }}>Disconnect Relay</button></p>
    </>
  );
}

function Client({ a, today }: { a: RelayAthlete; today: string }) {
  const [open, setOpen] = useState(false);
  const f = flagFor(a), pct = pctDone(a.month);
  return (
    <article className={`card flat relay-client${f.level === "off" ? " warn" : ""}`}>
      <button className="relay-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="av dark" aria-hidden="true">{a.name.slice(0, 1).toUpperCase()}</span>
        <span className="grow"><b>{a.name}</b><small className="mute">{a.programs.join(", ") || "No program yet"}</small></span>
        <span className={`tag${f.level === "off" ? " warn" : f.level === "ok" ? " ok" : ""}`}>{f.why}</span>
      </button>
      <div className="relay-facts small">
        <span><small>Last 7 days</small>{a.week.done}/{a.week.scheduled} done</span>
        <span><small>4 weeks</small>{pct == null ? "–" : pct + "%"}</span>
        <span><small>Last done</small>{a.lastDone ? day(a.lastDone, today) : "Not yet"}</span>
        <span><small>Next</small>{a.next ? `${day(a.next.date, today)} · ${a.next.title}` : "Nothing scheduled"}</span>
      </div>
      {a.tags.length > 0 && <div style={{ marginTop: 8 }}><TagList tags={a.tags} /></div>}
      {open && <Detail id={a.id} today={today} />}
    </article>
  );
}

function Detail({ id, today }: { id: string; today: string }) {
  const { data, error } = useLoad(() => store.relayAthlete(id, today), [id, today]);
  if (error) return <p className="small" role="alert" style={{ color: "var(--warn)" }}>{error}</p>;
  if (!data) return <p className="small mute">Reading Relay…</p>;
  if (!data.length) return <p className="small mute">No workouts from a week ago to a week from now.</p>;
  return <ul className="relay-days small">{data.map(w => <Day key={w.id} w={w} today={today} />)}</ul>;
}

function Day({ w, today }: { w: RelayWorkout; today: string }) {
  const label = w.status === "done" ? "Done" : w.status === "skipped" ? "Skipped" : w.status === "started" ? "Started, not finished" : w.date < today ? "Missed" : "Coming up";
  return (
    <li>
      <div className="row"><b>{day(w.date, today)}</b><span className="grow">{w.title}</span><span className="mute" style={label === "Missed" ? { color: "var(--warn)" } : undefined}>{label}</span></div>
      {w.status !== "todo" && w.facts.length > 0 && <div className="mute">{w.facts.join(" · ")}</div>}
      {w.comments.map((c, i) => (
        <div key={i} className="relay-comment">
          <b>{c.who === "athlete" ? "Client" : c.who === "coach" ? "You" : c.who}</b>{c.on ? ` on ${c.on}` : ""}: {c.text}{c.media && <> <span className="pill">Photo or video · watch it in Relay</span></>}
        </div>
      ))}
    </li>
  );
}
