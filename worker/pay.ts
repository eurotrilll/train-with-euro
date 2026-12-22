/* ---------- Session packs, paid through Stripe ----------
   GET  /api/pay/status       anyone · is paying switched on, and is Klarna available
   POST /api/pay/checkout     anyone · { pack, plan } → { url } of Stripe's own payment page
   POST /api/pay/webhook      Stripe calls this when money moves. Signed; anything unsigned is refused.
   POST /api/pay/connect      coach only · { key }: checks the Stripe key and points Stripe's webhook here
   POST /api/pay/check        coach only · looks again (e.g. after turning Klarna on in Stripe)
   POST /api/pay/disconnect   coach only · forgets the key. Second payments already scheduled stay in Stripe.

   Card numbers never touch this app: people type them on Stripe's page.

   2 payments: the first is a normal payment that also saves the card. Once it's paid, we give Stripe a schedule
   that charges the same card exactly once, a month later, and then ends. Stripe runs it, so if anything here
   breaks the worst case is a missing second charge, never an extra one.

   The key and signing secret live in public.private_config, which only the server can read. */

import { PACKS, money, nextMonth, packName, type Pack, type PayStatus, type Plan } from "../src/lib/packs";
import { verifySignature } from "./calendly";

const API = "https://api.stripe.com/v1/";
const VERSION = "2025-09-30.clover";
const EVENTS = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "invoice.paid", "invoice.payment_failed"];
const PRODUCT = "twe_second_payment";

export interface PayDeps {
  svc<T>(path: string, init?: RequestInit): Promise<T>;
  caller(req: Request): Promise<{ id: string; role: string; name: string } | null>;
  pushTo(userIds: string[], message: { title: string; body?: string; url?: string; tag?: string }): Promise<number>;
  fetch?: typeof fetch;
  now?: () => number;
}
interface Saved { key: string; webhook_id: string; webhook_secret: string; live: boolean; klarna: boolean }

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" });

class StripeError extends Error { constructor(readonly status: number, readonly code: string | undefined, message: string) { super(message); } }

/** { a: { b: [1] } } → a[b][0]=1, the way Stripe reads nested values. */
export function form(o: object, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(o)) {
    const name = prefix ? `${prefix}[${k}]` : k;
    if (v == null) continue;
    if (typeof v === "object") form(v, name, out); else out.append(name, String(v));
  }
  return out;
}

async function stripe<T>(d: PayDeps, key: string, method: string, path: string, body?: object, idempotency?: string): Promise<T> {
  const r = await (d.fetch || fetch)(API + path, {
    method, headers: { authorization: `Bearer ${key}`, "stripe-version": VERSION, ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}), ...(idempotency ? { "idempotency-key": idempotency } : {}) },
    ...(body ? { body: form(body).toString() } : {}),
  });
  const j = (await r.json().catch(() => null)) as (T & { error?: { code?: string; message?: string } }) | null;
  if (!r.ok || !j) throw new StripeError(r.status, j?.error?.code, j?.error?.message || `Stripe answered ${r.status}.`);
  return j;
}

const load = async (d: PayDeps) => (await d.svc<{ value: Saved }[]>("private_config?select=value&key=eq.stripe"))[0]?.value ?? null;
const save = (d: PayDeps, value: Saved) => d.svc("private_config?on_conflict=key", { method: "POST", headers: { prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key: "stripe", value, updated_at: new Date().toISOString() }) });
const status = (s: Saved | null): PayStatus => ({ ready: !!s, live: !!s?.live, klarna: !!s?.klarna });

/* ---------- paying ---------- */

export function checkoutBody(p: Pack, plan: Plan, origin: string, now: Date) {
  const two = plan === "two", amount = two ? p.cents / 2 : p.cents, second = nextMonth(now);
  const meta = { twe: "1", pack: p.id, plan, ...(two ? { second_at: String(Math.floor(second.getTime() / 1000)) } : {}) };
  return {
    mode: "payment",
    payment_method_types: [plan === "klarna" ? "klarna" : "card"], // "card" includes Apple Pay and Google Pay
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: amount, product_data: { name: packName(p) + (two ? " (payment 1 of 2)" : ""), description: `Good for ${p.weeks} weeks from your first session` } } }],
    customer_creation: "always",
    payment_intent_data: { description: packName(p), metadata: meta, ...(two ? { setup_future_usage: "off_session" } : {}) },
    metadata: meta,
    ...(two ? { custom_text: { submit: { message: `You pay ${money(amount)} today. The same card is charged ${money(amount)} once more on ${day(second)}, then it stops. Total ${money(p.cents)}.` } } } : {}),
    success_url: `${origin}/pay?done=${plan}`,
    cancel_url: `${origin}/pay`,
  };
}

