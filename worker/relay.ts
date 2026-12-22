/* ---------- Relay → Train With Euro coach dashboard ----------
   GET  /api/relay/status       coach only · connected?, and the last client list we read
   POST /api/relay/connect      coach only · { url }: Relay's sign-in page, where Euro taps "Allow access"
   GET  /api/relay/callback     Relay sends Euro's browser back here after he allows it
   POST /api/relay/refresh      coach only · { today } reads the client list again
   POST /api/relay/athlete      coach only · { id, today } one client's last and next 7 days
   POST /api/relay/disconnect   coach only · forgets the sign-in and everything read from Relay

   This speaks MCP, the connection Relay publishes for other apps (relayathletic.com/docs/claude-and-chatgpt/setup),
   with a normal OAuth sign-in. Relay gives that sign-in everything the coach can do, so READ_TOOLS below is what
   keeps the dashboard read-only: nothing else can be called.

   The sign-in and the client list live in public.private_config, which only the server can read
   (app_config is readable by every client, so nothing from Relay goes there). */

import { buildSnapshot, parseCalendar, type RelaySnapshot, type RelayStatus } from "../src/lib/relay";

export const MCP_URL = "https://www.relayathletic.com/api/mcp";
const READ_TOOLS = ["search", "get_athlete_calendar"] as const;
const PENDING_MS = 10 * 60_000;
const BACK = "/coach/dashboard";

export interface RelayDeps {
  /** Supabase REST with the service key */
  svc<T>(path: string, init?: RequestInit): Promise<T>;
  caller(req: Request): Promise<{ id: string; role: string; name: string } | null>;
  /** Relay (swappable in tests) */
  fetch?: typeof fetch;
  now?: () => number;
}

type OAuthClient = { client_id: string; client_secret?: string; auth_method?: string; redirect_uri: string };
type Server = { issuer: string; authorization_endpoint: string; token_endpoint: string; registration_endpoint?: string; resource: string; scope?: string };
type Tokens = { access_token: string; refresh_token?: string; expires_at?: number };
interface Saved { server: Server; client: OAuthClient; tokens?: Tokens; needsReconnect?: boolean }
interface Pending { state: string; verifier: string; at: number; server: Server; client: OAuthClient }

class Reconnect extends Error { constructor() { super("Relay signed the app out. Connect it again."); } }

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const now = (d: RelayDeps) => d.now?.() ?? Date.now();
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const addDays = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

/* ---------- saved on the server ---------- */

async function read<T>(d: RelayDeps, key: string): Promise<T | null> {
  return (await d.svc<{ value: T }[]>(`private_config?select=value&key=eq.${key}`))[0]?.value ?? null;
}
async function write(d: RelayDeps, key: string, value: unknown) {
  await d.svc("private_config?on_conflict=key", { method: "POST", headers: { prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key, value, updated_at: new Date(now(d)).toISOString() }) });
}
const forget = (d: RelayDeps, key: string) => d.svc(`private_config?key=eq.${key}`, { method: "DELETE" });

/* ---------- signing in ---------- */

const https = (u: unknown): string => {
  if (typeof u !== "string" || new URL(u).protocol !== "https:") throw new Error("Relay's sign-in details look wrong.");
  return u;
};
async function getJson<T>(d: RelayDeps, url: string): Promise<T | null> {
  const r = await (d.fetch || fetch)(url, { headers: { accept: "application/json" } });
  return r.ok ? ((await r.json().catch(() => null)) as T | null) : null;
}
/** /.well-known/<name> goes between the host and the path; some servers only answer at the root. */
const wellKnown = (base: string, name: string) => {
  const u = new URL(base), path = u.pathname.replace(/\/$/, "");
  return [...new Set([`${u.origin}/.well-known/${name}${path}`, `${u.origin}/.well-known/${name}`])];
};

