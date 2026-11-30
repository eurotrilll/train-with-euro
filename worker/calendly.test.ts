import { describe, expect, it } from "vitest";
import { bookingRow, calendly, kindOf, verifySignature, type CalendlyDeps } from "./calendly";

const KEY = "s3cret";
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
async function sign(body: string, t: number, key = KEY) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `t=${t},v1=${hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${t}.${body}`)))}`;
}

const EVENT = { uri: "https://api.calendly.com/scheduled_events/E1", name: "In Person 1:1", start_time: "2026-12-02T23:00:00Z", end_time: "2026-12-03T00:00:00Z", location: { type: "physical", location: "Range Gym, Asbury Park" } };
const INVITEE = { uri: "https://api.calendly.com/scheduled_events/E1/invitees/I1", email: "Jony@Example.com", name: "Jony Ceesay", timezone: "America/New_York", cancel_url: "https://calendly.com/cancellations/I1", reschedule_url: "https://calendly.com/reschedulings/I1" };

/** A tiny in-memory Supabase: just what the Calendly code touches. */
function fakeDb() {
  const t = {
    profiles: [{ id: "c0", role: "coach", email: "coach@x.com" }, { id: "jony", role: "client", email: "jony@example.com" }, { id: "rae", role: "client", email: "rae@example.com" }],
    client_settings: [{ client_id: "rae", data: { bookingEmails: ["rae.work@example.com"] } }],
    bookings: [] as any[], private_config: [] as any[], app_config: [] as any[],
  };
  const pushes: { to: string[]; title: string; body?: string }[] = [];
  const svc = async (path: string, init: RequestInit = {}) => {
    const u = new URL("https://db/rest/v1/" + path); const table = u.pathname.split("/").pop() as keyof typeof t; const q = u.searchParams;
    const rows = t[table] as any[];
    const match = (r: any) => [...q.entries()].every(([k, v]) => {
      if (["select", "on_conflict"].includes(k)) return true;
      if (v.startsWith("eq.")) return String(r[k]) === decodeURIComponent(v.slice(3));
      if (v.startsWith("ilike.")) return String(r[k]).toLowerCase() === decodeURIComponent(v.slice(6)).toLowerCase();
      return true;
    });
    const m = init.method || "GET";
    if (m === "GET") return rows.filter(match);
    if (m === "POST") {
      const row = JSON.parse(String(init.body));
      const key = q.get("on_conflict");
      const i = key ? rows.findIndex(r => r[key] === row[key]) : -1;
      if (i >= 0) rows[i] = { ...rows[i], ...row }; else rows.push({ id: "b" + (rows.length + 1), ...row });
      return null;
    }
    if (m === "PATCH") { for (const r of rows.filter(match)) Object.assign(r, JSON.parse(String(init.body))); return null; }
    if (m === "DELETE") { (t as any)[table] = rows.filter(r => !match(r)); return null; }
  };
  const deps = (role = "coach", calendlyFetch?: typeof fetch): CalendlyDeps => ({
    svc: svc as any, caller: async () => ({ id: role === "coach" ? "c0" : "jony", role, name: "x" }),
    pushTo: async (to, msg) => { pushes.push({ to, ...msg }); return to.length; }, fetch: calendlyFetch, now: () => Date.parse("2026-11-30T12:00:00Z"),
  });
  return { t, pushes, deps };
}

const hook = async (body: object, t = Math.floor(Date.parse("2026-11-30T12:00:00Z") / 1000), key = KEY) => {
  const raw = JSON.stringify(body);
  return new Request("https://trainwitheuro.app/api/calendly/webhook", { method: "POST", body: raw, headers: { "calendly-webhook-signature": await sign(raw, t, key) } });
};

describe("Calendly", () => {
  it("tells in person from virtual", () => {
    expect(kindOf("In Person 1:1", { type: "physical" })).toBe("in_person");
    expect(kindOf("Virtual 1:1", { type: "physical" })).toBe("virtual");
    expect(kindOf("Coaching session", { type: "zoom", join_url: "https://zoom.us/j/1" })).toBe("virtual");
    expect(kindOf("Coaching session", { type: "physical", location: "Gym" })).toBe("in_person");
    expect(bookingRow(INVITEE, EVENT)).toMatchObject({ email: "jony@example.com", kind: "in_person", location: "Range Gym, Asbury Park" });
  });

  it("checks the signature and refuses old or forged messages", async () => {
    const now = 1_800_000_000;
    expect(await verifySignature(await sign("body", now), "body", KEY, now)).toBe(true);
    expect(await verifySignature(await sign("body", now), "tampered", KEY, now)).toBe(false);
    expect(await verifySignature(await sign("body", now, "wrong"), "body", KEY, now)).toBe(false);
    expect(await verifySignature(await sign("body", now - 3600), "body", KEY, now)).toBe(false); // replayed an hour later
    expect(await verifySignature(null, "body", KEY, now)).toBe(false);
  });

  it("saves a booking, matches the client by email, and tells both of them", async () => {
    const { t, pushes, deps } = fakeDb();
    t.private_config.push({ key: "calendly", value: { signing_key: KEY } });
    const r = await calendly(await hook({ event: "invitee.created", payload: { ...INVITEE, scheduled_event: EVENT } }), deps());
    expect(r!.status).toBe(200);
    expect(t.bookings).toHaveLength(1);
    expect(t.bookings[0]).toMatchObject({ client_id: "jony", status: "booked", kind: "in_person" });
    expect(pushes.map(p => [p.to.join(), p.title])).toEqual([["c0", "Jony Ceesay booked a session"], ["jony", "Session booked"]]);
    expect(pushes[1].body).toMatch(/Wed, Dec 2, 6:00 PM with Euro · in person/);
  });

  it("matches an email the coach linked before, and keeps attendance when Calendly re-sends", async () => {
    const { t, deps } = fakeDb();
    t.private_config.push({ key: "calendly", value: { signing_key: KEY } });
    const inv = { ...INVITEE, uri: INVITEE.uri + "x", email: "rae.work@example.com", name: "Rae" };
    await calendly(await hook({ event: "invitee.created", payload: { ...inv, scheduled_event: EVENT } }), deps());
    expect(t.bookings[0].client_id).toBe("rae");
    t.bookings[0].status = "attended";
    await calendly(await hook({ event: "invitee.created", payload: { ...inv, scheduled_event: EVENT } }), deps());
    expect(t.bookings).toHaveLength(1);
    expect(t.bookings[0].status).toBe("attended");
  });

  it("cancels quietly on a reschedule, out loud on a real cancel", async () => {
    const { t, pushes, deps } = fakeDb();
    t.private_config.push({ key: "calendly", value: { signing_key: KEY } });
    await calendly(await hook({ event: "invitee.created", payload: { ...INVITEE, scheduled_event: EVENT } }), deps());
    pushes.length = 0;
    await calendly(await hook({ event: "invitee.canceled", payload: { ...INVITEE, rescheduled: true, scheduled_event: EVENT } }), deps());
    expect(t.bookings[0].status).toBe("canceled");
    expect(pushes).toHaveLength(0);
    await calendly(await hook({ event: "invitee.canceled", payload: { ...INVITEE, rescheduled: false, scheduled_event: EVENT } }), deps());
    expect(pushes.map(p => p.title)).toEqual(["Jony Ceesay canceled a session", "Session canceled"]);
  });

  it("refuses unsigned messages and non-coaches", async () => {
    const { t, deps } = fakeDb();
    t.private_config.push({ key: "calendly", value: { signing_key: KEY } });
    const forged = await hook({ event: "invitee.created", payload: { ...INVITEE, scheduled_event: EVENT } }, undefined, "guess");
    expect((await calendly(forged, deps()))!.status).toBe(401);
    expect(t.bookings).toHaveLength(0);
    const r = await calendly(new Request("https://trainwitheuro.app/api/calendly/sync", { method: "POST" }), deps("client"));
    expect(r!.status).toBe(403);
  });

  it("connects: checks the token, points the webhook here, pulls in bookings", async () => {
    const { t, deps } = fakeDb();
    const calls: string[] = [];
    const cal = (async (input: string, init: RequestInit = {}) => {
      const u = new URL(input); calls.push(`${init.method || "GET"} ${u.pathname}`);
      if (new Headers(init.headers).get("authorization") !== "Bearer good") return Response.json({ title: "Unauthenticated" }, { status: 401 });
      if (u.pathname === "/users/me") return Response.json({ resource: { uri: "https://api.calendly.com/users/U", current_organization: "https://api.calendly.com/organizations/O", name: "Euro", scheduling_url: "https://calendly.com/euro" } });
      if (u.pathname === "/webhook_subscriptions" && (init.method || "GET") === "GET") return Response.json({ collection: [{ uri: "https://api.calendly.com/webhook_subscriptions/OLD", callback_url: "https://trainwitheuro.app/api/calendly/webhook" }] });
      if (u.pathname === "/webhook_subscriptions") { expect(JSON.parse(String(init.body))).toMatchObject({ url: "https://trainwitheuro.app/api/calendly/webhook", scope: "user", events: ["invitee.created", "invitee.canceled"] }); return Response.json({ resource: { uri: "https://api.calendly.com/webhook_subscriptions/NEW" } }, { status: 201 }); }
      if (u.pathname === "/webhook_subscriptions/OLD") return new Response(null, { status: 204 });
      if (u.pathname === "/scheduled_events") return Response.json({ collection: [EVENT], pagination: { next_page: null } });
      if (u.pathname === "/scheduled_events/E1/invitees") return Response.json({ collection: [INVITEE] });
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    const bad = await calendly(new Request("https://trainwitheuro.app/api/calendly/connect", { method: "POST", body: JSON.stringify({ token: "nope" }) }), deps("coach", cal));
    expect(bad!.status).toBe(400);
    const ok = await calendly(new Request("https://trainwitheuro.app/api/calendly/connect", { method: "POST", body: JSON.stringify({ token: "good" }) }), deps("coach", cal));
    expect(await ok!.json()).toMatchObject({ ok: true, name: "Euro", synced: 1 });
    expect(calls).toContain("DELETE /webhook_subscriptions/OLD");
    expect(t.private_config[0].value).toMatchObject({ token: "good", webhook_uri: "https://api.calendly.com/webhook_subscriptions/NEW" });
    expect(t.private_config[0].value.signing_key).toHaveLength(64);
    expect(t.app_config[0].value).toMatchObject({ connected: true, name: "Euro" });
    expect(t.bookings[0]).toMatchObject({ client_id: "jony", status: "booked" });
  });
});
