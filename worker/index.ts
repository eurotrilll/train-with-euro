/* ---------- Train With Euro · Cloudflare Worker ----------
   Serves the app (static files in dist/) and a small video API backed by R2:

   POST   /api/videos            coach only · body = the video file · returns { key }
   GET    /api/videos/<key>      anyone · streams the video (supports seeking / Safari range requests)
   DELETE /api/videos/<key>      coach only

   "Coach" is checked against Supabase: the browser sends the signed-in user's
   access token + the public anon key, and we ask Supabase who that is.

   Notifications (Web Push):
   GET    /api/push/key          the public VAPID key browsers subscribe with
   POST   /api/push/notify       { to: "coach" | <user id>, title, body, url } · the coach can notify
                                 anyone, a client only the coach
   cron   hourly                 the weekly check-in reminder, 10 am in each client's time zone

   Calendly (sessions): see worker/calendly.ts
   Relay (coach dashboard): see worker/relay.ts
   Payments (Stripe): see worker/pay.ts
   Progress photos (coach only): see worker/photos.ts */

import { sendPush, type VapidKeys } from "./webpush";
import { calendly } from "./calendly";
import { relay } from "./relay";
import { pay } from "./pay";
import { photos } from "./photos";

interface R2ObjectBody {
  body: ReadableStream;
  size: number;
  httpEtag: string;
  range?: { offset?: number; length?: number; suffix?: number };
  writeHttpMetadata(h: Headers): void;
}
interface R2Bucket {
  get(key: string, opts?: { range?: Headers; onlyIf?: Headers }): Promise<R2ObjectBody | null>;
  head(key: string): Promise<{ size: number } | null>;
  put(key: string, body: ReadableStream | ArrayBuffer | null, opts?: { httpMetadata?: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
}
interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  VIDEOS: R2Bucket;
  SUPABASE_URL: string;
  /** Notifications: set in Cloudflare → Worker → Settings → Variables and Secrets */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

const MAX_BYTES = 95 * 1024 * 1024; // Cloudflare caps a single upload at 100 MB on the free plan
const TYPES: Record<string, string> = {
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/x-m4v": "m4v",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

async function isCoach(req: Request, env: Env): Promise<boolean> {
  const authorization = req.headers.get("authorization");
  const apikey = req.headers.get("apikey");
  if (!authorization || !apikey) return false;
  const headers = { authorization, apikey };
  const u = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers });
  if (!u.ok) return false;
  const user = (await u.json()) as { id?: string };
  if (!user.id) return false;
  const p = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(user.id)}`, { headers });
  if (!p.ok) return false;
  const rows = (await p.json()) as { role?: string }[];
  return rows[0]?.role === "coach";
}

async function upload(req: Request, env: Env): Promise<Response> {
  if (!(await isCoach(req, env))) return json({ error: "Only the coach can upload videos." }, 403);
  const type = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const ext = TYPES[type];
  if (!ext) return json({ error: "Please upload an MP4 or MOV video." }, 415);
  const size = Number(req.headers.get("content-length") || 0);
  if (size > MAX_BYTES) return json({ error: "That video is over 95 MB. Trim it to the key reps (10–30 seconds is ideal)." }, 413);
  if (!req.body) return json({ error: "No video received." }, 400);
  const key = `exercises/${crypto.randomUUID()}.${ext}`;
  await env.VIDEOS.put(key, req.body, { httpMetadata: { contentType: type, cacheControl: "public, max-age=31536000, immutable" } });
  return json({ key });
}

async function stream(req: Request, env: Env, key: string): Promise<Response> {
  const obj = await env.VIDEOS.get(key, { range: req.headers, onlyIf: req.headers });
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("accept-ranges", "bytes");
  if (!("body" in obj) || !obj.body) return new Response(null, { status: 304, headers });
  const r = obj.range;
  if (req.headers.has("range") && r) {
    const start = r.suffix != null ? obj.size - r.suffix : r.offset ?? 0;
    const length = r.suffix != null ? r.suffix : r.length ?? obj.size - start;
    headers.set("content-range", `bytes ${start}-${start + length - 1}/${obj.size}`);
    headers.set("content-length", String(length));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set("content-length", String(obj.size));
  return new Response(obj.body, { headers });
}

/* ---------- notifications ---------- */

const pushReady = (env: Env) => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.SUPABASE_SERVICE_ROLE_KEY);
const vapid = (env: Env): VapidKeys => ({ publicKey: env.VAPID_PUBLIC_KEY!, privateKey: env.VAPID_PRIVATE_KEY!, subject: "https://trainwitheuro.app" });

/** Supabase with the service key: only used here on the server, never sent to a browser. */
async function svc<T>(env: Env, path: string, init: RequestInit = {}): Promise<T> {
  const k = env.SUPABASE_SERVICE_ROLE_KEY!;
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: k, authorization: `Bearer ${k}`, "content-type": "application/json", ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  const text = r.status === 204 ? "" : await r.text(); // inserts and updates answer with an empty body
  return (text ? JSON.parse(text) : null) as T;
}

/** Who is calling (from their own sign-in token), and their role. */
async function caller(req: Request, env: Env): Promise<{ id: string; role: string; name: string } | null> {
  const authorization = req.headers.get("authorization"), apikey = req.headers.get("apikey");
  if (!authorization || !apikey) return null;
  const u = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { authorization, apikey } });
  if (!u.ok) return null;
  const user = (await u.json()) as { id?: string };
  if (!user.id) return null;
  const rows = await svc<{ role: string; name: string }[]>(env, `profiles?select=role,name&id=eq.${encodeURIComponent(user.id)}`);
  return rows[0] ? { id: user.id, role: rows[0].role, name: rows[0].name } : null;
}

type Sub = { user_id: string; endpoint: string; p256dh: string; auth: string; tz?: string };

/** Send to every phone/computer a person turned notifications on for; forget ones that are gone. */
async function pushTo(env: Env, userIds: string[], message: { title: string; body?: string; url?: string; tag?: string }): Promise<number> {
  if (!userIds.length) return 0;
  const subs = await svc<Sub[]>(env, `push_subscriptions?select=user_id,endpoint,p256dh,auth&user_id=in.(${userIds.map(encodeURIComponent).join(",")})`);
  let sent = 0;
  await Promise.all(subs.map(async s => {
    try {
      const status = await sendPush(s, message, vapid(env));
      if (status === 404 || status === 410) await svc(env, `push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: "DELETE" });
      else if (status < 300) sent++;
    } catch (e) { console.warn("push failed", e); }
  }));
  return sent;
}