async function checkout(req: Request, d: PayDeps): Promise<Response> {
  const b = (await req.json().catch(() => null)) as { pack?: unknown; plan?: unknown } | null;
  const p = PACKS.find(x => x.id === b?.pack), plan = (b?.plan ?? "full") as Plan;
  if (!p || !["full", "two", "klarna"].includes(plan) || (plan !== "full" && !p.split)) return json({ error: "Pick a pack first." }, 400);
  const s = await load(d);
  if (!s) return json({ error: "Card payments aren't switched on yet. Message Euro to pay." }, 503);
  try {
    const c = await stripe<{ url: string }>(d, s.key, "POST", "checkout/sessions", checkoutBody(p, plan, new URL(req.url).origin, new Date(d.now?.() ?? Date.now())));
    return json({ url: c.url });
  } catch (e) {
    console.warn("checkout", e); // Stripe's own wording is for Euro, not for a client
    return json({ error: plan === "klarna" ? "Klarna isn't available right now. Pick another way to pay." : "The payment page didn't open. Try again, or message Euro." }, 502);
  }
}

/* ---------- Stripe tells us ---------- */

interface Session { id: string; payment_status: string; payment_intent: string | null; amount_total: number; metadata?: Record<string, string>; customer_details?: { name?: string | null; email?: string | null } | null }
interface Intent { customer: string | null; payment_method: string | null; metadata?: Record<string, string> }
interface Invoice { amount_due: number; amount_paid: number; customer_name?: string | null; customer_email?: string | null; parent?: { subscription_details?: { metadata?: Record<string, string> | null } | null } | null }

/** Ask Stripe to charge the saved card once more on the agreed day. Safe to repeat: Stripe may send an event twice. */
async function scheduleSecond(d: PayDeps, s: Saved, c: Session, p: Pack) {
  if (!c.payment_intent) throw new Error("No payment on this checkout.");
  const pi = await stripe<Intent>(d, s.key, "GET", `payment_intents/${c.payment_intent}`);
  if (pi.metadata?.second_schedule) return;
  if (!pi.customer || !pi.payment_method) throw new Error("The card wasn't saved for the second payment.");
  await stripe(d, s.key, "POST", "products", { id: PRODUCT, name: "Session pack · payment 2 of 2" })
    .catch(e => { if (!(e instanceof StripeError && e.code === "resource_already_exists")) throw e; });
  const sched = await stripe<{ id: string }>(d, s.key, "POST", "subscription_schedules", {
    customer: pi.customer,
    start_date: Number(c.metadata!.second_at),
    end_behavior: "cancel",
    default_settings: { default_payment_method: pi.payment_method, collection_method: "charge_automatically" },
    phases: [{
      duration: { interval: "month", interval_count: 1 }, // one month at a monthly price = one charge
      proration_behavior: "none",
      items: [{ quantity: 1, price_data: { currency: "usd", product: PRODUCT, unit_amount: p.cents / 2, recurring: { interval: "month" } } }],
      metadata: { twe: "1", pack: p.id },
    }],
  }, `twe-second-${c.id}`);
  await stripe(d, s.key, "POST", `payment_intents/${c.payment_intent}`, { metadata: { second_schedule: sched.id } });
}

