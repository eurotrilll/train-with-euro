/* Compact, human summaries of a workout: "4×8/side @ 20 lb", set counts, equipment needed, block letters. */
import type { Block, Equipment, Rx } from "./types";

const EQUIP: Record<Equipment, string> = {
  bodyweight: "Bodyweight", dumbbell: "Dumbbell", barbell: "Barbell", kettlebell: "Kettlebell",
  machine: "Machine", cable: "Cable", band: "Band", other: "",
};

/** Number of sets as a client would count them ("3 × 20s" drills count as 3). */
export function setCount(rx: Rx): number {
  const m = rx.warmup ? String(rx.reps).match(/^(\d+)\s*×/) : null;
  return m ? Number(m[1]) : rx.sets;
}

/** "3×20s", "4×8/side @ 20 lb", "45 min", "4×400m", "Mobility" style */
export function rxSummary(rx: Rx, units: string): string {
  if (rx.warmup) return String(rx.reps).replace(/\s*×\s*/g, "×");
  if (rx.kind === "cardio") return rx.sets > 1 ? `${rx.sets}×${rx.reps}` : rx.reps;
  const load = rx.load != null ? ` @ ${rx.load} ${units}` : "";
  return `${rx.sets}×${rx.reps}${rx.eachSide ? "/side" : ""}${load}`;
}

/** One line per set for the expanded view. */
export function setLines(rx: Rx, units: string): string[] {
  if (rx.warmup) return [String(rx.reps)];
  const parts = (side?: string) => [
    rx.kind === "cardio" ? rx.reps : `${rx.reps} reps${side ?? ""}`,
    rx.load != null ? `${rx.load} ${units}` : null,
    rx.rpe ? (rx.kind === "cardio" ? `effort ${rx.rpe}` : `RPE ${rx.rpe}`) : null,
    rx.tempo ? `tempo ${rx.tempo}` : null,
    rx.restSec ? `rest ${rx.restSec >= 60 ? Math.round(rx.restSec / 6) / 10 + " min" : rx.restSec + "s"}` : null,
  ].filter(Boolean).join(" · ");
  return Array.from({ length: rx.sets }, (_, i) => `${rx.kind === "cardio" ? "Rep" : "Set"} ${i + 1}  ${parts(rx.eachSide ? " each side" : undefined)}`);
}

/** "Bodyweight, Dumbbell, Barbell, Kettlebell" */
export function equipmentLine(blocks: Block[]): string {
  const seen = new Set<string>();
  for (const b of blocks) for (const rx of b.items) { const e = EQUIP[rx.equipment]; if (e) seen.add(e); }
  const order = Object.values(EQUIP);
  return [...seen].sort((a, b) => order.indexOf(a) - order.indexOf(b)).join(", ");
}

export function totals(blocks: Block[]): { exercises: number; sets: number } {
  const items = blocks.flatMap(b => b.items);
  return { exercises: items.length, sets: items.reduce((n, rx) => n + setCount(rx), 0) };
}

/** Block letter (A, B, C…) and, inside a superset, A1 / A2 */
export const blockLetter = (i: number) => String.fromCharCode(65 + (i % 26));