async function discover(d: RelayDeps): Promise<Server> {
  let res: { resource?: string; authorization_servers?: string[]; scopes_supported?: string[] } | null = null;
  for (const u of wellKnown(MCP_URL, "oauth-protected-resource")) if ((res = await getJson(d, u))) break;
  const issuer = https(res?.authorization_servers?.[0] || new URL(MCP_URL).origin);
  for (const u of [...wellKnown(issuer, "oauth-authorization-server"), ...wellKnown(issuer, "openid-configuration")]) {
    const m = await getJson<{ issuer?: string; authorization_endpoint?: string; token_endpoint?: string; registration_endpoint?: string; scopes_supported?: string[] }>(d, u);
    if (!m?.authorization_endpoint || !m.token_endpoint) continue;
    const scopes = [...(res?.scopes_supported || [])];
    // stay signed in (offline_access); "email" is what Relay's login server gives an app by default
    for (const x of ["email", "offline_access"]) if (m.scopes_supported?.includes(x) && !scopes.includes(x)) scopes.push(x);
    return {
      issuer: m.issuer || issuer, authorization_endpoint: https(m.authorization_endpoint), token_endpoint: https(m.token_endpoint),
      registration_endpoint: m.registration_endpoint && https(m.registration_endpoint), resource: res?.resource || MCP_URL, scope: scopes.join(" ") || undefined,
    };
  }
  throw new Error("Couldn't find Relay's sign-in page. Try again in a few minutes.");
}

async function register(d: RelayDeps, s: Server, redirect_uri: string): Promise<OAuthClient> {
  if (!s.registration_endpoint) throw new Error("Relay doesn't let new apps sign in by themselves right now.");
  const r = await (d.fetch || fetch)(s.registration_endpoint, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ client_name: "Train With Euro", redirect_uris: [redirect_uri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }),
  });
  const c = (await r.json().catch(() => null)) as { client_id?: string; client_secret?: string; token_endpoint_auth_method?: string } | null;
  if (!r.ok || !c?.client_id) throw new Error(`Relay didn't accept the app (${r.status}).`);
  return { client_id: c.client_id, client_secret: c.client_secret, auth_method: c.token_endpoint_auth_method, redirect_uri };
}

async function connect(req: Request, d: RelayDeps): Promise<Response> {
  const redirect_uri = new URL("/api/relay/callback", req.url).toString();
  const server = await discover(d);
  const old = await read<Saved>(d, "relay");
  const client = old && !old.needsReconnect && old.client.redirect_uri === redirect_uri && old.server.issuer === server.issuer ? old.client : await register(d, server, redirect_uri);
  const verifier = random(), state = random();
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  await write(d, "relay_pending", { state, verifier, at: now(d), server, client } satisfies Pending);
  const u = new URL(server.authorization_endpoint);
  const q = { response_type: "code", client_id: client.client_id, redirect_uri, state, code_challenge: challenge, code_challenge_method: "S256", resource: server.resource, ...(server.scope ? { scope: server.scope } : {}) };
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  return json({ url: u.toString() });
}

async function token(d: RelayDeps, server: Server, client: OAuthClient, params: Record<string, string>): Promise<{ ok: boolean; status: number; tokens?: Tokens; error?: string }> {
  const body = new URLSearchParams({ ...params, client_id: client.client_id, resource: server.resource });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };
  if (client.client_secret && client.auth_method === "client_secret_post") body.set("client_secret", client.client_secret);
  else if (client.client_secret && client.auth_method !== "none") headers.authorization = "Basic " + btoa(`${encodeURIComponent(client.client_id)}:${encodeURIComponent(client.client_secret)}`);
  const r = await (d.fetch || fetch)(server.token_endpoint, { method: "POST", headers, body: body.toString() });
  const t = (await r.json().catch(() => null)) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string } | null;
  if (!r.ok || !t?.access_token) return { ok: false, status: r.status, error: t?.error };
  return { ok: true, status: r.status, tokens: { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_in ? now(d) + t.expires_in * 1000 : undefined } };
}

