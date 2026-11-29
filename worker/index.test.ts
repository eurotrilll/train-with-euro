import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { checkinReminders } from "./index";
import { b64u, generateVapidKeys } from "./webpush";

const COACH = "c0ac", JONY = "a1", RAE = "b2", ANYA = "c3";
let subs: { user_id: string; endpoint: string; p256dh: string; auth: string; tz: string }[];
let pushed: string[]; let deleted: string[]; let checkins: { client_id: string; week_of: string }[];

async function sub(user: string, tz: string, endpoint: string) {
  const kp = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  return { user_id: user, endpoint, p256dh: b64u(await crypto.subtle.exportKey("raw", kp.publicKey)), auth: b64u(crypto.getRandomValues(new Uint8Array(16))), tz };
}

let env: Record<string, unknown>;
beforeEach(async () => {
  const v = await generateVapidKeys();
  env = { SUPABASE_URL: "https://db.test", VAPID_PUBLIC_KEY: v.publicKey, VAPID_PRIVATE_KEY: v.privateKey, SUPABASE_SERVICE_ROLE_KEY: "svc", ASSETS: { fetch: async () => new Response("app") } };
  subs = [
    await sub(COACH, "America/New_York", "https://push.test/coach-phone"),
    await sub(JONY, "America/New_York", "https://push.test/jony"),
    await sub(RAE, "America/Los_Angeles", "https://push.test/rae-old-phone-gone"),
    await sub(ANYA, "America/New_York", "https://push.test/anya"),
  ];
  pushed = []; deleted = []; checkins = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const u = new URL(input);
    if (u.host === "push.test") { pushed.push(u.pathname.slice(1)); return new Response(null, { status: u.pathname.includes("gone") ? 410 : 201 }); }
    if (u.pathname === "/auth/v1/user") {
      const who = (new Headers(init.headers).get("authorization") || "").replace("Bearer ", "");
      return who ? Response.json({ id: who }) : new Response(null, { status: 401 });
    }
    const q = u.searchParams;
    if (u.pathname === "/rest/v1/profiles") {
      const all = [{ id: COACH, role: "coach", name: "Euro" }, { id: JONY, role: "client", name: "Jony" }, { id: RAE, role: "client", name: "Rae" }, { id: ANYA, role: "client", name: "Anya" }];
      const id = q.get("id")?.slice(3), role = q.get("role")?.slice(3);
      return Response.json(all.filter(p => (!id || p.id === id) && (!role || p.role === role)));
    }
    if (u.pathname === "/rest/v1/push_subscriptions") {
      if (init.method === "DELETE") { deleted.push(decodeURIComponent(q.get("endpoint")!.slice(3))); return new Response(null, { status: 204 }); }
      const ids = q.get("user_id")?.replace(/^in\.\(|\)$/g, "").split(",");
      return Response.json(subs.filter(s => !ids || ids.includes(s.user_id)));
    }
    if (u.pathname === "/rest/v1/client_settings") return Response.json([{ client_id: ANYA, data: { checkinsOff: true } }, { client_id: RAE, data: { checkinDay: 0 } }]);
    if (u.pathname === "/rest/v1/checkins") return Response.json(checkins.filter(c => c.client_id === q.get("client_id")!.slice(3) && c.week_of === q.get("week_of")!.slice(3)));
    return new Response("?", { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const call = (who: string, body: object) => worker.fetch(new Request("https://trainwitheuro.app/api/push/notify", {
  method: "POST", headers: { authorization: `Bearer ${who}`, apikey: "anon", "content-type": "application/json" }, body: JSON.stringify(body),
}), env as never);

describe("notifications server", () => {
  it("lets a client nudge the coach, but not another client", async () => {
    expect(await (await call(JONY, { to: "coach", title: "Jony checked in" })).json()).toEqual({ sent: 1 });
    expect(pushed).toEqual(["coach-phone"]);
    expect((await call(JONY, { to: RAE, title: "hi" })).status).toBe(403);
    expect((await call("", { to: "coach", title: "x" })).status).toBe(401);
  });

  it("lets the coach nudge a client, and forgets phones that are gone", async () => {
    expect(await (await call(COACH, { to: JONY, title: "Euro replied" })).json()).toEqual({ sent: 1 });
    await call(COACH, { to: RAE, title: "New program" });
    expect(deleted).toEqual(["https://push.test/rae-old-phone-gone"]);
  });

  it("stays quiet until the keys are set up", async () => {
    delete env.VAPID_PRIVATE_KEY;
    expect(await (await call(JONY, { to: "coach", title: "x" })).json()).toEqual({ sent: 0, off: true });
    expect(await (await worker.fetch(new Request("https://trainwitheuro.app/api/push/key"), env as never)).json()).toEqual({ key: null });
  });

  it("reminds at 10 am local on check-in day, skipping anyone done or switched off", async () => {
    const sunday10NY = new Date("2026-11-29T15:00:00Z"); // 10:00 in New York, 07:00 in LA
    expect(await checkinReminders(env as never, sunday10NY)).toBe(1);
    expect(pushed).toEqual(["jony"]); // Anya has check-ins off; Rae isn't at 10 am yet; the coach isn't a client
    pushed = []; checkins.push({ client_id: JONY, week_of: "2026-11-29" });
    expect(await checkinReminders(env as never, sunday10NY)).toBe(0); // already checked in
    pushed = [];
    expect(await checkinReminders(env as never, new Date("2026-11-29T18:00:00Z"))).toBe(0); // 10 am in LA: Rae's phone is gone (410)
    expect(pushed).toEqual(["rae-old-phone-gone"]);
    expect(await checkinReminders(env as never, new Date("2026-11-30T15:00:00Z"))).toBe(0); // Monday: nothing
  });
});
