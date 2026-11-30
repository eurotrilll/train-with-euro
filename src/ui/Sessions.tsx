import { useState } from "react";
import { Link } from "react-router-dom";
import type { Booking, CalendlyConfig, ClientSettings, Profile } from "../lib/types";
import { store } from "../lib/store";
import { bookingLinks, kindLabel, needsAttendance, nextBooking, sameDay, sessionStats, sessionWhen } from "../lib/sessions";
import { addDays, ymd } from "../lib/util";
import { Empty, Loading, useLoad } from "./common";

/* ---------- client: next session + book ---------- */

/** Client home: their next session (with the video link if virtual) and the booking buttons their tags allow. */
export function ClientSessionsCard({ me, settings }: { me: Profile; settings: ClientSettings }) {
  const { data } = useLoad(async () => {
    const [cal, bookings] = await Promise.all([
      store.getCalendly().catch(() => ({} as CalendlyConfig)),
      store.listBookings({ clientId: me.id, from: ymd(addDays(new Date(), -1)) }).catch(() => [] as Booking[]),
    ]);
    return { cal, bookings };
  }, [me.id]);
  if (!data) return null;
  const links = bookingLinks(data.cal, settings.tags || [], { name: me.name, email: me.email });
  const next = nextBooking(data.bookings);
  if (!next && !links.length) return null;
  return (
    <div className="card flat" style={{ marginTop: 12 }}>
      {next ? (
        <>
          <div className="eyebrow">{sameDay(next.startAt) ? "Today" : "Next session"} · {kindLabel(next.kind)}</div>
          <h3 style={{ marginTop: 4 }}>{sessionWhen(next.startAt)}</h3>
          <div className="small mute">{next.eventName || "Session with Euro"}{next.location ? ` · ${next.location}` : ""}</div>
          <div className="row" style={{ marginTop: 10 }}>
            {next.joinUrl && <a className="btn small" href={next.joinUrl} target="_blank" rel="noopener">Join video call</a>}
            {next.rescheduleUrl && <a className="link small" href={next.rescheduleUrl} target="_blank" rel="noopener">Reschedule</a>}
            {next.cancelUrl && <a className="link small" href={next.cancelUrl} target="_blank" rel="noopener">Cancel</a>}
          </div>
        </>
      ) : (
        <>
          <div className="eyebrow">Sessions with Euro</div>
          <h3 style={{ marginTop: 4 }}>Book your next session</h3>
        </>
      )}
      {links.length > 0 && (
        <div className="row" style={{ marginTop: 10 }}>
          {links.map(l => <a key={l.kind} className={`btn small${next ? " ghost" : ""}`} href={l.url} target="_blank" rel="noopener">{l.label}</a>)}
        </div>
      )}
    </div>
  );
}

/* ---------- coach: one session ---------- */

function SessionRow({ b, who, clients, onChange, showWho = true }: { b: Booking; who?: string; clients?: Profile[]; onChange: () => void; showWho?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [linkTo, setLinkTo] = useState("");
  const ended = new Date(b.endAt) <= new Date();
  const set = async (patch: Parameters<typeof store.updateBooking>[1]) => { setBusy(true); try { await store.updateBooking(b.id, patch); onChange(); } finally { setBusy(false); } };
  const link = async () => {
    if (!linkTo) return;
    setBusy(true);
    try {
      await store.updateBooking(b.id, { clientId: linkTo });
      // remember this email, so their next booking links by itself
      const s = await store.getSettings(linkTo);
      const emails = new Set([...(s.bookingEmails || []), b.email.toLowerCase()]);
      await store.saveSettings({ ...s, bookingEmails: [...emails] });
      await store.addLog({ clientId: linkTo, by: "coach", text: `Linked Calendly email ${b.email} to this client` });
      onChange();
    } finally { setBusy(false); }
  };
  const status = b.status === "attended" ? <span className="tag ok">Attended</span>
    : b.status === "no_show" ? <span className="tag warn">No-show</span>
    : b.status === "canceled" ? <span className="tag">Canceled</span> : null;
  return (
    <div className={`card flat${b.status === "canceled" ? " muted" : ""}`} style={b.status === "canceled" ? { opacity: 0.6 } : undefined}>
      <div className="row">
        <div className="grow">
          <div className="eyebrow">{sessionWhen(b.startAt)} · {kindLabel(b.kind)}</div>
          {showWho && <h3 style={{ marginTop: 4 }}>{b.clientId ? <Link to={`/client/${b.clientId}`} style={{ textDecoration: "none" }}>{who || b.name}</Link> : (b.name || b.email)}</h3>}
          <div className="small mute">{b.eventName}{b.location ? ` · ${b.location}` : ""}{!b.clientId ? ` · ${b.email}` : ""}</div>
        </div>
        {status}
      </div>
      {b.status !== "canceled" && ended && (
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn small" disabled={busy} aria-pressed={b.status === "attended"} onClick={() => set({ status: "attended" })}>Attended</button>
          <button className="btn ghost small" disabled={busy} aria-pressed={b.status === "no_show"} onClick={() => set({ status: "no_show" })}>No-show</button>
          {(b.status === "attended" || b.status === "no_show") && <button className="link small" disabled={busy} onClick={() => set({ status: "booked" })}>Undo</button>}
        </div>
      )}
      {b.status !== "canceled" && !ended && b.joinUrl && <a className="link small" href={b.joinUrl} target="_blank" rel="noopener">Video link</a>}
      {!b.clientId && clients && (
        <div className="row" style={{ marginTop: 8 }}>
          <select value={linkTo} onChange={e => setLinkTo(e.target.value)} aria-label={`Which client is ${b.name || b.email}?`} style={{ flex: 1, width: "auto" }}>
            <option value="">Which client is this?</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}{c.email ? ` (${c.email})` : ""}</option>)}
          </select>
          <button className="btn small" disabled={!linkTo || busy} onClick={link}>Link</button>
        </div>
      )}
    </div>
  );
}

