import { expect, it } from "vitest";
import pay from "../../public/pay.html?raw";
import start from "../../public/start.html?raw";
import { PACKS, money, nextMonth } from "./packs";

it("the payment page and the landing page show the prices the server charges", () => {
  const shown = [...pay.matchAll(/data-pack="(\w+)"[^>]*>[\s\S]*?class="cost">([^<]+)</g)].map(m => [m[1], m[2]]);
  expect(shown).toEqual(PACKS.map(p => [p.id, money(p.cents)]));
  expect([...pay.matchAll(/class="cash">([^ ]+) cash or Zelle</g)].map(m => m[1])).toEqual(PACKS.map(p => money(p.cash)));
  expect([...start.matchAll(/class="bycard">([^ ]+) card</g)].map(m => m[1])).toEqual(PACKS.map(p => money(p.cents)));
  expect([...start.matchAll(/class="cost">([^<]+)</g)].map(m => m[1])).toEqual(PACKS.map(p => money(p.cash)));
});
it("the card price never adds more than Stripe's fee, or more than 3%", () => {
  for (const p of PACKS) {
    const fee = Math.round(p.cents * 0.029 + 30);
    expect(p.cents - p.cash, p.id).toBeLessThanOrEqual(Math.min(fee, p.cash * 0.03));
    expect(p.cents % (p.split ? 200 : 50), p.id).toBe(0);
  }
});
it("the second payment is a month later, also at the end of a month", () => {
  const f = (s: string) => nextMonth(new Date(s)).toISOString().slice(0, 10);
  expect([f("2026-12-22T12:00:00Z"), f("2027-01-31T12:00:00Z"), f("2026-10-31T12:00:00Z")]).toEqual(["2027-01-22", "2027-02-28", "2026-11-30"]);
});