async function webhook(req: Request, d: PayDeps): Promise<Response> {
  const body = await req.text(), s = await load(d);
  if (!s) return json({ error: "Stripe isn't connected." }, 404);
  if (!(await verifySignature(req.headers.get("stripe-signature"), body, s.webhook_secret, Math.floor((d.now?.() ?? Date.now()) / 1000)))) return json({ error: "Bad signature" }, 401);
  const ev = JSON.parse(body) as { type: string; data: { object: unknown } };
  const tell = async (title: string, text: string) => {
    // a missed notification must not make Stripe send the event again
    try { await d.pushTo((await d.svc<{ id: string }[]>("profiles?select=id&role=eq.coach")).map(r => r.id), { title, body: text, url: "/coach/settings", tag: "payment" }); } catch (e) { console.warn("payment push", e); }
  };
  if (ev.type.startsWith("checkout.session.")) {
    const c = ev.data.object as Session, p = PACKS.find(x => x.id === c.metadata?.pack);
    if (c.metadata?.twe !== "1" || !p || c.payment_status !== "paid") return json({ ok: true, ignored: true });
    const two = c.metadata.plan === "two";
    if (two) await scheduleSecond(d, s, c, p); // an error here answers 500, and Stripe tries again for up to 3 days
    await tell(`${c.customer_details?.name || c.customer_details?.email || "Someone"} paid ${money(c.amount_total)}`,
      packName(p) + (two ? ` · 1 of 2, next ${money(p.cents / 2)} on ${day(new Date(Number(c.metadata.second_at) * 1000))}` : c.metadata.plan === "klarna" ? " · Klarna" : ""));
  } else if (ev.type.startsWith("invoice.")) {
    const i = ev.data.object as Invoice, meta = i.parent?.subscription_details?.metadata, p = PACKS.find(x => x.id === meta?.pack);
    if (meta?.twe !== "1" || !p) return json({ ok: true, ignored: true }); // something else in Euro's Stripe
    const who = i.customer_name || i.customer_email || "A client";
    if (ev.type === "invoice.paid") await tell(`${who} paid ${money(i.amount_paid)}`, `${packName(p)} · 2 of 2, paid in full`);
    else await tell(`${who}'s second payment didn't go through`, `${money(i.amount_due)} for ${packName(p)}. Open Stripe to follow up.`);
  }
  return json({ ok: true });
}

/* ---------- coach setup ---------- */

type Account = { charges_enabled?: boolean; capabilities?: Record<string, string> };
const klarnaOn = (a: Account) => a.capabilities?.klarna_payments === "active";

async function connect(req: Request, d: PayDeps): Promise<Response> {
  const key = String(((await req.json().catch(() => null)) as { key?: unknown } | null)?.key ?? "").trim();
  if (/^pk_/.test(key)) return json({ error: "That's the publishable key. Copy the secret key instead (it starts with sk_)." }, 400);
  if (!/^(sk|rk)_(live|test)_\w+$/.test(key)) return json({ error: "Paste your Stripe secret key (it starts with sk_live_)." }, 400);
  const a = await stripe<Account>(d, key, "GET", "account");
  const live = key.includes("_live_");
  if (live && !a.charges_enabled) return json({ error: "Stripe hasn't switched on payments for your account yet. Finish the setup steps in Stripe, then try again." }, 400);
  const url = new URL("/api/pay/webhook", req.url).toString();
  const old = await stripe<{ data: { id: string; url: string }[] }>(d, key, "GET", "webhook_endpoints?limit=100");
  // the new one first, so no payment falls in between
  const w = await stripe<{ id: string; secret: string }>(d, key, "POST", "webhook_endpoints", { url, enabled_events: EVENTS, api_version: VERSION, description: "Train With Euro app" });
  const s: Saved = { key, webhook_id: w.id, webhook_secret: w.secret, live, klarna: klarnaOn(a) };
  await save(d, s);
  for (const o of old.data) if (o.url === url) await stripe(d, key, "DELETE", `webhook_endpoints/${o.id}`).catch(e => console.warn("old webhook", e));
  return json(status(s));
}

/** Route /api/pay/* requests. Returns null for anything else. */
export async function pay(req: Request, d: PayDeps): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  if (!path.startsWith("/api/pay/")) return null;
  const at = `${req.method} ${path.slice("/api/pay/".length)}`;
  try {
    if (at === "GET status") return json(status(await load(d)));
    if (at === "POST checkout") return await checkout(req, d);
    if (at === "POST webhook") return await webhook(req, d);
    const me = await d.caller(req);
    if (!me) return json({ error: "Please sign in again." }, 401);
    if (me.role !== "coach") return json({ error: "Only the coach can do that." }, 403);
    if (at === "POST connect") return await connect(req, d);
    if (at === "POST check") {
      const s = await load(d);
      if (!s) return json({ error: "Connect Stripe first." }, 400);
      const next = { ...s, klarna: klarnaOn(await stripe<Account>(d, s.key, "GET", "account")) };
      await save(d, next);
      return json(status(next));
    }
    if (at === "POST disconnect") {
      const s = await load(d);
      if (s) await stripe(d, s.key, "DELETE", `webhook_endpoints/${s.webhook_id}`).catch(e => console.warn("webhook", e));
      await d.svc("private_config?key=eq.stripe", { method: "DELETE" });
      return json(status(null));
    }
    return json({ error: "Not found" }, 404);
  } catch (e) {
    console.warn("pay", e);
    if (e instanceof StripeError) return json({ error: e.status === 401 ? "Stripe didn't accept that key. Copy it again from Stripe." : `Stripe said: ${e.message}` }, 502);
    return json({ error: "Something went wrong with payments. Try again in a minute." }, 500);
  }
}
