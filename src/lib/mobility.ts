/* ---------- Train With Euro · range ----------
   Range over ego, in the data:
   1. The mobility check: five simple tests every 8 weeks, so range improving is something you can see.
   2. Mobility ladders: holds and stretches move up a step when they feel easy twice in a row.
   Pure functions: nothing here writes to the database. */

import type { Block, ClientSettings, Feel, MobilityCheck, Patch, Rx, Session, Suggestion, Workout } from "./types";
import { addDays, fromYmd, uid, ymd } from "./util";

/* ---------- 1. The mobility check ---------- */

export const CHECK_EVERY_DAYS = 56; // 8 weeks

export interface MobilityTest {
  id: string;
  name: string;
  /** What it tells you, in plain words */
  area: string;
  kind: "length" | "level" | "score";
  /** Length tests: measured on each side */
  sides?: boolean;
  how: string[];
  /** Level tests: what each level looks like, worst first */
  levels?: string[];
}

export const TESTS: MobilityTest[] = [
  {
    id: "ankle", name: "Knee to wall", area: "Ankles", kind: "length", sides: true,
    how: [
      "Kneel or stand facing a wall, one foot forward, toes pointing at the wall.",
      "Keep that heel down and push the knee forward until it touches the wall.",
      "Slide the foot back until the knee only just touches with the heel still down.",
      "Measure from your big toe to the wall. Knee can't reach with toes touching the wall? Enter 0.",
    ],
  },
  {
    id: "toeTouch", name: "Toe touch", area: "Hamstrings and back", kind: "level",
    how: ["Feet together, knees straight but not locked.", "Let your head and arms hang and reach down slowly. No bouncing.", "Where do your fingertips get to?"],
    levels: ["Above my knees", "Knees to mid-shin", "Ankles or toes", "Fingertips touch the floor", "Knuckles or palms on the floor"],
  },
  {
    id: "squat", name: "Deep squat", area: "Hips, knees and ankles together", kind: "level",
    how: ["Feet about shoulder width, toes slightly out.", "Sit as deep as you can, chest up, and stay there 30 seconds.", "Which is most like you?"],
    levels: ["Can't get near the bottom", "Bottom with heels lifting or holding on", "Heels down, holding on to something", "Heels down, hands free, hard to stay", "Heels down, hands free, easy for 30 seconds"],
  },
  {
    id: "sitRise", name: "Sit to stand", area: "Whole-body strength and control", kind: "score",
    how: [
      "Barefoot, in some space. Cross your feet and sit down to the floor, then stand back up.",
      "Try not to use your hands, knees, forearms or the side of a leg.",
      "Count every time one of those touches the floor or your leg, going down and coming up.",
    ],
  },
  {
    id: "shoulder", name: "Arms up the wall", area: "Shoulders and upper back", kind: "level",
    how: [
      "Stand with your back flat on a wall, heels a foot from the wall, low back pressed in.",
      "Arms straight, thumbs up, raise them overhead toward the wall.",
      "Don't let your low back peel off the wall.",
    ],
    levels: ["Hands stay far from the wall", "Close: within a hand of the wall", "Thumbs touch, but my low back lifts", "Thumbs touch, back stays flat"],
  },
];

/** Sit-to-stand score: 10, minus 1 for every support, minus ½ if you wobbled (Araújo's sitting-rising test). */
export function sitRiseScore(downSupports: number, upSupports: number, wobble: boolean): number {
  return Math.max(0, 10 - downSupports - upSupports - (wobble ? 0.5 : 0));
}

/** Result keys a test stores: "ankle.L", "ankle.R", or just "toeTouch". */
export const keysOf = (t: MobilityTest) => (t.sides ? [`${t.id}.L`, `${t.id}.R`] : [t.id]);

/** Lengths are stored in cm; lb clients see inches. */
export const lengthUnit = (units: "kg" | "lb") => (units === "kg" ? "cm" : "in");
export const toCm = (v: number, units: "kg" | "lb") => (units === "kg" ? v : Math.round(v * 2.54 * 10) / 10);
export const fromCm = (cm: number, units: "kg" | "lb") => (units === "kg" ? Math.round(cm * 10) / 10 : Math.round((cm / 2.54) * 10) / 10);

