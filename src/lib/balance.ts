/* ---------- Train With Euro · balance check ----------
   Is a client's week balanced? Counts the working sets in their program by movement pattern
   (from the exercise name, because names say more than muscle tags) and flags what's light:
   - hamstrings vs quads, and curls as well as hinges (squats and leg presses barely train hamstrings)
   - pulling at least as much as pushing
   - single-leg work, side-to-side work, rotation / anti-rotation (all three planes)
   Pure functions. Warm-ups, mobility and runs aren't counted as working sets. */

import type { Program, Rx, Workout } from "./types";
import { programPos, workoutDate } from "./util";

export type Pattern = "kneeDominant" | "hinge" | "kneeFlexion" | "horizontalPush" | "verticalPush" | "horizontalPull" | "verticalPull" | "arms" | "core" | "power" | "other";

const R = {
  power: /jump|hop|bound|throw(?!.*rotational)|sprint|skater|snatch|clean(?! to press)|depth drop|plyo|medicine ball slam|slam/i,
  core: /crunch|plank|dead ?bug|hollow|leg raise|sit[- ]?up|tuck[- ]up|hundred|v-raise|rollout|ab wheel|pallof|chop|twist|bird ?dog|psoas march|side-lying leg|carry|hug a tree/i,
  kneeFlexion: /leg curl|hamstring curl|nordic|slider curl|ball curl|glute[- ]ham|\bghr\b/i,
  legMachine: /leg extension|leg press|v-squat|hack squat|belt squat/i,
  arms: /\bcurl\b|curl to|tricep|pushdown|skull ?crusher|preacher|kickback(?=.*tricep)|tricep.*kickback/i,
  verticalPush: /overhead|shoulder press|military|pike push|landmine.*press|hspu|handstand|clean to press|push press|standing press|z[- ]press|seated db shoulder/i,
  horizontalPush: /bench|push[- ]?up|chest press|\bdips?\b|assisted dip|\bfly\b|flye|pec deck|floor press|chest expansion|straddle-sit.*press/i,
  verticalPull: /pull[- ]?up|chin[- ]?up|pulldown|pull-down|lat pull/i,
  horizontalPull: /\brow\b|face|reverse fly|rear delt|reverse pec|pull[- ]apart|high pull|prone.*(lift|raise)|external rotation|y-raise|t raise/i,
  hinge: /rdl|deadlift|swing|hip thrust|glute bridge|bridge pulse|back extension|hyperextension|good morning|kickback|frog pump|pull[- ]through|hip hinge/i,
  kneeDominant: /squat|lunge|step[- ]?up|split|pistol|sissy|kang|curtsy/i,
};

/** Movement pattern from the exercise name. */
export function patternOf(name: string): Pattern {
  if (R.power.test(name) && !/swing/i.test(name)) return "power";
  if (R.core.test(name)) return "core";
  if (R.kneeFlexion.test(name)) return "kneeFlexion";
  if (R.legMachine.test(name)) return "kneeDominant";
  if (R.arms.test(name)) return "arms";
  if (R.verticalPull.test(name)) return "verticalPull";
  if (R.horizontalPull.test(name)) return "horizontalPull";
  if (R.verticalPush.test(name)) return "verticalPush";
  if (R.horizontalPush.test(name)) return "horizontalPush";
  if (R.hinge.test(name)) return "hinge";
  if (R.kneeDominant.test(name)) return "kneeDominant";
  return "other";
}

export const isSingleLeg = (name: string) => /split|lunge|step[- ]?up|single[- ]leg|one[- ]leg|pistol|curtsy|kickstand|cossack|skater|b-stance|staggered|bulgarian|\brfe\b|\batg\b/i.test(name);
export const isSideToSide = (name: string) => /lateral (lunge|step|shuffle|band|bound|hop|squat|walk)|cossack|side plank|copenhagen|abduct|adduct|curtsy|skater|suitcase|side-lying leg|monster walk|side step|lateral shuffle/i.test(name);
export const isRotation = (name: string) => !/(external|internal|thoracic) rotation/i.test(name)
  && /pallof|chop|rotation|rotational|twist|suitcase|single[- ]arm carry|one[- ]arm carry|bird ?dog|renegade/i.test(name);

const working = (rx: Rx) => !rx.warmup && rx.kind !== "cardio";

export interface BalanceCounts {
  push: number; pull: number;
  quads: number; posterior: number; curls: number;
  singleLeg: number; sideToSide: number; rotation: number;
  /** the same patterns in warm-ups only (so "only in warm-ups" can be said) */
  warmSide: number; warmRotation: number;
  total: number;
}

