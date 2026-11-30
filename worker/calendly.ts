/* ---------- Calendly → Train With Euro sessions ----------
   POST /api/calendly/webhook      Calendly calls this when someone books, reschedules or cancels.
                                   Signed with our signing key; anything unsigned is refused.
   POST /api/calendly/connect      coach only · { token }: checks the token, points Calendly's webhook here,
                                   and pulls in the next 90 days of bookings
   POST /api/calendly/sync         coach only · pulls bookings again (last 30 days → next 90)
   POST /api/calendly/disconnect   coach only · stops Calendly calling us and forgets the token

   The token and signing key live in public.private_config, which only the server can read. */

const API = "https://api.calendly.com";
const WEBHOOK_PATH = "/api/calendly/webhook";
const EVENTS = ["invitee.created", "invitee.canceled"];
const TOLERANCE_SEC = 5 * 60;

export interface CalendlyDeps {
  /** Supabase REST with the service key */
  svc<T>(path: string, init?: RequestInit): Promise<T>;
  caller(req: Request): Promise<{ id: string; role: string; name: string } | null>;
  pushTo(userIds: string[], message: { title: string; body?: string; url?: string; tag?: string }): Promise<number>;
  /** Calendly API (swappable in tests) */
  fetch?: typeof fetch;
  now?: () => number;
}

interface Location { type?: string; location?: string; join_url?: string }
export interface Invitee {
  uri: string; email: string; name?: string; status?: string; timezone?: string; cancel_url?: string; reschedule_url?: string; rescheduled?: boolean;
}
export interface ScheduledEvent { uri: string; name?: string; start_time: string; end_time: string; location?: Location; status?: string }

