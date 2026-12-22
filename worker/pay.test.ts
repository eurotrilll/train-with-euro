import { describe, expect, it } from "vitest";
import { form, pay, type PayDeps } from "./pay";

const NOW = Date.parse("2026-12-22T15:00:00Z"), SECOND = Date.parse("2027-01-22T15:00:00Z") / 1000;
const hex = (b: ArrayBuffer) => Buffer.from(b).toString("hex");
async function sign(body: string, key = "whsec_1", t = NOW / 1000) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `t=${t},v1=${hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${t}.${body}`)))}`;
}

/** A pretend Stripe and an in-memory private_config. */
function world(on = true) {
  const cfg = new Map<string, any>();
  if (on) cfg.set("stripe", { key: "sk_live_1", webhook_id: "we_0", webhook_secret: "whsec_1", live: true, klarna: true });
  const w = { cfg, role: "coach", fail: "", charges: true, pi: { customer: "cus_1", payment_method: "pm_1", metadata: {} as Record<string, string> }, calls: [] as { at: string; body: Record<string, string>; idem: string | null }[], pushes: [] as string[] };
  const f = (async (input: string, init: RequestInit = {}) => {
    const at = `${init.method} ${input.replace("https://api.stripe.com/v1/", "")}`, h = new Headers(init.headers);
    const body = Object.fromEntries(new URLSearchParams(String(init.body || "")));
    w.calls.push({ at, body, idem: h.get("idempotency-key") });
    if (w.fail && at.includes(w.fail)) return Response.json({ error: { message: "secret detail" } }, { status: 400 });
    if (at === "GET account") return Response.json({ charges_enabled: w.charges, capabilities: { klarna_payments: "inactive" } });
    if (at === "GET webhook_endpoints?limit=100") return Response.json({ data: [{ id: "we_old", url: "https://trainwitheuro.app/api/pay/webhook" }, { id: "we_other", url: "https://other.app/hook" }] });
    if (at === "POST webhook_endpoints") return Response.json({ id: "we_new", secret: "whsec_new" });
    if (at === "POST checkout/sessions") return Response.json({ url: "https://checkout.stripe.com/c/1" });
    if (at === "GET payment_intents/pi_1") return Response.json(w.pi);
    if (at === "POST payment_intents/pi_1") { w.pi.metadata.second_schedule = body["metadata[second_schedule]"]; return Response.json({}); }
    if (at === "POST products") return Response.json({ error: { code: "resource_already_exists", message: "x" } }, { status: 400 });
    if (at === "POST subscription_schedules") return Response.json({ id: "sub_sched_1" });
    return Response.json({});
  }) as typeof fetch;
  const d: PayDeps = {
    svc: (async (path: string, init: RequestInit = {}) => {
      if (path.startsWith("profiles")) return [{ id: "c0" }];
      if (init.method === "POST") { const r = JSON.parse(String(init.body)); cfg.set(r.key, r.value); return null; }
      if (init.method === "DELETE") { cfg.delete("stripe"); return null; }
      return cfg.has("stripe") ? [{ value: cfg.get("stripe") }] : [];
    }) as any,
    caller: async () => (w.role ? { id: "x", role: w.role, name: "x" } : null),
    pushTo: async (_to, m) => { w.pushes.push(`${m.title} | ${m.body}`); return 1; }, fetch: f, now: () => NOW,
  };
  const call = async (at: string, body?: object) => (await pay(new Request("https://trainwitheuro.app/api/pay/" + at, body ? { method: "POST", body: JSON.stringify(body) } : {}), d))!;
  const hook = async (type: string, object: object, key?: string) => {
    const raw = JSON.stringify({ type, data: { object } });
    return (await pay(new Request("https://trainwitheuro.app/api/pay/webhook", { method: "POST", body: raw, headers: { "stripe-signature": await sign(raw, key) } }), d))!;
  };
  return { w, call, hook };
}
const paid = (plan: string, o = {}) => ({ id: "cs_1", payment_status: "paid", payment_intent: "pi_1", amount_total: plan === "two" ? 30000 : 60000, metadata: { twe: "1", pack: "in10", plan, ...(plan === "two" ? { second_at: String(SECOND) } : {}) }, customer_details: { name: "Sam Lee" }, ...o });

describe("paying for a pack", () => {
  it("charges the listed price, whatever the browser says", async () => {
    const { w, call } = world();
    const r = await call("checkout", { pack: "in3", plan: "full", cents: 1 });
    expect(await r.json()).toEqual({ url: "https://checkout.stripe.com/c/1" });
    expect(w.calls[0].body).toMatchObject({ mode: "payment", "payment_method_types[0]": "card", "line_items[0][price_data][unit_amount]": "20000" });
    expect(w.calls[0].body["payment_intent_data[setup_future_usage]"]).toBeUndefined(); // the card is only kept for 2 payments
  });
  it("2 payments: $300 now, and says when the other $300 comes", async () => {
    const { w, call } = world();
    await call("checkout", { pack: "in10", plan: "two" });
    const b = w.calls[0].body;
    expect(b).toMatchObject({ "line_items[0][price_data][unit_amount]": "30000", "payment_intent_data[setup_future_usage]": "off_session", "metadata[second_at]": String(SECOND) });
    expect(b["custom_text[submit][message]"]).toBe("You pay $300 today. The same card is charged $300 once more on January 22, 2027, then it stops. Total $600.");
  });
  it("Klarna pays the full $600; splitting is only for the $600 pack", async () => {
    const { w, call } = world();
    await call("checkout", { pack: "in10", plan: "klarna" });
    expect(w.calls[0].body).toMatchObject({ "payment_method_types[0]": "klarna", "line_items[0][price_data][unit_amount]": "60000" });
    for (const bad of [{ pack: "in20", plan: "two" }, { pack: "v10", plan: "klarna" }, { pack: "nope" }, { pack: "in10", plan: "free" }]) expect((await call("checkout", bad)).status).toBe(400);
    w.fail = "checkout";
    expect(await (await call("checkout", { pack: "in10", plan: "klarna" })).text()).toContain("Klarna isn't available right now");
    expect((await world(false).call("checkout", { pack: "in1" })).status).toBe(503);
  });
});

describe("Stripe's messages", () => {
  it("schedules exactly one more $300 on the saved card, once, even if Stripe repeats itself", async () => {
    const { w, hook } = world();
    for (let i = 0; i < 2; i++) expect((await hook("checkout.session.completed", paid("two"))).status).toBe(200);
    const s = w.calls.filter(c => c.at === "POST subscription_schedules");
    expect(s).toHaveLength(1);
    expect(s[0].idem).toBe("twe-second-cs_1");
    expect(s[0].body).toMatchObject({
      customer: "cus_1", start_date: String(SECOND), end_behavior: "cancel", "default_settings[default_payment_method]": "pm_1",
      "phases[0][duration][interval]": "month", "phases[0][duration][interval_count]": "1",
      "phases[0][items][0][price_data][unit_amount]": "30000", "phases[0][items][0][price_data][recurring][interval]": "month",
    });
    expect(Object.keys(s[0].body).some(k => k.startsWith("phases[1]"))).toBe(false);
    expect(w.pushes[0]).toBe("Sam Lee paid $300 | In person 1:1 · 10 sessions · 1 of 2, next $300 on January 22, 2027");
  });
  it("asks Stripe to try again when the schedule fails", async () => {
    const { w, hook } = world(); w.fail = "subscription_schedules";
    expect((await hook("checkout.session.completed", paid("two"))).status).toBeGreaterThanOrEqual(500);
    expect(w.pushes).toEqual([]);
  });
  it("schedules nothing for full or Klarna payments, unpaid ones, or a forged message", async () => {
    const { w, hook } = world();
    await hook("checkout.session.completed", paid("full")); await hook("checkout.session.completed", paid("klarna"));
    await hook("checkout.session.completed", paid("two", { payment_status: "unpaid" }));
    expect((await hook("checkout.session.completed", paid("two"), "whsec_guess")).status).toBe(401);
    expect(w.calls).toEqual([]);
    expect(w.pushes).toHaveLength(2);
  });
  it("tells Euro how the second payment went, and ignores his other Stripe business", async () => {
    const { w, hook } = world();
    const inv = { amount_due: 30000, amount_paid: 30000, customer_name: "Sam Lee", parent: { subscription_details: { metadata: { twe: "1", pack: "in10" } } } };
    await hook("invoice.paid", inv); await hook("invoice.payment_failed", inv); await hook("invoice.paid", { ...inv, parent: null });
    expect(w.pushes).toEqual(["Sam Lee paid $300 | In person 1:1 · 10 sessions · 2 of 2, paid in full", "Sam Lee's second payment didn't go through | $300 for In person 1:1 · 10 sessions. Open Stripe to follow up."]);
  });
});

describe("connecting Stripe", () => {
  it("is for the coach, checks the key, replaces only our webhook, and never shows the key", async () => {
    const { w, call } = world(false);
    for (const role of ["client", ""]) { w.role = role; for (const a of ["connect", "check", "disconnect"]) expect((await call(a, {})).status).toBe(role ? 403 : 401); }
    w.role = "coach";
    expect(await (await call("connect", { key: "pk_live_1" })).text()).toContain("publishable");
    w.charges = false;
    expect((await call("connect", { key: "sk_live_1" })).status).toBe(400);
    w.charges = true;
    expect(await (await call("connect", { key: "sk_live_1" })).json()).toEqual({ ready: true, live: true, klarna: false });
    expect(w.calls.filter(c => c.at.startsWith("DELETE")).map(c => c.at)).toEqual(["DELETE webhook_endpoints/we_old"]);
    expect(w.cfg.get("stripe").webhook_secret).toBe("whsec_new");
    expect(await (await call("status")).json()).toEqual({ ready: true, live: true, klarna: false });
  });
  it("writes nested values the way Stripe reads them", () => {
    expect(decodeURIComponent(form({ a: [{ b: 1 }], c: undefined, d: { e: "x y" } }).toString())).toBe("a[0][b]=1&d[e]=x+y");
  });
});
