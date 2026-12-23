/* The numbers on the "Workout done" screen and the share card. */
import type { Session, SetLog } from "./types";

export interface Recap { sets: number; lifted: number; minutes?: number }

const ticked = (l?: SetLog | null) => !!l && (l.done === true || !!l.failed || (l.done === undefined && l.reps != null));

/** Sets done, total weight moved (weight × reps, each side counted) and time from start to finish. */
export function recap(s: Session): Recap {
  let sets = 0, lifted = 0;
  for (const rx of s.blocks.flatMap(b => b.items)) {
    // holds log seconds in the reps box: they count as sets but not as weight moved
    const timed = /\d\s*(s|sec|secs|min|mins)\b/i.test(rx.reps);
    for (const l of s.logs[rx.id] || []) {
      if (rx.kind === "cardio") { if (l?.sec) sets++; continue; }
      if (!ticked(l) || l.reps == null) continue;
      sets++;
      if (!timed && l.weight) lifted += l.weight * l.reps;
    }
  }
  return { sets, lifted: Math.round(lifted), minutes: duration(s) };
}

/** Minutes trained. Nothing if we don't know, or if it was left open for hours. */
function duration(s: Session): number | undefined {
  if (!s.startedAt || !s.finishedAt) return undefined;
  const m = Math.round((Date.parse(s.finishedAt) - Date.parse(s.startedAt)) / 60000);
  return m >= 1 && m <= 240 ? m : undefined;
}

/** What to fill in on the pre-workout check-in. How they feel only carries over a few days; where they train always does. */
export function checkinDefaults(sessions: Session[], workoutId: string, minutes: number, today: string) {
  const last = sessions.filter(s => s.readiness && s.workoutId !== workoutId && s.date <= today).sort((a, b) => b.date.localeCompare(a.date))[0];
  const days = last ? Math.round((Date.parse(today) - Date.parse(last.date)) / 864e5) : Infinity;
  const r = days <= 3 ? last!.readiness! : undefined;
  return {
    from: r ? last!.date : undefined,
    readiness: { sleep: r?.sleep ?? 3, energy: r?.energy ?? 3, soreness: r?.soreness ?? 2, minutes, location: last?.readiness?.location ?? "gym" as const, pain: [] },
  };
}
