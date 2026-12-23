/* Session packs and what they cost, in cents. `cents` is the card price, `cash` the price by cash or Zelle.
   New York (General Business Law 518): both prices are shown before paying, and the card price can't be higher
   than cash by more than the card costs Euro (Stripe: 2.9% + 30 cents). packs.test.ts checks it. The server charges from this list, never from what a browser
   sends. The same prices are written on public/pay.html and public/start.html; packs.test.ts keeps them equal. */
export interface Pack { id: string; kind: "In person" | "Virtual"; sessions: number; cents: number; cash: number; weeks: number; split?: boolean }

export const PACKS: Pack[] = [
  { id: "in1", kind: "In person", sessions: 1, cents: 7700, cash: 7500, weeks: 12 },
  { id: "in3", kind: "In person", sessions: 3, cents: 20600, cash: 20000, weeks: 12 },
  { id: "in10", kind: "In person", sessions: 10, cents: 61800, cash: 60000, weeks: 12, split: true }, // or 2 payments
  { id: "in20", kind: "In person", sessions: 20, cents: 92700, cash: 90000, weeks: 16 },
  { id: "v1", kind: "Virtual", sessions: 1, cents: 3850, cash: 3750, weeks: 12 },
  { id: "v3", kind: "Virtual", sessions: 3, cents: 10300, cash: 10000, weeks: 12 },
  { id: "v10", kind: "Virtual", sessions: 10, cents: 30900, cash: 30000, weeks: 12 },
  { id: "v20", kind: "Virtual", sessions: 20, cents: 46300, cash: 45000, weeks: 16 },
];
export type Plan = "full" | "two";
export const money = (cents: number) => "$" + (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));
export const packName = (p: Pack) => `${p.kind} 1:1 · ${p.sessions} session${p.sessions === 1 ? "" : "s"}`;

/** Same day next month; the last day when next month is shorter (Jan 31 → Feb 28). */
export function nextMonth(d: Date): Date {
  const n = new Date(d), day = d.getUTCDate();
  n.setUTCDate(1); n.setUTCMonth(n.getUTCMonth() + 1);
  n.setUTCDate(Math.min(day, new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 0)).getUTCDate()));
  return n;
}

/** What anyone may know about the payment setup (no secrets). */
export interface PayStatus { ready: boolean; live: boolean }
