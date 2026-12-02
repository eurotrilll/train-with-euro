/* ---------- carrying logged workouts into a new program ----------
   When a coach gives a client a new program that starts on or before today, anything the client already
   logged on those days (on their old program) moves onto the new program's workout for the same day,
   so nothing they did is lost and the days don't show as missed. Pure function. */
import type { Program, Session, Workout } from "./types";
import { ymd, workoutDate } from "./util";

export interface Move { sessionId: string; toWorkoutId: string; from: string; to: string; date: string }

const words = (t: string) => new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !["and", "the", "with"].includes(w)));
const names = (blocks: Workout["blocks"]) => new Set(blocks.flatMap(b => b.items.map(i => i.name.toLowerCase())));

/** How alike a logged session and a planned workout are: same exercises count most, then shared title words. */
function likeness(s: Session, oldTitle: string, w: Workout): number {
  const a = names(s.blocks), b = names(w.blocks);
  let shared = 0;
  for (const n of a) if (b.has(n)) shared++;
  const ta = words(oldTitle), tb = words(w.title);
  let tw = 0;
  for (const x of ta) if (tb.has(x)) tw++;
  return shared * 10 + tw;
}

export function carryOver(program: Program, newWorkouts: Workout[], allWorkouts: Workout[], sessions: Session[]): Move[] {
  const mine = newWorkouts.filter(w => w.programId === program.id);
  const taken = new Set(sessions.map(s => s.workoutId));
  const byId = new Map(allWorkouts.map(w => [w.id, w]));
  const dateOf = (w: Workout) => ymd(workoutDate(program.startDate, w.week, w.day));
  const first = program.startDate, last = ymd(workoutDate(program.startDate, program.weeks, 7));
  const logged = sessions.filter(s => {
    const w = byId.get(s.workoutId);
    const did = s.done || Object.values(s.logs || {}).some(a => a?.some(l => l && (l.reps != null || l.weight != null || l.sec != null)));
    return w && w.programId !== program.id && did && s.date >= first && s.date <= last;
  }).sort((a, b) => a.date.localeCompare(b.date));
  const moves: Move[] = [];
  for (const s of logged) {
    const old = byId.get(s.workoutId)!;
    const sameDay = mine.filter(w => dateOf(w) === s.date && !taken.has(w.id));
    if (!sameDay.length) continue;
    const best = sameDay.map(w => ({ w, score: likeness(s, old.title, w) })).sort((x, y) => y.score - x.score || x.w.day - y.w.day)[0].w;
    taken.add(best.id);
    moves.push({ sessionId: s.id, toWorkoutId: best.id, from: old.title, to: best.title, date: s.date });
  }
  return moves;
}