/** The browser lands here from Relay, without the app's sign-in header: the one-time `state` proves it's our request. */
async function callback(req: Request, d: RelayDeps): Promise<Response> {
  const url = new URL(req.url);
  const go = (result: string) => new Response(null, { status: 302, headers: { location: `${url.origin}${BACK}?relay=${result}`, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  const p = await read<Pending>(d, "relay_pending");
  const state = url.searchParams.get("state");
  if (!p || !state || state !== p.state) return go("expired");
  await forget(d, "relay_pending"); // works once
  if (now(d) - p.at > PENDING_MS) return go("expired");
  const code = url.searchParams.get("code");
  if (!code) return go(url.searchParams.get("error") === "access_denied" ? "denied" : "failed");
  const t = await token(d, p.server, p.client, { grant_type: "authorization_code", code, redirect_uri: p.client.redirect_uri, code_verifier: p.verifier });
  if (!t.tokens) { console.warn("relay sign-in failed", t.status, t.error); return go("failed"); }
  await forget(d, "relay_snapshot"); // could be a different Relay account
  await write(d, "relay", { server: p.server, client: p.client, tokens: t.tokens } satisfies Saved);
  return go("connected");
}

/** A working access token, renewed when it's about to run out (or when `rejected` was just refused). */
async function accessToken(d: RelayDeps, rejected?: string): Promise<string> {
  const s = await read<Saved>(d, "relay");
  if (!s?.tokens || s.needsReconnect) throw new Reconnect();
  const t = s.tokens;
  const fresh = !t.expires_at || t.expires_at - now(d) > 60_000;
  if (fresh && t.access_token !== rejected) return t.access_token;
  if (t.refresh_token) {
    const r = await token(d, s.server, s.client, { grant_type: "refresh_token", refresh_token: t.refresh_token });
    if (r.tokens) {
      await write(d, "relay", { ...s, tokens: { ...r.tokens, refresh_token: r.tokens.refresh_token || t.refresh_token } } satisfies Saved);
      return r.tokens.access_token;
    }
    if (r.status >= 500 || r.status === 429) throw new Error("Relay isn't answering right now. Try again in a few minutes.");
    // another open tab may have renewed it a moment ago (each renewal works once)
    const again = await read<Saved>(d, "relay");
    if (again?.tokens && again.tokens.access_token !== t.access_token) return again.tokens.access_token;
  }
  await write(d, "relay", { ...s, tokens: undefined, needsReconnect: true } satisfies Saved);
  throw new Reconnect();
}

/* ---------- asking Relay ---------- */

type Rpc = { id?: number | string; result?: { content?: { type: string; text?: string }[]; isError?: boolean; protocolVersion?: string }; error?: { message?: string } };

/** An MCP answer is plain JSON or a one-shot event stream. */
export function parseRpc(contentType: string, body: string, id: number): Rpc | null {
  if (!contentType.includes("text/event-stream")) return JSON.parse(body) as Rpc;
  for (const ev of body.split(/\r?\n\r?\n/)) {
    const data = ev.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).replace(/^ /, "")).join("\n");
    if (!data) continue;
    try { const m = JSON.parse(data) as Rpc; if (m.id === id) return m; } catch { /* keep-alive */ }
  }
  return null;
}

type Ask = (tool: (typeof READ_TOOLS)[number], args: object) => Promise<string>;

/** Open a connection to Relay and return a function that reads from it. */
async function open(d: RelayDeps): Promise<Ask> {
  let bearer = await accessToken(d), session: string | null = null, version = "2025-06-18", n = 0;
  const send = async (method: string, params?: object, notify = false): Promise<Rpc | null> => {
    const id = ++n;
    const post = () => (d.fetch || fetch)(MCP_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json", accept: "application/json, text/event-stream", ...(method === "initialize" ? {} : { "mcp-protocol-version": version }), ...(session ? { "mcp-session-id": session } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", ...(notify ? {} : { id }), method, ...(params ? { params } : {}) }),
    });
    let r = await post();
    if (r.status === 401) { bearer = await accessToken(d, bearer); r = await post(); }
    if (r.status === 401) throw new Reconnect();
    if (!r.ok) throw new Error(r.status === 429 ? "Relay asked the app to slow down. Try again in a minute." : `Relay isn't answering right now (${r.status}).`);
    session = r.headers.get("mcp-session-id") || session;
    if (notify) return null;
    const m = parseRpc(r.headers.get("content-type") || "", await r.text(), id);
    if (!m || m.error) throw new Error(m?.error?.message || "Relay sent an empty answer.");
    return m;
  };
  const hello = await send("initialize", { protocolVersion: version, capabilities: {}, clientInfo: { name: "train-with-euro", version: "1.0.0" } });
  version = hello?.result?.protocolVersion || version;
  await send("notifications/initialized", undefined, true);
  return async (tool, args) => {
    if (!READ_TOOLS.includes(tool)) throw new Error("The dashboard only reads from Relay.");
    const m = await send("tools/call", { name: tool, arguments: args });
    const text = (m?.result?.content || []).filter(c => c.type === "text").map(c => c.text || "").join("\n");
    if (m?.result?.isError) throw new Error(`Relay said: ${text.slice(0, 200)}`);
    return text;
  };
}