/** One result in words: "9 cm", "Fingertips touch the floor", "8.5 / 10" */
export function fmtResult(t: MobilityTest, v: number | undefined, units: "kg" | "lb"): string {
  if (v == null) return "–";
  if (t.kind === "length") return `${fromCm(v, units)} ${lengthUnit(units)}`;
  if (t.kind === "score") return `${v} / 10`;
  return t.levels?.[v] ?? String(v);
}

/** Change between two results, in words, or null if there's nothing to compare. Higher is better for every test. */
export function fmtChange(t: MobilityTest, from: number | undefined, to: number | undefined, units: "kg" | "lb"): { text: string; dir: "up" | "same" | "down" } | null {
  if (from == null || to == null) return null;
  const d = to - from;
  const dir = d > 0 ? "up" : d < 0 ? "down" : "same";
  if (t.kind === "length") {
    const x = fromCm(Math.abs(d), units);
    return { text: d === 0 ? "Same" : `${d > 0 ? "+" : "−"}${x} ${lengthUnit(units)}`, dir };
  }
  if (t.kind === "score") return { text: d === 0 ? "Same" : `${d > 0 ? "+" : "−"}${Math.abs(d)}`, dir };
  return { text: d === 0 ? "Same level" : `${d > 0 ? "+" : "−"}${Math.abs(d)} level${Math.abs(d) === 1 ? "" : "s"}`, dir };
}

export type CheckState =
  | { state: "off" }
  | { state: "baseline" }                     // never done: the starting point
  | { state: "due"; last: MobilityCheck }    // 8 weeks or more since the last one
  | { state: "ok"; last: MobilityCheck; next: Date };

export function checkState(checks: MobilityCheck[], s: Pick<ClientSettings, "mobilityChecksOff">, today = new Date()): CheckState {
  if (s.mobilityChecksOff) return { state: "off" };
  const last = latest(checks);
  if (!last) return { state: "baseline" };
  const next = addDays(fromYmd(last.date), CHECK_EVERY_DAYS);
  const t = new Date(today); t.setHours(0, 0, 0, 0);
  return t >= next ? { state: "due", last } : { state: "ok", last, next };
}

export const latest = (checks: MobilityCheck[]) => [...checks].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))[0];
export const first = (checks: MobilityCheck[]) => [...checks].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))[0];

/** Tests that improved / slipped between two checks (a side counts on its own). */
export function compareChecks(from: MobilityCheck, to: MobilityCheck): { better: number; worse: number; same: number } {
  let better = 0, worse = 0, same = 0;
  for (const t of TESTS) for (const k of keysOf(t)) {
    const a = from.results[k], b = to.results[k];
    if (a == null || b == null) continue;
    if (b > a) better++; else if (b < a) worse++; else same++;
  }
  return { better, worse, same };
}

/** A blank check for today */
export const newCheck = (clientId: string): MobilityCheck => ({ id: uid(), clientId, date: ymd(new Date()), results: {}, createdAt: new Date().toISOString() });

/* ---------- 2. Mobility ladders ---------- */

/** Every hold and stretch: find the position, then own it, then load it. */
export const OWN_IT_LADDER = [
  "Find it: ease into the position and breathe slowly",
  "Own it: same, then 3 slow lift-offs or pulses at your end range",
  "Load it: same, with a light weight or a longer lever",
];

/** Ready-made ladders for moves that change shape as they progress (use as `ladder` on the move). */
export const LADDERS: Record<string, string[]> = {
  "Bear crawl": ["Knee-hover hold: 3 × 10 s", "Hover with shoulder taps", "Bear crawl forward and back", "Lateral bear crawl"],
  "Ape crawl": ["Squat-to-stand rocks", "Ape crawl, hands on a bench", "Full ape crawl"],
  "Crab walk": ["Table-top hold", "Crab hold with hip lifts", "Crab walk"],
  "Jefferson curl": ["Spinal waves, slow", "Seated good morning, bodyweight", "Jefferson curl, bodyweight, slow reps", "Jefferson curl, light weight, slow reps"],
  "Hang": ["Feet-supported hang", "Passive hang", "Active hang with scap pulls", "Passive hang, then scap pulls"],
  "Bridge": ["Glute bridge", "Table-top", "Hands-elevated bridge", "Full bridge"],
};