export interface BookingRow {
  invitee_uri: string; event_uri: string | null; email: string; name: string; event_name: string; start_at: string; end_at: string;
  kind: "in_person" | "virtual"; location: string | null; join_url: string | null; cancel_url: string | null; reschedule_url: string | null; timezone: string | null;
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");

/** In person or virtual: the event's name says it best ("Virtual 1:1"), then where it happens. */
export function kindOf(eventName = "", loc?: Location): "in_person" | "virtual" {
  if (/virtual|online|zoom|video|remote/i.test(eventName)) return "virtual";
  if (/in[\s-]?person|studio|gym/i.test(eventName)) return "in_person";
  const t = loc?.type || "";
  if (t === "physical" || t === "") return "in_person";
  if (t === "custom" || t === "ask_invitee") return loc?.join_url || /https?:\/\//.test(loc?.location || "") ? "virtual" : "in_person";
  return "virtual"; // zoom, google_conference, microsoft_teams_conference, phone calls…
}

export function bookingRow(inv: Invitee, ev: ScheduledEvent): BookingRow {
  const kind = kindOf(ev.name, ev.location);
  const loc = ev.location;
  const where = loc?.type === "physical" || loc?.type === "custom" || loc?.type === "ask_invitee" ? loc?.location || null
    : loc?.type ? ({ zoom: "Zoom", google_conference: "Google Meet", microsoft_teams_conference: "Teams", webex_conference: "Webex", gotomeeting: "GoToMeeting", outbound_call: "Phone", inbound_call: "Phone" } as Record<string, string>)[loc.type] || null : null;
  return {
    invitee_uri: inv.uri, event_uri: ev.uri || null, email: (inv.email || "").trim().toLowerCase(), name: inv.name || "",
    event_name: ev.name || "", start_at: ev.start_time, end_at: ev.end_time, kind, location: where,
    join_url: loc?.join_url || null, cancel_url: inv.cancel_url || null, reschedule_url: inv.reschedule_url || null, timezone: inv.timezone || null,
  };
}

/** Calendly-Webhook-Signature: t=<seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">. */
export async function verifySignature(header: string | null, body: string, key: string, nowSec = Math.floor(Date.now() / 1000)): Promise<boolean> {
  if (!header || !key) return false;
  const parts = Object.fromEntries(header.split(",").map(p => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t), v1 = parts.v1;
  if (!t || !v1 || Math.abs(nowSec - t) > TOLERANCE_SEC) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${t}.${body}`)));
  if (expected.length !== v1.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ v1.charCodeAt(i);
  return diff === 0;
}

/** "Tue, Dec 2, 6:00 PM" in a time zone */
export const when = (iso: string, tz = "America/New_York") => {
  try { return new Date(iso).toLocaleString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }
  catch { return new Date(iso).toUTCString(); }
};

type Secrets = { token: string; signing_key: string; webhook_uri?: string; user_uri: string; org_uri: string };

async function secrets(d: CalendlyDeps): Promise<Secrets | null> {
  const rows = await d.svc<{ value: Secrets }[]>("private_config?select=value&key=eq.calendly");
  return rows[0]?.value || null;
}

/** Who this email belongs to: their sign-in email, or one the coach linked from a past booking. */
async function matchClient(d: CalendlyDeps, email: string): Promise<string | null> {
  if (!email) return null;
  const byEmail = await d.svc<{ id: string }[]>(`profiles?select=id&role=eq.client&email=ilike.${encodeURIComponent(email)}`);
  if (byEmail[0]) return byEmail[0].id;
  const settings = await d.svc<{ client_id: string; data: { bookingEmails?: string[] } }[]>("client_settings?select=client_id,data");
  return settings.find(s => (s.data?.bookingEmails || []).map(e => e.toLowerCase()).includes(email))?.client_id || null;
}

/**
 * Save one booking. A new one is matched to a client; one we already have keeps its client link and
 * attendance (the coach may have set them) and only gets its time and details refreshed.
 */
export async function saveBooking(d: CalendlyDeps, row: BookingRow, status: "booked" | "canceled" = "booked"): Promise<{ clientId: string | null; isNew: boolean }> {
  const existing = await d.svc<{ id: string; client_id: string | null; status: string }[]>(`bookings?select=id,client_id,status&invitee_uri=eq.${encodeURIComponent(row.invitee_uri)}`);
  const now = new Date().toISOString();
  if (existing[0]) {
    const keep = existing[0].status === "attended" || existing[0].status === "no_show";
    await d.svc(`bookings?id=eq.${existing[0].id}`, { method: "PATCH", body: JSON.stringify({ ...row, ...(status === "canceled" || !keep ? { status } : {}), updated_at: now }) });
    return { clientId: existing[0].client_id, isNew: false };
  }
  const clientId = await matchClient(d, row.email);
  await d.svc("bookings", { method: "POST", body: JSON.stringify({ ...row, client_id: clientId, status }) });
  return { clientId, isNew: true };
}

async function coachIds(d: CalendlyDeps): Promise<string[]> {
  return (await d.svc<{ id: string }[]>("profiles?select=id&role=eq.coach")).map(r => r.id);
}

async function webhook(req: Request, d: CalendlyDeps): Promise<Response> {
  const body = await req.text();
  const s = await secrets(d);
  if (!s) return json({ error: "Calendly isn't connected." }, 404);
  const nowSec = Math.floor((d.now?.() ?? Date.now()) / 1000);
  if (!(await verifySignature(req.headers.get("calendly-webhook-signature"), body, s.signing_key, nowSec))) return json({ error: "Bad signature" }, 401);
  const msg = JSON.parse(body) as { event?: string; payload?: Invitee & { scheduled_event?: ScheduledEvent } };
  const p = msg.payload;
  if (!p?.uri || !p.scheduled_event) return json({ ok: true, ignored: true });
  const row = bookingRow(p, p.scheduled_event);
  const coaches = await coachIds(d);
  const kind = row.kind === "virtual" ? "virtual" : "in person";
  if (msg.event === "invitee.created") {
    const { clientId, isNew } = await saveBooking(d, row, "booked");
    if (isNew) {
      await d.pushTo(coaches, { title: `${row.name || row.email} booked a session`, body: `${when(row.start_at)} · ${kind}${clientId ? "" : " · not linked to a client yet"}`, url: "/coach/sessions", tag: "booking" });
      if (clientId) await d.pushTo([clientId], { title: "Session booked", body: `${when(row.start_at, row.timezone || undefined)} with Euro · ${kind}`, url: "/", tag: "booking" });
    }
  } else if (msg.event === "invitee.canceled") {
    const { clientId } = await saveBooking(d, row, "canceled");
    if (!p.rescheduled) { // a reschedule sends a new booking straight after: one message is enough
      await d.pushTo(coaches, { title: `${row.name || row.email} canceled a session`, body: `${when(row.start_at)} · ${kind}`, url: "/coach/sessions", tag: "booking" });
      if (clientId) await d.pushTo([clientId], { title: "Session canceled", body: when(row.start_at, row.timezone || undefined), url: "/", tag: "booking" });
    }
  }
  return json({ ok: true });
}

async function api<T>(d: CalendlyDeps, token: string, path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: T }> {
  const r = await (d.fetch || fetch)(path.startsWith("http") ? path : API + path, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers || {}) } });
  const data = (r.status === 204 ? null : await r.json().catch(() => null)) as T;
  return { ok: r.ok, status: r.status, data };
}

/** Pull bookings from 30 days ago to 90 days ahead (no notifications: these aren't news). */
export async function sync(d: CalendlyDeps, s: Secrets): Promise<number> {
  const now = d.now?.() ?? Date.now();
  const min = new Date(now - 30 * 864e5).toISOString(), max = new Date(now + 90 * 864e5).toISOString();
  let url: string | null = `/scheduled_events?user=${encodeURIComponent(s.user_uri)}&min_start_time=${min}&max_start_time=${max}&count=100&sort=start_time:asc`;
  let n = 0;
  for (let page = 0; url && page < 10; page++) {
    const r: { ok: boolean; status: number; data: { collection?: ScheduledEvent[]; pagination?: { next_page?: string | null } } } = await api(d, s.token, url);
    if (!r.ok) throw new Error(`Calendly said ${r.status} when listing events.`);
    for (const ev of r.data.collection || []) {
      const inv = await api<{ collection?: Invitee[] }>(d, s.token, `${ev.uri}/invitees?count=100`);
      for (const i of inv.data?.collection || []) {
        await saveBooking(d, bookingRow(i, ev), i.status === "canceled" || ev.status === "canceled" ? "canceled" : "booked");
        n++;
      }
    }
    url = r.data.pagination?.next_page || null;
  }
  return n;
}

async function setPublic(d: CalendlyDeps, patch: Record<string, unknown>) {
  const rows = await d.svc<{ value: Record<string, unknown> }[]>("app_config?select=value&key=eq.calendly");
  const value = { ...(rows[0]?.value || {}), ...patch };
  await d.svc("app_config?on_conflict=key", { method: "POST", headers: { prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key: "calendly", value, updated_at: new Date().toISOString() }) });
}

async function connect(req: Request, d: CalendlyDeps): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { token?: string };
  const token = (b.token || "").trim();
  if (!token) return json({ error: "Paste your Calendly personal access token." }, 400);
  const me = await api<{ resource?: { uri: string; current_organization: string; name: string; scheduling_url: string } }>(d, token, "/users/me");
  if (!me.ok || !me.data?.resource) return json({ error: "Calendly didn't accept that token. Make a new one under Integrations → API & Webhooks and paste it again." }, 400);
  const user = me.data.resource;
  const url = new URL(WEBHOOK_PATH, req.url).toString();
  // replace any webhook that already points here
  const old = await api<{ collection?: { uri: string; callback_url: string }[] }>(d, token, `/webhook_subscriptions?organization=${encodeURIComponent(user.current_organization)}&user=${encodeURIComponent(user.uri)}&scope=user`);
  for (const w of old.data?.collection || []) if (w.callback_url === url) await api(d, token, w.uri, { method: "DELETE" });
  const signing_key = [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, "0")).join("");
  const made = await api<{ resource?: { uri: string }; message?: string; title?: string }>(d, token, "/webhook_subscriptions", {
    method: "POST", body: JSON.stringify({ url, events: EVENTS, organization: user.current_organization, user: user.uri, scope: "user", signing_key }),
  });
  if (!made.ok) {
    const why = made.data?.message || made.data?.title || `status ${made.status}`;
    return json({ error: made.status === 403 ? `Calendly won't send bookings on this plan (${why}). Webhooks need Standard or higher.` : `Calendly refused the connection: ${why}` }, 400);
  }
  const s: Secrets = { token, signing_key, webhook_uri: made.data?.resource?.uri, user_uri: user.uri, org_uri: user.current_organization };
  await d.svc("private_config?on_conflict=key", { method: "POST", headers: { prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key: "calendly", value: s, updated_at: new Date().toISOString() }) });
  await setPublic(d, { connected: true, name: user.name, schedulingUrl: user.scheduling_url, connectedAt: new Date().toISOString() });
  const synced = await sync(d, s).catch(() => 0);
  return json({ ok: true, name: user.name, synced });
}

