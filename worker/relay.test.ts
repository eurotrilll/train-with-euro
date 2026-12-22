import { describe, expect, it } from "vitest";
import { parseRpc, relay, type RelayDeps } from "./relay";

const T0 = Date.parse("2026-12-22T15:00:00Z");
const ROSTER = `1 members match
- Sam [ath_00000002]: athlete · Plan [prog_2a] · 1 scheduled, 0 done, 0 skipped, 0 missed · last done Sat 2026-12-19 · next Tue 2026-12-22 Full Body [wkt_4a]`;

/** A pretend Relay (sign-in + MCP) and an in-memory private_config. */
function world() {
  const cfg = new Map<string, any>();
  const w = { cfg, now: T0, role: "coach", good: "", refreshOk: true, calls: [] as { url: string; body: any }[], minted: 0 };
  const svc = async (path: string, init: RequestInit = {}) => {
    const u = new URL("https://db/" + path), key = u.searchParams.get("key")?.slice(3) || "";
    if (u.pathname !== "/private_config") throw new Error("wrote outside private_config: " + path);
    if (init.method === "POST") { const r = JSON.parse(String(init.body)); cfg.set(r.key, structuredClone(r.value)); return null; }
    if (init.method === "DELETE") { cfg.delete(key); return null; }
    return cfg.has(key) ? [{ value: structuredClone(cfg.get(key)) }] : [];
  };
  const mint = () => { w.good = `access-${++w.minted}`; return Response.json({ access_token: w.good, refresh_token: `refresh-${w.minted}`, expires_in: 3600 }); };
  const f = (async (input: string, init: RequestInit = {}) => {
    const u = new URL(input), h = new Headers(init.headers);
    const body = !init.body ? null : h.get("content-type")?.includes("json") ? JSON.parse(String(init.body)) : Object.fromEntries(new URLSearchParams(String(init.body)));
    w.calls.push({ url: u.pathname, body });
    if (u.pathname === "/.well-known/oauth-protected-resource/api/mcp") return Response.json({ resource: "https://www.relayathletic.com/api/mcp", authorization_servers: ["https://login.relay.test"] });
    if (u.href === "https://login.relay.test/.well-known/oauth-authorization-server") return Response.json({ issuer: "https://login.relay.test", authorization_endpoint: "https://login.relay.test/authorize", token_endpoint: "https://login.relay.test/token", registration_endpoint: "https://login.relay.test/register" });
    if (u.pathname === "/register") return Response.json({ client_id: "twe", token_endpoint_auth_method: "none" }, { status: 201 });
    if (u.pathname === "/token") {
      if (body.grant_type === "refresh_token" && !w.refreshOk) return Response.json({ error: "invalid_grant" }, { status: 400 });
      return mint();
    }
    if (u.pathname === "/api/mcp") {
      if (h.get("authorization") !== `Bearer ${w.good}`) return new Response(null, { status: 401 });
      if (body.method === "initialize") return Response.json({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-06-18" } }, { headers: { "mcp-session-id": "s1" } });
      if (h.get("mcp-session-id") !== "s1") return new Response(null, { status: 400 });
      if (body.id == null) return new Response(null, { status: 202 });
      return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: ROSTER }] } })}\n\n`, { headers: { "content-type": "text/event-stream" } });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const deps: RelayDeps = { svc: svc as any, caller: async () => (w.role ? { id: "x", role: w.role, name: "x" } : null), fetch: f, now: () => w.now };
  const call = async (at: string, body?: object) => (await relay(new Request("https://trainwitheuro.app/api/relay/" + at, body ? { method: "POST", body: JSON.stringify(body) } : {}), deps))!;
  const signIn = async () => {
    const { url } = (await (await call("connect", {})).json()) as { url: string };
    const auth = new URL(url);
    return { auth, back: await call(`callback?code=c1&state=${auth.searchParams.get("state")}`) };
  };
  return { w, call, signIn };
}

describe("Relay", () => {
  it("signs in with PKCE, once per link, then reads the clients", async () => {
    const { w, call, signIn } = world();
    const { auth, back } = await signIn();
    expect(auth.searchParams.get("redirect_uri")).toBe("https://trainwitheuro.app/api/relay/callback");
    expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
    expect(back.headers.get("location")).toBe("https://trainwitheuro.app/coach/dashboard?relay=connected");
    const verifier = w.calls.find(c => c.url === "/token")!.body.code_verifier;
    const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
    expect(auth.searchParams.get("code_challenge")).toBe(hash);
    const again = await call(`callback?code=c1&state=${auth.searchParams.get("state")}`);
    expect(again.headers.get("location")).toContain("relay=expired");

    const r = (await (await call("refresh", { today: "2026-12-22" })).json()) as any;
    expect(r.snapshot.athletes[0]).toMatchObject({ name: "Sam", today: { scheduled: 1 } });
    const windows = w.calls.filter(c => c.body?.method === "tools/call").map(c => c.body.params.arguments.activity.from);
    expect(windows).toEqual(["2026-12-22", "2026-12-16", "2026-11-25"]);
    const status = await (await call("status")).text();
    expect(JSON.parse(status)).toMatchObject({ connected: true, snapshot: { today: "2026-12-22" } });
    expect(status).not.toMatch(/access-|refresh-/); // the sign-in never reaches a browser
  });

  it("refuses a made-up or old sign-in link", async () => {
    const { w, call } = world();
    await call("connect", {});
    expect((await call("callback?code=c&state=guess")).headers.get("location")).toContain("relay=expired");
    expect(w.cfg.has("relay_pending")).toBe(true); // a guess doesn't cancel the real one
    w.now += 11 * 60_000;
    expect((await call(`callback?code=c&state=${w.cfg.get("relay_pending").state}`)).headers.get("location")).toContain("relay=expired");
    expect(w.cfg.has("relay")).toBe(false);
  });

  it("renews the sign-in by itself, and asks to reconnect when it can't", async () => {
    const { w, call, signIn } = world();
    await signIn();
    w.now += 2 * 3600_000;
    expect((await call("refresh", {})).status).toBe(200);
    expect(w.cfg.get("relay").tokens.refresh_token).toBe("refresh-2");
    w.good = "revoked"; // refused although it hasn't run out: renew once and carry on
    expect((await call("refresh", {})).status).toBe(200);
    w.good = "revoked"; w.refreshOk = false;
    const r = await call("refresh", {});
    expect(r.status).toBe(409);
    expect(await (await call("status")).json()).toMatchObject({ connected: false, needsReconnect: true });
  });

  it("is for the coach only, and disconnecting forgets everything", async () => {
    const { w, call, signIn } = world();
    await signIn(); await call("refresh", {});
    for (const role of ["client", ""]) {
      w.role = role;
      for (const [at, b] of [["status"], ["connect", {}], ["refresh", {}], ["athlete", { id: "ath_1" }], ["disconnect", {}]] as [string, object?][]) expect((await call(at, b)).status).toBe(role ? 403 : 401);
    }
    w.role = "coach";
    expect((await call("athlete", { id: "ath_1; delete" })).status).toBe(400);
    await call("disconnect", {});
    expect(w.cfg.size).toBe(0);
  });

  it("finds its answer in an event stream", () => {
    expect(parseRpc("text/event-stream", ': hi\n\ndata: {"id":1}\n\nevent: message\ndata: {"id":2,\ndata: "result":{}}\n\n', 2)).toEqual({ id: 2, result: {} });
  });
});