const STRETCHY = /stretch|hang|hold|pose|90\/90|pigeon|couch|split|pike|butterfly|frog|cobra|thread the needle|open book|good morning|jefferson|baby maker|puppy|shinbox|ankle rock|wrist rock|hip switch|cossack|horse stance/i;
const NOT_A_HOLD = /measure|plank|hop|jump|skip|bound|sprint|walk|jog|bike|stride|landing|shuttle|raise|pull|push|airplane|dead bug|step|calf|tibialis|band|carry|squat jump/i;

/** The ladder this move climbs, or null if it doesn't have one. */
export function ladderFor(rx: Rx): string[] | null {
  if (rx.ladder?.length) return rx.ladder;
  if (!rx.warmup || rx.kind === "cardio") return null;
  if (!STRETCHY.test(rx.name) || NOT_A_HOLD.test(rx.name)) return null;
  return OWN_IT_LADDER;
}

export const levelOf = (rx: Rx, ladder: string[]) => Math.max(0, Math.min(ladder.length - 1, rx.level ?? 0));

/** "Own it" and "same, then 3 slow lift-offs…" from "Own it: same, then…" */
export function splitStep(step: string): { title: string; detail?: string } {
  const i = step.indexOf(":");
  return i > 0 ? { title: step.slice(0, i), detail: step.slice(i + 1).trim() } : { title: step };
}

const items = (blocks: Block[]) => blocks.flatMap(b => b.items);

/** Workouts after this one in the same program, in order. */
const after = (all: Workout[], w: Workout) => all
  .filter(x => x.programId === w.programId && (x.week > w.week || (x.week === w.week && x.day > w.day)))
  .sort((a, b) => a.week - b.week || a.day - b.day);

/** How the client rated this move in their last sessions, newest first. */
function feelHistory(name: string, session: Session, history: Session[]): Feel[] {
  const out: Feel[] = [];
  const mine = session.blocks.flatMap(b => b.items).find(r => r.name === name);
  if (mine && session.feel?.[mine.id]) out.push(session.feel[mine.id]);
  const earlier = history.filter(h => h.id !== session.id && h.feel).sort((a, b) => b.date.localeCompare(a.date));
  for (const h of earlier) {
    const rx = h.blocks.flatMap(b => b.items).find(r => r.name === name);
    if (rx && h.feel?.[rx.id]) out.push(h.feel[rx.id]);
  }
  return out;
}

/**
 * Easy and in control twice in a row → the next step, for every later workout with this move.
 * Hard to hold twice in a row → a step back. The coach approves it like any other change.
 */
export function levelSuggestions(session: Session, workout: Workout, all: Workout[], history: Session[], now = new Date().toISOString()): Suggestion[] {
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  const later = after(all, workout);
  for (const rx of items(session.blocks)) {
    if (seen.has(rx.name) || rx.locked) continue;
    seen.add(rx.name);
    const ladder = ladderFor(rx);
    if (!ladder || !session.feel?.[rx.id]) continue;
    const [a, b] = feelHistory(rx.name, session, history);
    const cur = levelOf(rx, ladder);
    const dir = a === "easy" && b === "easy" ? 1 : a === "hard" && b === "hard" ? -1 : 0;
    const to = cur + dir;
    if (!dir || to < 0 || to >= ladder.length) continue;
    const patches: Patch[] = [];
    for (const fw of later) for (const r of items(fw.blocks)) {
      if (r.name !== rx.name || r.locked) continue;
      const rl = ladderFor(r);
      if (!rl || levelOf(r, rl) !== cur) continue; // already moved by hand: leave it
      patches.push({ type: "level", workoutId: fw.id, rxId: r.id, from: cur, to });
    }
    if (!patches.length) continue;
    const step = splitStep(ladder[to]);
    out.push({
      id: uid(), clientId: session.clientId, createdAt: now, kind: "level",
      summary: dir > 0 ? `${rx.name}: ready for level ${to + 1} (${step.title})` : `${rx.name}: back to level ${to + 1} (${step.title})`,
      reason: dir > 0
        ? `Felt easy and in control two sessions in a row at level ${cur + 1}.\nNext: ${ladder[to]}`
        : `Hard to hold two sessions in a row at level ${cur + 1}.\nOne step back: ${ladder[to]}`,
      patches, status: "pending",
    });
  }
  return out;
}