async function disconnect(d: CalendlyDeps): Promise<Response> {
  const s = await secrets(d);
  if (s?.webhook_uri) await api(d, s.token, s.webhook_uri, { method: "DELETE" }).catch(() => undefined);
  await d.svc("private_config?key=eq.calendly", { method: "DELETE" });
  await setPublic(d, { connected: false });
  return json({ ok: true });
}

/** Route /api/calendly/* requests. Returns null for anything else. */
export async function calendly(req: Request, d: CalendlyDeps): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  if (!path.startsWith("/api/calendly/") || req.method !== "POST") return null;
  try {
    if (path === WEBHOOK_PATH) return await webhook(req, d);
    const me = await d.caller(req);
    if (!me) return json({ error: "Please sign in again." }, 401);
    if (me.role !== "coach") return json({ error: "Only the coach can do that." }, 403);
    if (path === "/api/calendly/connect") return await connect(req, d);
    if (path === "/api/calendly/disconnect") return await disconnect(d);
    if (path === "/api/calendly/sync") {
      const s = await secrets(d);
      if (!s) return json({ error: "Connect Calendly first." }, 400);
      return json({ ok: true, synced: await sync(d, s) });
    }
    return json({ error: "Not found" }, 404);
  } catch (e) {
    console.warn("calendly", e);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
}
