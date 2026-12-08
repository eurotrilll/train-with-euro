/* ---------- Train With Euro · adaptive engine ----------
   Pure functions. Nothing here writes to the database: the engine only
   proposes changes (Suggestions made of Patches). The coach approves them. */

import type {
  Activity, Block, CheckIn, ClientSettings, Equipment, Muscle, MuscleFeedback, Patch, Readiness,
  Rx, Session, SessionMode, SetLog, Suggestion, Workout,
} from "./types";
import { clone, uid } from "./util";
import { isWorking } from "./sets";

/* ---------- small helpers ---------- */

export const DEFAULT_STEPS: Record<"kg" | "lb", Partial<Record<Equipment, number>>> = {
  kg: { dumbbell: 2.5, barbell: 2.5, kettlebell: 4, machine: 5, cable: 2.5, band: 0, bodyweight: 2.5, other: 2.5 },
  lb: { dumbbell: 5, barbell: 5, kettlebell: 9, machine: 10, cable: 5, band: 0, bodyweight: 5, other: 5 },
};

export const DEFAULT_PAIN_LIMIT = 3;

export function parseReps(reps: string): { min: number; max: number } | null {
  const m = String(reps).trim().match(/^(\d+)\s*(?:[-–]\s*(\d+))?$/);
  if (!m) return null;
  const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

export function stepFor(rx: Rx, s: ClientSettings): number {
  const own = s.steps?.[rx.equipment];
  if (own != null) return own;
  return DEFAULT_STEPS[s.units][rx.equipment] ?? (s.units === "kg" ? 2.5 : 5);
}

/** Round to the nearest real weight jump (e.g. 2.5 kg or 5 lb). */
export function roundTo(w: number, step: number): number {
  if (!step) return Math.round(w * 2) / 2;
  return Math.round(w / step) * step;
}

/** Lifts that get weight progression and muscle feedback (not warm-ups, not runs). */
const isTrainable = (rx: Rx) => !rx.warmup && rx.kind !== "cardio";

const allItems = (blocks: Block[]) => blocks.flatMap(b => b.items);

export function painLimit(area: string, s: ClientSettings): number {
  const hit = s.painLimits?.find(p => p.area.toLowerCase() === area.toLowerCase());
  return hit ? hit.max : DEFAULT_PAIN_LIMIT;
}

/* ---------- 1. Today's session from the readiness check ---------- */

export interface TodayPlan {
  mode: SessionMode;
  blocks: Block[];
  changes: string[];
}

/** Readiness score 3–15 (higher = fresher). */
export const readinessScore = (r: Readiness) => r.sleep + r.energy + (6 - r.soreness);

/** Days without a finished workout before the first one back starts lighter. */
export const COMEBACK_DAYS = 10;

/**
 * Today's version of a workout. `daysOff` = days since their last finished workout:
 * 10 or more and the first session back is about 10% lighter (strength barely drops in two weeks off,
 * but joints and tendons like an easy first day back).
 */
export function planToday(w: Workout, r: Readiness | undefined, s: ClientSettings, recent: Activity[] = [], daysOff?: number): TodayPlan {
  const blocks = clone(w.blocks);
  const changes: string[] = [];
  let mode: SessionMode = "normal";
  const hardYesterday = hardLoadYesterday(recent, blocks);
  const comeback = daysOff != null && daysOff >= COMEBACK_DAYS;
  if (comeback) {
    for (const rx of allItems(blocks)) {
      if (!isTrainable(rx) || rx.locked || !rx.load) continue;
      const step = stepFor(rx, s);
      let to = roundTo(rx.load * 0.9, step);
      if (to >= rx.load && step) to = rx.load - step; // big jumps (kettlebells): at least one step down
      if (to > 0) rx.load = to;
    }
    changes.push(`Back after ${daysOff} days: about 10% lighter today`);
    mode = "light";
  }
  if (!r && !hardYesterday) return { mode, blocks, changes };
  if (hardYesterday) {
    for (const rx of allItems(blocks)) {
      if (!isTrainable(rx) || rx.locked || !hardYesterday.muscles.has(rx.muscles[0])) continue;
      if (rx.sets > 2) rx.sets -= 1;
      if (rx.rpe) rx.rpe = Math.max(5, rx.rpe - 1);
    }
    changes.push(`Hard ${hardYesterday.label} yesterday: 1 less set and RPE 1 lower on ${hardYesterday.area}`);
    mode = "light";
  }
  if (!r) return { mode, blocks, changes };

  // Travel / home: use the travel version of each move
  if (r.location !== "gym") {
    let n = 0;
    for (const b of blocks) for (const rx of b.items) {
      if (rx.travelSwap && !rx.locked) {
        changes.push(`${rx.name} → ${rx.travelSwap} (${r.location})`);
        rx.name = rx.travelSwap; rx.load = undefined; rx.equipment = "other"; n++;
      }
    }
    if (n) mode = "travel";
  }

  // Pain: swap or remove moves that load a painful area over its limit
  for (const p of r.pain || []) {
    if (p.score <= painLimit(p.area, s)) continue;
    for (const b of blocks) {
      b.items = b.items.flatMap(rx => {
        if (!rx.painAreas?.some(a => a.toLowerCase() === p.area.toLowerCase())) return [rx];
        if (rx.swaps?.length) {
          changes.push(`${rx.name} → ${rx.swaps[0]} (${p.area} ${p.score}/10)`);
          return [{ ...rx, name: rx.swaps[0], load: undefined }];
        }
        changes.push(`Skip ${rx.name} today (${p.area} ${p.score}/10)`);
        return [];
      });
    }
  }

  // Low readiness: one less set, one less RPE, ~10% lighter
  const score = readinessScore(r);
  if (score <= 7) {
    for (const rx of allItems(blocks)) {
      if (rx.kind === "cardio" && !rx.locked) {
        // runs: about 20% shorter, or one less interval, and an easier effort
        if (rx.sets > 2) rx.sets -= 1;
        else if (rx.targetSec && rx.targetSec >= 600) { rx.targetSec = Math.round(rx.targetSec * 0.8 / 60) * 60; rx.reps = fmtDur(rx.targetSec); }
        if (rx.rpe) rx.rpe = Math.max(3, rx.rpe - 1);
        continue;
      }
      if (!isTrainable(rx) || rx.locked) continue;
      if (rx.sets > 1) rx.sets -= 1;
      if (rx.rpe) rx.rpe = Math.max(5, rx.rpe - 1);
      if (rx.load && !comeback) rx.load = roundTo(rx.load * 0.9, stepFor(rx, s)); // already lighter after a break
    }
    changes.push(comeback ? "Low-energy day: 1 less set, RPE 1 lower" : "Low-energy day: 1 less set, RPE 1 lower, about 10% lighter");
    if (mode === "normal") mode = "light";
  }

  // Short on time: drop accessories, then trim a set
  if (r.minutes < w.minutes * 0.75) {
    const dropped: string[] = [];
    for (const b of blocks) {
      b.items = b.items.filter(rx => {
        if (rx.accessory && !rx.locked) { dropped.push(rx.name); return false; }
        return true;
      });
    }
    if (dropped.length) changes.push(`Short on time: skip ${dropped.join(", ")}`);
    if (r.minutes < w.minutes * 0.5) {
      for (const rx of allItems(blocks)) if (isTrainable(rx) && !rx.locked && rx.sets > 2) rx.sets -= 1;
      changes.push("Very short on time: 1 less set on the bigger lifts");
    }
    if (mode === "normal") mode = "short";
  }

  return { mode, blocks: blocks.filter(b => b.items.length), changes };
}

/* ---------- 2. Pain during the session ---------- */

export function painSwap(rx: Rx, area: string, score: number, s: ClientSettings):
  { action: "ok" | "swap" | "stop"; to?: string; message: string } {
  const lim = painLimit(area, s);
  if (score <= lim) return { action: "ok", message: `${score}/10 is inside your limit (${lim}). Keep going, and stop if it climbs.` };
  if (rx.swaps?.length) return { action: "swap", to: rx.swaps[0], message: `${score}/10 is over your limit. Switch to ${rx.swaps[0]} for the rest of today.` };
  return { action: "stop", message: `${score}/10 is over your limit. Stop this move today. Euro will get a note.` };
}

/* ---------- 3. Load progression from logged sets ---------- */

export interface LoadCall {
  rxId: string;
  name: string;
  decision: "up" | "hold" | "down" | "none";
  used?: number;
  next?: number;
  reason: string;
}

/**
 * Next week's weight from this week's sets. `rom` is the client's answer to "Full range on every rep?":
 * reps with the range cut short don't earn more weight (range over ego).
 */
export function loadCall(rx: Rx, logs: SetLog[] | undefined, s: ClientSettings, rom?: "full" | "short"): LoadCall {
  const base = { rxId: rx.id, name: rx.name };
  if (rx.warmup || rx.locked) return { ...base, decision: "none", reason: "Not progressed" };
  const range = parseReps(rx.reps);
  // working sets only: warm-ups and drop sets don't decide next week's weight
  const done = (logs || []).filter(l => l && isWorking(l) && l.weight != null && l.reps != null);
  if (!range || !done.length) return { ...base, decision: "none", reason: "Not enough logged" };

  // Weaker side sets the weight for both
  const sides = new Set(done.map(l => l.side).filter(Boolean));
  const groups = sides.size ? [...sides].map(sd => done.filter(l => l.side === sd)) : [done];

  const used = Math.min(...groups.map(g => Math.max(...g.map(l => l.weight!))));
  // failed sets, counted per side: a failed left + right on one set is one failed set
  const fails = Math.max(...groups.map(g => g.filter(l => l.failed).length));
  const target = rx.rpe ?? 8;
  const rpes = done.map(l => l.rpe).filter((x): x is number => x != null);
  const maxRpe = rpes.length ? Math.max(...rpes) : target;
  const step = stepFor(rx, s);

  if (fails >= 2 || maxRpe >= target + 2) {
    const next = roundTo(used - step, step);
    return { ...base, decision: "down", used, next, reason: `${fails >= 2 ? fails + " failed sets" : "RPE " + maxRpe + " (target " + target + ")"} at ${used}` };
  }
  const allTop = groups.every(g => g.length >= rx.sets && g.every(l => (l.reps ?? 0) >= range.max));
  if (allTop && maxRpe <= target && rom === "short") {
    return { ...base, decision: "hold", used, reason: "Range cut short on some reps: same weight until every rep is full range" };
  }
  if (allTop && maxRpe <= target) {
    const next = roundTo(used + step, step);
    return { ...base, decision: "up", used, next, reason: `Every set hit ${range.max} reps at RPE ${maxRpe} or less` };
  }
  return { ...base, decision: "hold", used, reason: "Keep the weight and beat the reps" };
}

/* ---------- 4. Per-muscle volume from post-session feedback ---------- */

export function volumeDelta(f: MuscleFeedback): { delta: -1 | 0 | 1; reason: string } {
  if (f.jointPain) return { delta: -1, reason: "joint pain" };
  if (f.soreness >= 3) return { delta: -1, reason: "still sore at the next session" };
  if (f.workload >= 3) return { delta: -1, reason: "workload was too much" };
  if (f.pump <= 1 && f.soreness <= 1 && f.workload <= 1) return { delta: 1, reason: "low pump, little soreness, easy workload" };
  return { delta: 0, reason: "right on target" };
}

/** Muscles a session trained (primary muscle of each working exercise). */
export function trainedMuscles(blocks: Block[]): Muscle[] {
  const set = new Set<Muscle>();
  for (const rx of allItems(blocks)) if (isTrainable(rx) && rx.muscles[0]) set.add(rx.muscles[0]);
  return [...set];
}

/* ---------- 5. Turn a finished session into suggestions ---------- */

const MAX_SETS = 6;

/** Same workout slot next week (same day), or the next occurrence of the same title. */
export function nextWorkout(all: Workout[], w: Workout): Workout | undefined {
  return all.find(x => x.week === w.week + 1 && x.day === w.day && x.title === w.title)
    || all.find(x => x.week === w.week + 1 && x.day === w.day)
    || all.filter(x => x.week > w.week && x.title === w.title).sort((a, b) => a.week - b.week)[0];
}

const findRx = (w: Workout, name: string, id?: string) =>
  allItems(w.blocks).find(r => (id && r.id === id)) || allItems(w.blocks).find(r => r.name === name);

export function suggestionsFromSession(
  session: Session, workout: Workout, all: Workout[], s: ClientSettings, now = new Date().toISOString(),
): Suggestion[] {
  const out: Suggestion[] = [];
  const nxt = nextWorkout(all, workout);
  if (!nxt) return out;

  // Loads
  const loadPatches: Patch[] = [];
  const lines: string[] = [];
  for (const rx of allItems(session.blocks)) {
    const call = loadCall(rx, session.logs[rx.id], s, session.range?.[rx.id]);
    if (call.decision !== "up" && call.decision !== "down") continue;
    // a lighter or travel day isn't a fair test for adding weight
    if (call.decision === "up" && (session.mode === "light" || session.mode === "travel")) continue;
    const target = findRx(nxt, rx.name, rx.id);
    if (!target || target.locked || call.next == null) continue;
    loadPatches.push({ type: "load", workoutId: nxt.id, rxId: target.id, from: target.load, to: call.next });
    lines.push(`${rx.name}: ${call.used} → ${call.next} (${call.reason})`);
  }
  if (loadPatches.length) out.push({
    id: uid(), clientId: session.clientId, createdAt: now, kind: "load",
    summary: `Weights for Week ${nxt.week}: ${loadPatches.length} change${loadPatches.length > 1 ? "s" : ""}`,
    reason: lines.join("\n"), patches: loadPatches, status: "pending",
  });

  // Volume
  for (const f of session.feedback || []) {
    const { delta, reason } = volumeDelta(f);
    if (!delta) continue;
    const cands = allItems(nxt.blocks).filter(r => isTrainable(r) && !r.locked && r.muscles[0] === f.muscle);
    if (!cands.length) continue;
    // add to the main lift, take from an accessory first
    const pick = delta > 0
      ? cands.find(r => !r.accessory) || cands[0]
      : cands.find(r => r.accessory) || cands[cands.length - 1];
    const to = Math.max(1, Math.min(MAX_SETS, pick.sets + delta));
    if (to === pick.sets) continue;
    out.push({
      id: uid(), clientId: session.clientId, createdAt: now, kind: "volume",
      summary: `${cap(f.muscle)}: ${delta > 0 ? "+1 set" : "−1 set"} next week (${pick.name} ${pick.sets} → ${to})`,
      reason: `Feedback after ${workout.title}: ${reason}.`,
      patches: [{ type: "sets", workoutId: nxt.id, rxId: pick.id, from: pick.sets, to }],
      status: "pending",
    });
  }

  // Pain swaps that should carry forward
  for (const p of session.pain) {
    if (!p.swappedTo) continue;
    const orig = allItems(workout.blocks).find(r => r.id === p.rxId);
    if (!orig) continue;
    const future = all.filter(x => x.week > workout.week);
    const patches: Patch[] = [];
    for (const fw of future) for (const r of allItems(fw.blocks)) {
      if (r.name === orig.name && !r.locked) patches.push({ type: "swap", workoutId: fw.id, rxId: r.id, from: r.name, to: p.swappedTo });
    }
    if (patches.length) out.push({
      id: uid(), clientId: session.clientId, createdAt: now, kind: "swap",
      summary: `Swap ${orig.name} → ${p.swappedTo} for the rest of the program?`,
      reason: `${p.area} pain ${p.score}/10 during ${workout.title}.`,
      patches, status: "pending",
    });
  }
  return out;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Step names of the default mobility ladder (see mobility.ts) */
const LEVEL_NAMES = ["Find it", "Own it", "Load it"];

/* ---------- 6. Apply an approved patch ---------- */

export function applyPatch(w: Workout, p: Patch): Workout {
  if (p.type === "today") return w;
  if (p.workoutId !== w.id) return w;
  const out = clone(w);
  for (const b of out.blocks) for (const rx of b.items) {
    if (rx.id !== p.rxId) continue;
    if (p.type === "sets") rx.sets = p.to;
    if (p.type === "load") rx.load = p.to;
    if (p.type === "swap") { rx.name = p.to; rx.load = undefined; }
    if (p.type === "level") rx.level = p.to;
    if (p.type === "cardio") {
      if (p.toSec != null) { rx.targetSec = p.toSec; rx.reps = fmtDur(p.toSec); }
      if (p.toSets != null) rx.sets = p.toSets;
    }
  }
  return out;
}

export function describePatch(p: Patch, wk?: Workout): string {
  const rx = wk ? allItems(wk.blocks).find(r => r.id === (p as any).rxId) : undefined;
  const name = rx?.name || "";
  const where = wk ? ` (Week ${wk.week} · ${wk.title})` : "";
  switch (p.type) {
    case "sets": return `${name}: ${p.from} → ${p.to} sets${where}`;
    case "load": return `${name}: ${p.from ?? "—"} → ${p.to}${where}`;
    case "swap": return `${p.from} → ${p.to}${where}`;
    case "today": return `Today's session (${p.mode})`;
    case "level": {
      const step = rx?.ladder ? rx.ladder[p.to] : LEVEL_NAMES[p.to];
      return `${name}: level ${p.from + 1} → ${p.to + 1}${step ? ` (${step.split(":")[0]})` : ""}${where}`;
    }
    case "cardio": return [
      p.toSec != null ? `${name}: ${p.fromSec != null ? fmtDur(p.fromSec) : "—"} → ${fmtDur(p.toSec)}` : null,
      p.toSets != null ? `${name}: ${p.fromSets ?? "—"} → ${p.toSets} reps` : null,
    ].filter(Boolean).join(", ") + where;
  }
}

/* ---------- 7. Strength numbers: estimated 1RM and PRs ---------- */

/** Estimated one-rep max (Epley). Only trusted up to 12 reps; higher-rep sets return null. */
export function e1rm(weight?: number, reps?: number): number | null {
  if (weight == null || reps == null || reps < 1 || weight <= 0) return null;
  if (reps > 12) return null;
  if (reps === 1) return weight;
  return Math.round(weight * (1 + reps / 30) * 10) / 10;
}

/** Best estimated 1RM across a list of logged sets (failed sets count only for the reps they got). */
export function bestE1rm(logs: SetLog[] | undefined): number | null {
  let best: number | null = null;
  for (const l of logs || []) {
    if (!isWorking(l)) continue;
    const v = e1rm(l?.weight, l?.reps);
    if (v != null && (best == null || v > best)) best = v;
  }
  return best;
}

/** One exercise's history: each session where it was logged, oldest first. */
export interface Exposure {
  sessionId: string;
  date: string;
  week: number;
  rxId: string;
  best: number | null;   // best e1RM that session
  top: number | null;    // heaviest weight that session
}

/** Every logged exposure of an exercise name across sessions, oldest first. */
export function exposures(name: string, sessions: Session[], workouts: Workout[]): Exposure[] {
  const byId = new Map(workouts.map(w => [w.id, w]));
  const out: Exposure[] = [];
  for (const s of sessions) {
    const w = byId.get(s.workoutId);
    if (!w) continue;
    for (const rx of allItems(s.blocks)) {
      if (rx.name !== name || rx.warmup) continue;
      const logs = (s.logs[rx.id] || []).filter(l => isWorking(l) && l?.weight != null && l?.reps != null);
      if (!logs.length) continue;
      out.push({
        sessionId: s.id, date: s.date, week: w.week, rxId: rx.id,
        best: bestE1rm(logs), top: Math.max(...logs.map(l => l.weight!)),
      });
    }
  }
  return out.sort((a, b) => a.week - b.week || a.date.localeCompare(b.date));
}

export interface PR { name: string; kind: "e1rm" | "weight"; value: number; prev: number }

/** New personal records set in this session, compared with every earlier session. */
export function sessionPRs(session: Session, history: Session[], workouts: Workout[]): PR[] {
  const out: PR[] = [];
  const earlier = history.filter(h => h.id !== session.id);
  const seen = new Set<string>();
  for (const rx of allItems(session.blocks)) {
    if (rx.warmup || seen.has(rx.name)) continue;
    seen.add(rx.name);
    // a record only counts with every rep through full range
    if (session.range?.[rx.id] === "short") continue;
    const logs = (session.logs[rx.id] || []).filter(l => isWorking(l) && l?.weight != null && l?.reps != null);
    if (!logs.length) continue;
    const past = exposures(rx.name, earlier, workouts);
    if (!past.length) continue; // first time isn't a PR, it's a baseline
    const pastBest = Math.max(...past.map(p => p.best ?? 0));
    const pastTop = Math.max(...past.map(p => p.top ?? 0));
    const best = bestE1rm(logs) ?? 0;
    const top = Math.max(...logs.map(l => l.weight!));
    if (top > pastTop) out.push({ name: rx.name, kind: "weight", value: top, prev: pastTop });
    else if (best > pastBest && pastBest > 0) out.push({ name: rx.name, kind: "e1rm", value: best, prev: pastBest });
  }
  return out;
}

/* ---------- 8. Stalls → deload ---------- */

/** Sessions in a row with no new best before we call it a stall. */
export const STALL_SESSIONS = 3;

/**
 * A lift is stalled when its last STALL_SESSIONS exposures never beat the best
 * estimated 1RM from the first of them. Returns the reason, or null.
 */
export function isStalled(exps: Exposure[], n = STALL_SESSIONS): string | null {
  const recent = exps.filter(e => e.best != null).slice(-n);
  if (recent.length < n) return null;
  const base = recent[0].best!;
  if (recent.slice(1).some(e => e.best! > base)) return null;
  return `No progress for ${n} sessions in a row (best estimated max ${base})`;
}

/**
 * After a session, suggest a one-week deload for stalled lifts:
 * about 10% lighter and one less set next week. The coach approves it like anything else.
 */
export function stallSuggestions(
  session: Session, workout: Workout, all: Workout[], history: Session[], s: ClientSettings,
  skip: Set<string> = new Set(), now = new Date().toISOString(),
): Suggestion[] {
  const nxt = nextWorkout(all, workout);
  if (!nxt) return [];
  const sessions = [...history.filter(h => h.id !== session.id), session];
  const patches: Patch[] = [];
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const rx of allItems(session.blocks)) {
    if (rx.warmup || rx.locked || seen.has(rx.name) || skip.has(rx.id)) continue;
    seen.add(rx.name);
    const why = isStalled(exposures(rx.name, sessions, all));
    if (!why) continue;
    const target = findRx(nxt, rx.name, rx.id);
    if (!target || target.locked) continue;
    const used = Math.max(0, ...(session.logs[rx.id] || []).filter(isWorking).map(l => l?.weight ?? 0));
    if (used > 0) {
      const step = stepFor(target, s);
      let to = roundTo(used * 0.9, step);
      if (to >= used && step) to = used - step; // big jumps (kettlebells): at least one step down
      if (to > 0 && to < used) patches.push({ type: "load", workoutId: nxt.id, rxId: target.id, from: target.load, to });
    }
    if (target.sets > 2) patches.push({ type: "sets", workoutId: nxt.id, rxId: target.id, from: target.sets, to: target.sets - 1 });
    lines.push(`${rx.name}: ${why}`);
  }
  if (!patches.length) return [];
  return [{
    id: uid(), clientId: session.clientId, createdAt: now, kind: "deload",
    summary: `Deload week ${nxt.week}: ${lines.length} stalled lift${lines.length > 1 ? "s" : ""}`,
    reason: lines.join("\n") + "\nOne lighter week (about 10% less, 1 less set), then build back up.",
    patches, status: "pending",
  }];
}

/* ---------- 9. Runs and other cardio ---------- */

/** "30 min", "45s", "1:05:00" from seconds */
export function fmtDur(sec: number): string {
  if (sec < 120) return `${Math.round(sec)}s`;
  const m = Math.round(sec / 60);
  return m >= 90 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** Clock time for logs: 1:23:45 or 23:45 */
export function fmtClock(sec?: number): string {
  if (sec == null) return "";
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** Read what a person types for time: "32" (minutes), "32:30", "1:05:00", "90s" */
export function parseClock(t: string): number | undefined {
  const v = t.trim();
  if (!v) return undefined;
  if (/^\d+(\.\d+)?s$/.test(v)) return Number(v.slice(0, -1));
  const parts = v.split(":").map(Number);
  if (parts.some(n => !Number.isFinite(n))) return undefined;
  if (parts.length === 1) return Math.round(parts[0] * 60);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

/** Pace per km or mile, e.g. "5:42 /km" */
export function pace(sec?: number, dist?: number, units: "kg" | "lb" = "kg"): string | null {
  if (!sec || !dist) return null;
  return `${fmtClock(sec / dist)} /${units === "kg" ? "km" : "mi"}`;
}

/**
 * Runs progress on their own track, separate from the weights.
 * - Felt easy (effort at or under target) and the full time/reps were done, and next week isn't already longer:
 *   about 10% more time (max +5 min), or one more interval.
 * - Felt much harder than planned (2+ over target), and next week asks for more: keep this week's amount instead.
 * Nothing changes until the coach approves it.
 */
export function cardioSuggestions(session: Session, workout: Workout, all: Workout[], now = new Date().toISOString()): Suggestion[] {
  const nxt = nextWorkout(all, workout);
  if (!nxt) return [];
  const patches: Patch[] = [];
  const lines: string[] = [];
  for (const rx of allItems(session.blocks)) {
    if (rx.kind !== "cardio" || rx.locked) continue;
    const logs = (session.logs[rx.id] || []).filter(l => l && isWorking(l) && (l.sec != null || l.rpe != null || l.dist != null));
    if (!logs.length) continue;
    const target = findRx(nxt, rx.name, rx.id);
    if (!target || target.locked || target.kind !== "cardio") continue;
    const want = rx.rpe ?? 4;
    const effort = Math.max(...logs.map(l => l.rpe ?? want));
    const isIntervals = rx.sets > 1;
    const did = isIntervals ? logs.length >= rx.sets : (rx.targetSec ? (logs[0].sec ?? 0) >= rx.targetSec * 0.95 : true);
    const p: Patch = { type: "cardio", workoutId: nxt.id, rxId: target.id };
    if (effort >= want + 2) {
      if (isIntervals && target.sets > rx.sets) { p.fromSets = target.sets; p.toSets = rx.sets; }
      else if (!isIntervals && target.targetSec && rx.targetSec && target.targetSec > rx.targetSec) { p.fromSec = target.targetSec; p.toSec = rx.targetSec; }
      else continue;
      lines.push(`${rx.name}: effort ${effort} (planned ${want}). Repeat this week's amount before adding more.`);
    } else if (effort <= want && did) {
      if (isIntervals && target.sets <= rx.sets && target.sets < 10) { p.fromSets = target.sets; p.toSets = target.sets + 1; }
      else if (!isIntervals && target.targetSec && rx.targetSec && target.targetSec <= rx.targetSec) {
        p.fromSec = target.targetSec;
        p.toSec = Math.round(Math.min(target.targetSec * 1.1, target.targetSec + 300) / 60) * 60;
        if (p.toSec <= p.fromSec) continue;
      } else continue;
      lines.push(`${rx.name}: done at effort ${effort} (planned ${want}). Ready for a bit more.`);
    } else continue;
    patches.push(p);
  }
  if (!patches.length) return [];
  return [{
    id: uid(), clientId: session.clientId, createdAt: now, kind: "run",
    summary: `Runs for Week ${nxt.week}: ${patches.length} change${patches.length > 1 ? "s" : ""}`,
    reason: lines.join("\n"), patches, status: "pending",
  }];
}

/* ---------- 10. Life outside the program ---------- */

const LEGS: Muscle[] = ["quads", "hamstrings", "glutes", "calves", "adductors"];
const UPPER: Muscle[] = ["chest", "back", "shoulders", "biceps", "triceps"];
/** Which body parts an outside activity mostly loads. Pilates and yoga are treated as recovery. */
export const ACTIVITY_LOAD: Record<string, Muscle[]> = {
  "Run": LEGS, "Bike": LEGS, "Hike": LEGS, "Dance class": LEGS, "Team sport": LEGS,
  "Boxing": UPPER, "Rock climbing": UPPER, "Swimming": UPPER,
  "Kickboxing": [...LEGS, ...UPPER], "MMA": [...LEGS, ...UPPER],
};

/** A hard (intensity 3), 45+ minute activity yesterday that loads muscles today's workout trains. */
export function hardLoadYesterday(recent: Activity[], blocks: Block[], today = new Date()): { label: string; area: string; muscles: Set<Muscle> } | null {
  const y = new Date(today); y.setHours(0, 0, 0, 0); y.setDate(y.getDate() - 1);
  const yd = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
  const trained = new Set(allItems(blocks).filter(isTrainable).map(rx => rx.muscles[0]).filter(Boolean));
  for (const a of recent) {
    if (a.date !== yd || a.intensity < 3 || a.minutes < 45) continue;
    const hit = (ACTIVITY_LOAD[a.type] || []).filter(m => trained.has(m));
    if (!hit.length) continue;
    const legs = hit.some(m => LEGS.includes(m)), upper = hit.some(m => UPPER.includes(m));
    return { label: a.type.toLowerCase(), area: legs && upper ? "legs and upper body" : legs ? "legs" : "upper body", muscles: new Set(hit) };
  }
  return null;
}

/** What in a week says "recover", in plain words. */
export function recoverySignals(c: CheckIn | undefined, activities: Activity[]): string[] {
  const out: string[] = [];
  const a = c?.answers || {};
  if (a.sleep != null && a.sleep <= 2) out.push(`sleep ${a.sleep}/5`);
  if (a.stress != null && a.stress >= 4) out.push(`stress ${a.stress}/5`);
  if (a.recovery != null && a.recovery <= 2) out.push(`recovery ${a.recovery}/5`);
  if (a.energy != null && a.energy <= 2) out.push(`energy ${a.energy}/5`);
  const hard = activities.filter(x => x.intensity === 3);
  const mins = activities.reduce((n, x) => n + x.minutes, 0);
  if (hard.length >= 3) out.push(`${hard.length} hard sessions outside the gym`);
  else if (mins >= 300) out.push(`${Math.round(mins / 60)}h of activity outside the gym`);
  return out;
}

/**
 * Two or more recovery signals in a week → suggest a lighter next 7 days: about 10% less weight and
 * one less set on the main lifts. The coach approves it like any other change.
 */
export function recoverySuggestion(
  clientId: string, c: CheckIn | undefined, activities: Activity[], upcoming: Workout[], s: ClientSettings, now = new Date().toISOString(),
): Suggestion | null {
  const why = recoverySignals(c, activities);
  if (why.length < 2) return null;
  const patches: Patch[] = [];
  for (const w of upcoming) for (const rx of allItems(w.blocks)) {
    if (!isTrainable(rx) || rx.locked) continue;
    if (rx.load) {
      const step = stepFor(rx, s);
      let to = roundTo(rx.load * 0.9, step);
      if (to >= rx.load && step) to = rx.load - step;
      if (to > 0 && to < rx.load) patches.push({ type: "load", workoutId: w.id, rxId: rx.id, from: rx.load, to });
    }
    if (rx.sets > 2) patches.push({ type: "sets", workoutId: w.id, rxId: rx.id, from: rx.sets, to: rx.sets - 1 });
  }
  if (!patches.length) return null;
  return {
    id: uid(), clientId, createdAt: now, kind: "recovery",
    summary: `Lighter next ${upcoming.length === 1 ? "workout" : `${upcoming.length} workouts`}: ${why.slice(0, 2).join(", ")}`,
    reason: `This week: ${why.join(", ")}.\nAbout 10% lighter and 1 less set on the main lifts, then back to plan.`,
    patches, status: "pending",
  };
}
