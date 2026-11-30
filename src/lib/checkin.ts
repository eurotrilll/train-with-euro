/* Weekly check-in timing and the numbers the coach sees. Pure functions. */
import type { CheckIn, CheckInAnswers, ClientSettings } from "./types";
import { addDays, fromYmd, ymd } from "./util";

/** How long after the check-in day it can still be filled in (catch-up card, no pop-up). */
export const GRACE_DAYS = 2;

export interface CheckinState {
  /** The check-in day this week's check-in belongs to */
  weekOf: string;
  /** "popup": today is the day and it isn't done; "catchup": a day or two late; "done"; "off"; "none": not due */
  state: "popup" | "catchup" | "done" | "off" | "none";
}

/** Most recent check-in day on or before `today`. */
export function lastCheckinDay(day: number, today = new Date()): Date {
  const t = new Date(today); t.setHours(0, 0, 0, 0);
  return addDays(t, -((t.getDay() - day + 7) % 7));
}

export function checkinState(s: ClientSettings, done: CheckIn[], today = new Date()): CheckinState {
  const day = s.checkinDay ?? 0;
  const d = lastCheckinDay(day, today);
  const weekOf = ymd(d);
  if (s.checkinsOff) return { weekOf, state: "off" };
  if (done.some(c => c.weekOf === weekOf)) return { weekOf, state: "done" };
  const t = new Date(today); t.setHours(0, 0, 0, 0);
  const late = Math.round((t.getTime() - d.getTime()) / 864e5);
  return { weekOf, state: late === 0 ? "popup" : late <= GRACE_DAYS ? "catchup" : "none" };
}

export const SCALES: { k: keyof CheckInAnswers; label: string; lo: string; hi: string; inverse?: boolean }[] = [
  { k: "sleep", label: "Sleep", lo: "awful", hi: "great" },
  { k: "energy", label: "Energy", lo: "drained", hi: "great" },
  { k: "stress", label: "Stress", lo: "calm", hi: "very stressed", inverse: true },
  { k: "recovery", label: "Recovery", lo: "beat up", hi: "fresh" },
  { k: "nutrition", label: "Eating on track", lo: "off", hi: "on point" },
];

/** Weeks of no change before body weight counts as flat. */
export const FLAT_WEEKS = 3;

/**
 * Body weight hasn't moved for 3 weeks (4 weigh-ins, within ½ kg / 1 lb), counting back from `weekOf`.
 * Only for clients with a lose or gain goal. Returns the flag text, or null.
 * The fix is one change, not five: protein, portions, or training effort.
 */
export function weightFlat(history: CheckIn[], weekOf: string, units: "kg" | "lb", goal?: ClientSettings["weightGoal"]): string | null {
  if (goal !== "lose" && goal !== "gain") return null; // only for clients working on their weight
  const pts = history.filter(c => c.weekOf <= weekOf && c.answers.weight != null)
    .sort((a, b) => b.weekOf.localeCompare(a.weekOf));
  const seen = new Set<string>();
  const uniq = pts.filter(c => (seen.has(c.weekOf) ? false : (seen.add(c.weekOf), true))).slice(0, FLAT_WEEKS + 1);
  if (uniq.length < FLAT_WEEKS + 1) return null;
  const span = Math.round((fromYmd(uniq[0].weekOf).getTime() - fromYmd(uniq[uniq.length - 1].weekOf).getTime()) / 864e5);
  if (span < FLAT_WEEKS * 7 - 1 || span > (FLAT_WEEKS + 2) * 7) return null; // need weekly weigh-ins, not old ones
  const ws = uniq.map(c => c.answers.weight!);
  if (Math.max(...ws) - Math.min(...ws) > (units === "kg" ? 0.5 : 1)) return null;
  return `Weight flat 3 weeks (goal: ${goal})`;
}

/** Grams of protein per kg of body weight for the default daily goal (about 0.8 g per lb). */
export const PROTEIN_PER_KG = 1.8;

/**
 * Every client's daily protein goal: the coach's number, or one worked out from their latest
 * check-in weight (about 0.8 g per lb, rounded to 5 g). Undefined until there's a weight.
 */
export function proteinGoal(s: Pick<ClientSettings, "proteinTarget" | "units">, checkins: CheckIn[]): { grams: number; auto: boolean } | undefined {
  if (s.proteinTarget) return { grams: s.proteinTarget, auto: false };
  const w = [...checkins].sort((a, b) => b.weekOf.localeCompare(a.weekOf)).find(c => c.answers.weight != null)?.answers.weight;
  if (!w) return undefined;
  const kg = s.units === "lb" ? w / 2.2046 : w;
  return { grams: Math.round((kg * PROTEIN_PER_KG) / 5) * 5, auto: true };
}

/** What to do about a flat weight, in one line. */
export const FLAT_FIX = "Change one thing, not five: more protein, smaller or bigger portions, or more training effort.";

/** Things worth the coach's attention. With `ctx`, also looks back over earlier check-ins (flat weight). */
export function checkinFlags(a: CheckInAnswers, prev?: CheckInAnswers, ctx?: { history: CheckIn[]; weekOf: string; units: "kg" | "lb"; goal?: ClientSettings["weightGoal"] }): string[] {
  const f: string[] = [];
  if (a.sleep != null && a.sleep <= 2) f.push("Poor sleep");
  if (a.energy != null && a.energy <= 2) f.push("Low energy");
  if (a.stress != null && a.stress >= 4) f.push("High stress");
  if (a.recovery != null && a.recovery <= 2) f.push("Not recovering");
  if (a.nutrition != null && a.nutrition <= 2) f.push("Eating off track");
  if (a.proteinDays != null && a.proteinDays <= 2) f.push(`Protein ${a.proteinDays}/7 days`);
  if (ctx) { const flat = weightFlat(ctx.history, ctx.weekOf, ctx.units, ctx.goal); if (flat) f.push(flat); }
  if (prev) for (const s of SCALES) {
    const now = a[s.k] as number | undefined, was = prev[s.k] as number | undefined;
    if (now == null || was == null) continue;
    const worse = s.inverse ? now - was : was - now;
    if (worse >= 2) f.push(`${s.label} down ${Math.abs(now - was)}`);
  }
  return [...new Set(f)];
}

/** "+1.2" style change, or null */
export const delta = (now?: number, was?: number, digits = 1): string | null =>
  now == null || was == null ? null : (now - was >= 0 ? "+" : "") + (Math.round((now - was) * 10 ** digits) / 10 ** digits);