async function notify(req: Request, env: Env): Promise<Response> {
  if (!pushReady(env)) return json({ sent: 0, off: true });
  const me = await caller(req, env);
  if (!me) return json({ error: "Please sign in again." }, 401);
  const b = (await req.json().catch(() => ({}))) as { to?: string; title?: string; body?: string; url?: string; tag?: string };
  if (!b.to || !b.title) return json({ error: "Needs to and title." }, 400);
  let ids: string[];
  if (b.to === "coach") ids = (await svc<{ id: string }[]>(env, "profiles?select=id&role=eq.coach")).map(r => r.id);
  else if (me.role === "coach") ids = [b.to];
  else return json({ error: "Clients can only notify their coach." }, 403);
  const url = typeof b.url === "string" && b.url.startsWith("/") ? b.url : "/";
  const sent = await pushTo(env, ids.filter(id => id !== me.id), { title: b.title.slice(0, 80), body: b.body?.slice(0, 200), url, tag: b.tag });
  return json({ sent });
}

/** Local weekday (0 = Sunday), hour and date in a time zone. */
function localNow(tz: string, now = new Date()) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(now).map(p => [p.type, p.value]));
    return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday), hour: Number(parts.hour), date: `${parts.year}-${parts.month}-${parts.day}` };
  } catch { return null; }
}