/** The coach's local date (his phone knows it); the server's date if it's missing or far off. */
function dayFrom(d: RelayDeps, v: unknown): string {
  const server = new Date(now(d)).toISOString().slice(0, 10);
  return typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && [addDays(server, -1), server, addDays(server, 1)].includes(v) ? v : server;
}

async function refresh(d: RelayDeps, today: string): Promise<RelaySnapshot> {
  const ask = await open(d);
  const list = (from: string) => ask("search", { kind: "athletes", limit: 200, activity: { everyone: true, from, to: today } });
  const day = await list(today), week = await list(addDays(today, -6)), month = await list(addDays(today, -27));
  const snap = buildSnapshot(today, new Date(now(d)).toISOString(), { today: day, week, month });
  await write(d, "relay_snapshot", snap);
  return snap;
}

/** Route /api/relay/* requests. Returns null for anything else. */
export async function relay(req: Request, d: RelayDeps): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  if (!path.startsWith("/api/relay/")) return null;
  const at = `${req.method} ${path.slice("/api/relay/".length)}`;
  try {
    if (at === "GET callback") return await callback(req, d);
    const me = await d.caller(req);
    if (!me) return json({ error: "Please sign in again." }, 401);
    if (me.role !== "coach") return json({ error: "Only the coach can do that." }, 403);
    if (at === "GET status") {
      const [s, snapshot] = [await read<Saved>(d, "relay"), await read<RelaySnapshot>(d, "relay_snapshot")];
      return json({ connected: !!s?.tokens, needsReconnect: !!s?.needsReconnect, snapshot: snapshot || undefined } satisfies RelayStatus);
    }
    if (at === "POST connect") return await connect(req, d);
    if (at === "POST disconnect") {
      for (const k of ["relay", "relay_pending", "relay_snapshot"]) await forget(d, k);
      return json({ ok: true });
    }
    const b = (await req.json().catch(() => ({}))) as { today?: unknown; id?: unknown };
    const today = dayFrom(d, b?.today);
    if (at === "POST refresh") return json({ snapshot: await refresh(d, today) });
    if (at === "POST athlete") {
      if (typeof b.id !== "string" || !/^ath_\w+$/.test(b.id)) return json({ error: "Which client?" }, 400);
      const ask = await open(d);
      return json({ workouts: parseCalendar(await ask("get_athlete_calendar", { athleteId: b.id, startDate: addDays(today, -7), endDate: addDays(today, 7) })) });
    }
    return json({ error: "Not found" }, 404);
  } catch (e) {
    if (e instanceof Reconnect) return json({ error: e.message, reconnect: true }, 409);
    console.warn("relay", e);
    if (at === "GET callback") return new Response(null, { status: 302, headers: { location: `${new URL(req.url).origin}${BACK}?relay=failed` } });
    return json({ error: String((e as Error)?.message || e) }, 502);
  }
}
