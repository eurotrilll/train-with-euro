/* Weekly check-in timing and the numbers the coach sees. Pure functions. */
import type { CheckIn, CheckInAnswers, ClientSettings } from "./types";
import { addDays, ymd } from "./util";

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

/** Things worth the coach's attention. */
export function checkinFlags(a: CheckInAnswers, prev?: CheckInAnswers): string[] {
  const f: string[] = [];
  if (a.sleep != null && a.sleep <= 2) f.push("Poor sleep");
  if (a.energy != null && a.energy <= 2) f.push("Low energy");
  if (a.stress != null && a.stress >= 4) f.push("High stress");
  if (a.recovery != null && a.recovery <= 2) f.push("Not recovering");
  if (a.nutrition != null && a.nutrition <= 2) f.push("Eating off track");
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