/* ---------- coach: Sessions page ---------- */

export function CoachSessions({ clients }: { clients: Profile[] }) {
  const { data, reload } = useLoad(async () => {
    const [bookings, cal] = await Promise.all([
      store.listBookings({ from: ymd(addDays(new Date(), -30)), to: ymd(addDays(new Date(), 31)) }),
      store.getCalendly().catch(() => ({} as CalendlyConfig)),
    ]);
    return { bookings, cal };
  }, []);
  if (!data) return <Loading />;
  const name = (id?: string) => clients.find(c => c.id === id)?.name;
  const now = new Date();
  const unlinked = data.bookings.filter(b => !b.clientId && b.status !== "canceled");
  const linked = data.bookings.filter(b => b.clientId); // an unlinked booking shows once, at the top
  const today = linked.filter(b => sameDay(b.startAt) && b.status !== "canceled");
  const mark = needsAttendance(linked).filter(b => !sameDay(b.startAt));
  const upcoming = linked.filter(b => new Date(b.startAt) > now && !sameDay(b.startAt) && b.status === "booked" && new Date(b.startAt) < addDays(now, 14));
  const marked = linked.filter(b => (b.status === "attended" || b.status === "no_show") && !sameDay(b.startAt) && new Date(b.startAt) > addDays(now, -7))
    .sort((a, b) => b.startAt.localeCompare(a.startAt));
  const row = (b: Booking) => <SessionRow key={b.id} b={b} who={name(b.clientId)} clients={clients} onChange={reload} />;
  if (!data.bookings.length) {
    return <Empty>{data.cal.connected
      ? "No sessions in the last 30 days or the next 30. New Calendly bookings show up here the moment they're made."
      : <>Connect Calendly in <Link to="/coach/settings">Settings → Sessions</Link> and every booking shows up here: today's sessions, attendance to mark, and who's coming up.</>}</Empty>;
  }
  return (
    <div className="stack">
      {unlinked.length > 0 && (<>
        <h2>Not linked to a client</h2>
        <p className="small mute" style={{ margin: 0 }}>Booked with an email the app doesn't know. Link it once and their future bookings link by themselves.</p>
        {unlinked.map(row)}
      </>)}
      <h2>Today</h2>
      {today.length ? today.map(row) : <p className="small mute" style={{ margin: 0 }}>No sessions today.</p>}
      {mark.length > 0 && (<>
        <h2>Mark attendance</h2>
        {mark.map(row)}
      </>)}
      <h2>Next 2 weeks</h2>
      {upcoming.length ? upcoming.map(row) : <p className="small mute" style={{ margin: 0 }}>Nothing booked yet.</p>}
      {marked.length > 0 && (<>
        <h2>Last 7 days</h2>
        {marked.map(row)}
      </>)}
    </div>
  );
}

/* ---------- coach: a client's sessions ---------- */

export function ClientSessionsPanel({ settings, bookings, onChange }: { settings: ClientSettings; bookings: Booking[]; onChange: () => void }) {
  const tagged = (settings.tags || []).some(t => /in.?person|virtual/i.test(t));
  if (!bookings.length && !tagged) return null;
  const next = nextBooking(bookings);
  const stats = sessionStats(bookings);
  const past = bookings.filter(b => new Date(b.endAt) <= new Date() && b.status !== "canceled").sort((a, b) => b.startAt.localeCompare(a.startAt)).slice(0, 6);
  return (
    <div className="card flat" style={{ marginBottom: 16 }}>
      <div className="row">
        <h3 className="grow">Sessions</h3>
        {stats.due > 0 && <span className={`tag${stats.attended === stats.due ? " ok" : ""}`}>{stats.attended}/{stats.due} attended · 4 weeks</span>}
      </div>
      {next ? <p className="small" style={{ margin: "6px 0 0" }}><b>Next:</b> {sessionWhen(next.startAt)} · {kindLabel(next.kind)}{next.location ? ` · ${next.location}` : ""}</p>
        : <p className="small mute" style={{ margin: "6px 0 0" }}>Nothing booked.</p>}
      {past.length > 0 && <div className="stack" style={{ marginTop: 10 }}>{past.map(b => <SessionRow key={b.id} b={b} onChange={onChange} showWho={false} />)}</div>}
      {!bookings.length && <p className="small mute" style={{ margin: "6px 0 0" }}>Their Calendly bookings show up here once Calendly is connected (Settings → Sessions).</p>}
    </div>
  );
}