/** Hourly: remind clients at 10 am on their check-in day, if they haven't checked in yet. */
export async function checkinReminders(env: Env, now = new Date()): Promise<number> {
  if (!pushReady(env)) return 0;
  const subs = await svc<Sub[]>(env, "push_subscriptions?select=user_id,tz");
  const due = new Map<string, string>(); // user → local date
  const settings = new Map((await svc<{ client_id: string; data: { checkinDay?: number; checkinsOff?: boolean } }[]>(env, "client_settings?select=client_id,data")).map(r => [r.client_id, r.data || {}]));
  const clients = new Set((await svc<{ id: string }[]>(env, "profiles?select=id&role=eq.client")).map(r => r.id));
  for (const s of subs) {
    if (!clients.has(s.user_id) || due.has(s.user_id)) continue;
    const st = settings.get(s.user_id) || {};
    if (st.checkinsOff) continue;
    const t = localNow(s.tz || "America/New_York", now);
    if (t && t.hour === 10 && t.day === (st.checkinDay ?? 0)) due.set(s.user_id, t.date);
  }
  let sent = 0;
  for (const [user, date] of due) {
    const done = await svc<unknown[]>(env, `checkins?select=id&client_id=eq.${user}&week_of=eq.${date}`);
    if (done.length) continue;
    sent += await pushTo(env, [user], { title: "Weekly check-in", body: "1 minute: how was your week? Euro reads every one.", url: "/", tag: "checkin" });
  }
  return sent;
}

export default {
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(checkinReminders(env).catch(e => console.warn("reminders failed", e)));
  },

  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/api/push/key") return json({ key: pushReady(env) ? env.VAPID_PUBLIC_KEY : null });
    if (url.pathname === "/api/push/notify" && req.method === "POST") return notify(req, env);
    if (url.pathname === "/api/videos" && req.method === "POST") return upload(req, env);
    if (url.pathname.startsWith("/api/calendly/")) {
      if (!env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: "Add the SUPABASE_SERVICE_ROLE_KEY secret in Cloudflare first (Settings → Notifications in the app shows how)." }, 503);
      const r = await calendly(req, {
        svc: (path, init) => svc(env, path, init), caller: r2 => caller(r2, env),
        pushTo: (ids, m) => (pushReady(env) ? pushTo(env, ids, m) : Promise.resolve(0)),
      });
      if (r) return r;
    }

    if (url.pathname.startsWith("/api/relay/")) {
      if (!env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: "Add the SUPABASE_SERVICE_ROLE_KEY secret in Cloudflare first (Settings → Notifications in the app shows how)." }, 503);
      const r = await relay(req, { svc: (path, init) => svc(env, path, init), caller: r2 => caller(r2, env) });
      if (r) return r;
    }

    if (url.pathname.startsWith("/api/pay/")) {
      if (!env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: "Payments aren't set up yet." }, 503);
      const r = await pay(req, {
        svc: (path, init) => svc(env, path, init), caller: r2 => caller(r2, env),
        pushTo: (ids, msg) => (pushReady(env) ? pushTo(env, ids, msg) : Promise.resolve(0)),
      });
      if (r) return r;
    }

    if (url.pathname.startsWith("/api/photos")) {
      const r = await photos(req, { isCoach: r2 => isCoach(r2, env), bucket: env.VIDEOS });
      if (r) return r;
    }

    const m = url.pathname.match(/^\/api\/videos\/(exercises\/[A-Za-z0-9-]+\.(?:mp4|mov|webm|m4v))$/);
    if (m) {
      const key = m[1];
      if (req.method === "GET" || req.method === "HEAD") return stream(req, env, key);
      if (req.method === "DELETE") {
        if (!(await isCoach(req, env))) return json({ error: "Only the coach can delete videos." }, 403);
        await env.VIDEOS.delete(key);
        return json({ ok: true });
      }
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
    return env.ASSETS.fetch(req);
  },
};
