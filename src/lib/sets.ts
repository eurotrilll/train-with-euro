/* ---------- set types: working sets, warm-ups, drop sets, cool-downs, left / right ----------
   A client can mark any set as a warm-up or drop set (runs: warm-up or cool-down), log one side, and add
   sets. Only working sets count toward "3/3 sets", estimated maxes, PRs and next week's suggestions. */
import type { SetLog, SetType } from "./types";

export const isWorking = (l?: SetLog | null) => !l?.type;

export const TYPE_SHORT: Record<SetType, string> = { warmup: "W", drop: "D", cooldown: "CD" };
export const TYPE_NAME: Record<SetType, string> = { warmup: "Warm-up", drop: "Drop set", cooldown: "Cool-down" };

/** Display order: warm-ups first, cool-downs last, everything else as logged. */
export function displayOrder<T extends { type?: SetType; i: number }>(rows: T[]): T[] {
  const rank = (t?: SetType) => (t === "warmup" ? 0 : t === "cooldown" ? 2 : 1);
  return [...rows].sort((a, b) => rank(a.type) - rank(b.type) || a.i - b.i);
}

/** Labels in display order: W, 1, 2, D, 3… (working sets numbered on their own). */
export function labels<T extends { type?: SetType }>(rows: T[]): string[] {
  let n = 0;
  return rows.map(r => (r.type ? TYPE_SHORT[r.type] : String(++n)));
}

/** "W " / "D " / "CD " before a logged set, for summaries */
export const typePrefix = (l?: SetLog | null) => (l?.type ? TYPE_SHORT[l.type] + " " : "");