/* ---------- coach settings: Calendly ---------- */

export function CalendlySetup() {
  const { data: cal, reload } = useLoad(() => store.getCalendly().catch(() => ({} as CalendlyConfig)), []);
  const [token, setToken] = useState("");
  const [links, setLinks] = useState<{ inPersonUrl?: string; virtualUrl?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!cal) return null;
  const l = links ?? { inPersonUrl: cal.inPersonUrl || "", virtualUrl: cal.virtualUrl || "" };
  const run = async (fn: () => Promise<string>) => {
    setBusy(true); setErr(null); setMsg(null);
    try { setMsg(await fn()); reload(); } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };
  const okUrl = (u?: string) => !u || /^https:\/\/(www\.)?calendly\.com\//.test(u.trim());
  return (
    <section className="card flat stack">
      <div className="row">
        <h3 className="grow">Sessions (Calendly)</h3>
        {cal.connected ? <span className="tag ok">Connected{cal.name ? ` · ${cal.name}` : ""}</span> : <span className="tag">Not connected</span>}
      </div>
      <p className="small mute" style={{ margin: 0 }}>Bookings, reschedules and cancellations come into the app the moment they happen: on the client's home screen, your Sessions page and their client page. Mark each one attended or no-show; attended sessions count toward adherence.</p>

      <b className="small">Booking links</b>
      <p className="small mute" style={{ margin: 0 }}>Clients tagged <b>In person 1:1</b> get a "Book in person" button, <b>Virtual 1:1</b> a "Book a virtual session" button. Paste the link of each Calendly event type (Calendly → Scheduling → the event → Copy link). Their name and email fill in by themselves.</p>
      <label className="f small">In person link<input type="url" placeholder="https://calendly.com/you/in-person-1-1" value={l.inPersonUrl} onChange={e => setLinks({ ...l, inPersonUrl: e.target.value })} /></label>
      <label className="f small">Virtual link<input type="url" placeholder="https://calendly.com/you/virtual-1-1" value={l.virtualUrl} onChange={e => setLinks({ ...l, virtualUrl: e.target.value })} /></label>
      {(!okUrl(l.inPersonUrl) || !okUrl(l.virtualUrl)) && <p className="small" style={{ color: "var(--warn)", margin: 0 }}>Links should start with https://calendly.com/</p>}
      <button className="btn ghost small" style={{ alignSelf: "flex-start" }} disabled={busy || !links || !okUrl(l.inPersonUrl) || !okUrl(l.virtualUrl)}
        onClick={() => run(async () => { await store.saveCalendly({ inPersonUrl: l.inPersonUrl?.trim() || undefined, virtualUrl: l.virtualUrl?.trim() || undefined }); setLinks(null); return "Links saved"; })}>Save links</button>

      <b className="small" style={{ marginTop: 6 }}>{cal.connected ? "Connection" : "Connect"}</b>
      {!cal.connected ? (<>
        <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>In Calendly: <b>Integrations &amp; apps → API and webhooks</b> → <b>Personal access tokens → Generate new token</b>. Name it "Train With Euro".</li>
          <li>Copy the token and paste it here. It goes straight to the app's server and is never shown in the app again.</li>
        </ol>
        <input type="password" autoComplete="off" placeholder="Paste your Calendly token" value={token} onChange={e => setToken(e.target.value)} aria-label="Calendly personal access token" />
        <button className="btn small" style={{ alignSelf: "flex-start" }} disabled={busy || !token.trim()}
          onClick={() => run(async () => { const r = await store.calendlyAction("connect", token.trim()); setToken(""); return `Connected as ${r.name}. ${r.synced ?? 0} booking${r.synced === 1 ? "" : "s"} pulled in.`; })}>{busy ? "Connecting…" : "Connect Calendly"}</button>
        <p className="small mute" style={{ margin: 0 }}>Needs Calendly Standard or higher (that's what lets Calendly send bookings to the app). Needs the SUPABASE_SERVICE_ROLE_KEY secret in Cloudflare, the same one notifications use.</p>
      </>) : (
        <div className="row">
          <button className="btn ghost small" disabled={busy} onClick={() => run(async () => { const r = await store.calendlyAction("sync"); return `${r.synced ?? 0} booking${r.synced === 1 ? "" : "s"} checked.`; })}>Sync now</button>
          <button className="link small" disabled={busy} onClick={() => { if (confirm("Disconnect Calendly? New bookings stop coming into the app. Sessions already in the app stay.")) run(async () => { await store.calendlyAction("disconnect"); return "Disconnected."; }); }}>Disconnect</button>
        </div>
      )}
      {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
      {err && <p className="small" role="alert" style={{ color: "var(--warn)", margin: 0 }}>{err}</p>}
    </section>
  );
}