export interface BalanceFlag { key: string; text: string; fix: string }

export interface Balance {
  week: number;
  workouts: number;
  counts: BalanceCounts;
  flags: BalanceFlag[];
}

/** Count one week of workouts. */
export function countWeek(ws: Workout[]): BalanceCounts {
  const c: BalanceCounts = { push: 0, pull: 0, quads: 0, posterior: 0, curls: 0, singleLeg: 0, sideToSide: 0, rotation: 0, warmSide: 0, warmRotation: 0, total: 0 };
  for (const w of ws) for (const b of w.blocks) for (const rx of b.items) {
    if (!working(rx)) {
      if (rx.warmup) { if (isSideToSide(rx.name)) c.warmSide++; if (isRotation(rx.name)) c.warmRotation++; }
      continue;
    }
    const n = rx.sets || 0;
    const p = patternOf(rx.name);
    c.total += n;
    if (p === "horizontalPush" || p === "verticalPush") c.push += n;
    if (p === "horizontalPull" || p === "verticalPull") c.pull += n;
    if (p === "kneeDominant") c.quads += n;
    if (p === "hinge" || p === "kneeFlexion") c.posterior += n;
    if (p === "kneeFlexion") c.curls += n;
    if (isSingleLeg(rx.name) && (p === "kneeDominant" || p === "hinge" || p === "kneeFlexion")) c.singleLeg += n;
    if (isSideToSide(rx.name)) c.sideToSide += n;
    if (isRotation(rx.name)) c.rotation += n;
  }
  return c;
}

/** What's out of balance, in plain words, with what to do about it. */
export function flagsFor(c: BalanceCounts): BalanceFlag[] {
  const f: BalanceFlag[] = [];
  const legs = c.quads + c.posterior;
  if (legs >= 4 && c.posterior < c.quads * 0.6) f.push({ key: "hams", text: `Hamstrings light: ${c.posterior} hinge/curl sets vs ${c.quads} squat/lunge sets`, fix: "Add an RDL or a leg curl. Aim for roughly even." });
  if (legs >= 4 && c.quads < c.posterior * 0.6) f.push({ key: "quads", text: `Quads light: ${c.quads} squat/lunge sets vs ${c.posterior} hinge/curl sets`, fix: "Add a split squat, step-up or goblet squat." });
  if (c.posterior >= 3 && c.curls === 0) f.push({ key: "curls", text: "No hamstring curls", fix: "Hinges train hamstrings at the hip. A leg curl or Nordic trains them at the knee, where most strains happen." });
  if (c.push + c.pull >= 4 && c.pull < c.push) f.push({ key: "pull", text: `Pulling less than pushing: ${c.pull} vs ${c.push} sets`, fix: "Pull at least as much as you push: add a row or a face pull." });
  if (legs >= 4 && c.singleLeg === 0) f.push({ key: "single", text: "No single-leg work", fix: "A split squat, step-up or single-leg RDL shows (and fixes) side-to-side differences." });
  if (c.total >= 8 && c.sideToSide === 0) f.push({ key: "side", text: c.warmSide ? "Side-to-side work only in warm-ups" : "No side-to-side work", fix: "Add a Cossack squat, lateral lunge, side plank or Copenhagen." });
  if (c.total >= 8 && c.rotation === 0) f.push({ key: "rotation", text: c.warmRotation ? "Rotation only in warm-ups" : "No rotation or anti-rotation work", fix: "Add a Pallof press, cable chop or suitcase carry." });
  return f;
}

/** The program week to look at: this week while it runs, week 1 before it starts, the last week after. */
export function currentWeek(program: Program, today = new Date()): number {
  const pos = programPos(program.startDate, program.weeks, today);
  if (pos) return pos.week;
  return today < workoutDate(program.startDate, 1, 1) ? 1 : program.weeks;
}

/** The balance check for a client's program this week. */
export function balanceFor(program: Program | undefined, workouts: Workout[], today = new Date()): Balance | null {
  if (!program) return null;
  const mine = workouts.filter(w => w.programId === program.id);
  let week = currentWeek(program, today);
  let ws = mine.filter(w => w.week === week);
  if (!ws.length) { week = Math.min(...mine.map(w => w.week)); ws = mine.filter(w => w.week === week); }
  if (!ws.length) return null;
  const counts = countWeek(ws);
  return { week, workouts: ws.length, counts, flags: flagsFor(counts) };
}
