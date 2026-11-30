/* ---------- Train With Euro · kg and lb ----------
   One rule: a client's weights are always in that client's units (Settings → Units), in their program,
   their logs and the app. Anything that crosses units (assigning a library program, copying a program to
   another client, switching a client's units) converts the numbers, rounded to weights that exist. */

import type { Block, Equipment, Session, Workout } from "./types";

export const LB_PER_KG = 2.20462;
export type Units = "kg" | "lb";

/** Kettlebells come in fixed sizes, so convert to the nearest real bell. */
const KB_KG = [4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 44, 48];
const KB_LB = [5, 10, 15, 18, 20, 25, 26, 30, 35, 40, 44, 45, 50, 53, 55, 60, 62, 70, 80, 88, 97, 106];
const nearest = (list: number[], x: number) => list.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));

/** One weight from one unit to the other, rounded to a weight you'd actually find in a gym. */
export function convertLoad(v: number, from: Units, to: Units, equipment?: Equipment): number {
  if (from === to || !v) return v;
  const x = to === "lb" ? v * LB_PER_KG : v / LB_PER_KG;
  if (equipment === "kettlebell" && x <= (to === "kg" ? 50 : 110)) return nearest(to === "kg" ? KB_KG : KB_LB, x);
  const step = to === "kg" ? (x < 10 ? 0.5 : x < 40 && equipment === "dumbbell" ? 1 : 2.5) : (x < 20 ? 2.5 : 5);
  return Math.max(step, Math.round(x / step) * step);
}

/** Every load in a workout's blocks, converted. */
export function convertBlocks(blocks: Block[], from: Units, to: Units): Block[] {
  if (from === to) return blocks;
  return blocks.map(b => ({ ...b, items: b.items.map(rx => (rx.load == null ? rx : { ...rx, load: convertLoad(rx.load, from, to, rx.equipment) })) }));
}

export const convertWorkout = (w: Workout, from: Units, to: Units): Workout => ({ ...w, blocks: convertBlocks(w.blocks, from, to) });

/** Logged weights (and drop sets) in a session, converted. Cardio distance (km / miles) converts too. */
export function convertSession(s: Session, from: Units, to: Units): Session {
  if (from === to) return s;
  const rxById = new Map(s.blocks.flatMap(b => b.items).map(rx => [rx.id, rx]));
  const logs: Session["logs"] = {};
  for (const [id, arr] of Object.entries(s.logs)) {
    const eq = rxById.get(id)?.equipment;
    logs[id] = arr.map(l => {
      if (!l) return l;
      const out = { ...l };
      if (out.weight != null) out.weight = convertLoad(out.weight, from, to, eq);
      if (out.drop?.weight != null) out.drop = { ...out.drop, weight: convertLoad(out.drop.weight, from, to, eq) };
      if (out.dist != null) out.dist = Math.round((to === "lb" ? out.dist / 1.60934 : out.dist * 1.60934) * 100) / 100;
      return out;
    });
  }
  return { ...s, blocks: convertBlocks(s.blocks, from, to), logs };
}
