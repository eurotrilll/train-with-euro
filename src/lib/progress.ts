/* ---------- Train With Euro · progress, all in one place ----------
   Three lanes on one screen: Strength, Range, Body & habits. Each lane gets one headline number
   so a client sees at a glance what's moving. Pure functions. */

import type { CheckIn, MobilityCheck, Session, Workout } from "./types";
import { exposures } from "./engine";
import { compareChecks, first, latest } from "./mobility";

export interface LiftProgress {
  name: string;
  sessions: number;
  byWeek: (number | null)[];
  heaviest: number;
  first: number | null;
  best: number | null;
  /** best vs first estimated max, % */
  pct: number | null;
  prThisWeek: boolean;
}

/** Every lift the client has logged with a weight, most-trained first. */
export function liftProgress(sessions: Session[], workouts: Workout[]): LiftProgress[] {
  const weeks = Math.max(0, ...workouts.map(w => w.week));
  const names = [...new Set(sessions.flatMap(s => s.blocks.flatMap(b => b.items)
    .filter(rx => !rx.warmup && (s.logs[rx.id] || []).some(l => l?.weight != null)).map(rx => rx.name)))];
  return names.map(name => {
    const ex = exposures(name, sessions, workouts);
    const byWeek: (number | null)[] = Array(weeks).fill(null);
    for (const e of ex) {
      const v = e.best ?? e.top;
      if (v != null && e.week >= 1 && e.week <= weeks) byWeek[e.week - 1] = Math.max(byWeek[e.week - 1] ?? 0, v);
    }
    const bests = ex.map(e => e.best).filter((v): v is number => v != null);
    const heaviest = Math.max(0, ...ex.map(e => e.top ?? 0));
    const firstB = bests[0] ?? null, best = bests.length ? Math.max(...bests) : null;
    const prThisWeek = ex.length > 1 && (ex[ex.length - 1].top ?? 0) >= heaviest && (ex[ex.length - 1].top ?? 0) > Math.max(...ex.slice(0, -1).map(e => e.top ?? 0));
    const pct = bests.length > 1 && firstB && best != null ? Math.round(((best - firstB) / firstB) * 100) : null;
    return { name, sessions: ex.length, byWeek, heaviest, first: firstB, best, pct, prThisWeek };
  }).sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
}

/** Strength headline: average change in estimated max across lifts trained at least twice. */
export function strengthHeadline(lifts: LiftProgress[]): { value: string; caption: string } {
  const moved = lifts.filter(l => l.pct != null);
  if (!moved.length) return { value: lifts.length ? "Started" : "–", caption: lifts.length ? "train a lift twice to compare" : "log a few sessions" };
  const avg = Math.round(moved.reduce((n, l) => n + l.pct!, 0) / moved.length);
  return { value: `${avg > 0 ? "+" : ""}${avg}%`, caption: `est. max, ${moved.length} lift${moved.length === 1 ? "" : "s"}` };
}

/** Range headline: results better since the first mobility check. */
export function rangeHeadline(checks: MobilityCheck[]): { value: string; caption: string } {
  if (!checks.length) return { value: "Not yet", caption: "5-minute check" };
  const a = first(checks), b = latest(checks);
  if (a.id === b.id) return { value: "Baseline", caption: "your starting point" };
  const c = compareChecks(a, b);
  return { value: `${c.better} better`, caption: c.worse ? `${c.worse} slipped, since first check` : "since first check" };
}

export interface BodySummary {
  weights: (number | null)[];
  firstWeight?: number; lastWeight?: number; change?: number; since?: string;
  /** Average protein days per week over the last 4 check-ins that answered it */
  proteinAvg?: number; proteinLast?: number;
  sleepAvg?: number; energyAvg?: number;
}

/** Body & habits from the weekly check-ins (oldest first for charts). */
export function bodySummary(checkins: CheckIn[]): BodySummary {
  const old = [...checkins].sort((a, b) => a.weekOf.localeCompare(b.weekOf));
  const withW = old.filter(c => c.answers.weight != null);
  const out: BodySummary = { weights: old.map(c => c.answers.weight ?? null) };
  if (withW.length) {
    out.firstWeight = withW[0].answers.weight; out.lastWeight = withW[withW.length - 1].answers.weight;
    out.since = withW[0].weekOf;
    if (withW.length > 1) out.change = Math.round((out.lastWeight! - out.firstWeight!) * 10) / 10;
  }
  const recent = old.slice(-4);
  const avg = (k: "proteinDays" | "sleep" | "energy") => {
    const v = recent.map(c => c.answers[k]).filter((x): x is number => x != null);
    return v.length ? Math.round((v.reduce((n, x) => n + x, 0) / v.length) * 10) / 10 : undefined;
  };
  out.proteinAvg = avg("proteinDays"); out.sleepAvg = avg("sleep"); out.energyAvg = avg("energy");
  out.proteinLast = [...old].reverse().find(c => c.answers.proteinDays != null)?.answers.proteinDays;
  return out;
}
