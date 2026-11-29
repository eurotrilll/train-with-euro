import { describe, expect, it } from "vitest";
import {
  applyPatch, cardioSuggestions, hardLoadYesterday, recoverySuggestion, e1rm, parseClock, planToday as plan2, exposures, isStalled, loadCall, painSwap, parseReps, planToday, sessionPRs, stallSuggestions,
  suggestionsFromSession, volumeDelta,
} from "./engine";
import type { ClientSettings, Rx, Session, Workout } from "./types";

const S: ClientSettings = {
  clientId: "c1", painEnabled: true, painLimits: [{ area: "knee", max: 3 }, { area: "shoulder", max: 2 }],
  autoApplyToday: true, units: "kg", steps: {}, rules: "",
};

const rx = (o: Partial<Rx>): Rx => ({
  id: o.id || o.name || "x", name: "Lift", muscles: ["quads"], equipment: "dumbbell",
  sets: 3, reps: "8-10", load: 20, rpe: 8, ...o,
});

const W = (week: number, items: Rx[], o: Partial<Workout> = {}): Workout => ({
  id: "w" + week, programId: "p", week, day: 1, title: "Lower", minutes: 60,
  blocks: [{ title: "Main", items }], ...o,
});

describe("parseReps", () => {
  it("reads ranges and single numbers", () => {
    expect(parseReps("8-10")).toEqual({ min: 8, max: 10 });
    expect(parseReps("12")).toEqual({ min: 12, max: 12 });
    expect(parseReps("30s")).toBeNull();
    expect(parseReps("AMRAP")).toBeNull();
  });
});

describe("planToday", () => {
  const w = W(1, [
    rx({ id: "sq", name: "Goblet squat", painAreas: ["knee"], swaps: ["Box squat"] }),
    rx({ id: "pr", name: "Incline press", muscles: ["chest"], painAreas: ["shoulder"] }),
    rx({ id: "cu", name: "Curl", muscles: ["biceps"], accessory: true, travelSwap: "Band curl" }),
    rx({ id: "wu", name: "Couch stretch", warmup: true, sets: 2, reps: "30s" }),
  ]);
  const fresh = { sleep: 4, energy: 4, soreness: 2, minutes: 60, location: "gym" as const };

  it("leaves a good day alone", () => {
    const t = planToday(w, fresh, S);
    expect(t.mode).toBe("normal");
    expect(t.changes).toEqual([]);
  });

  it("makes a low-energy day lighter but never touches warm-ups", () => {
    const t = planToday(w, { ...fresh, sleep: 1, energy: 2, soreness: 4 }, S);
    expect(t.mode).toBe("light");
    const items = t.blocks[0].items;
    expect(items.find(i => i.id === "sq")!.sets).toBe(2);
    expect(items.find(i => i.id === "sq")!.rpe).toBe(7);
    expect(items.find(i => i.id === "sq")!.load).toBe(17.5);
    expect(items.find(i => i.id === "wu")!.sets).toBe(2);
  });

  it("swaps or skips moves over the pain limit", () => {
    const t = planToday(w, { ...fresh, pain: [{ area: "knee", score: 5 }, { area: "shoulder", score: 4 }] }, S);
    const names = t.blocks[0].items.map(i => i.name);
    expect(names).toContain("Box squat");
    expect(names).not.toContain("Incline press");
  });

  it("keeps moves when pain is inside the limit", () => {
    const t = planToday(w, { ...fresh, pain: [{ area: "knee", score: 3 }] }, S);
    expect(t.blocks[0].items.map(i => i.name)).toContain("Goblet squat");
  });

  it("drops accessories when short on time", () => {
    const t = planToday(w, { ...fresh, minutes: 40 }, S);
    expect(t.mode).toBe("short");
    expect(t.blocks[0].items.map(i => i.name)).not.toContain("Curl");
  });

  it("uses travel versions away from the gym", () => {
    const t = planToday(w, { ...fresh, location: "hotel" }, S);
    expect(t.mode).toBe("travel");
    expect(t.blocks[0].items.map(i => i.name)).toContain("Band curl");
  });
});

describe("painSwap", () => {
  it("uses the client's limit per area", () => {
    const r = rx({ swaps: ["Floor press"] });
    expect(painSwap(r, "shoulder", 2, S).action).toBe("ok");
    expect(painSwap(r, "shoulder", 3, S)).toMatchObject({ action: "swap", to: "Floor press" });
    expect(painSwap(rx({}), "shoulder", 5, S).action).toBe("stop");
  });
});

describe("loadCall", () => {
  const r = rx({ sets: 3, reps: "8-10", rpe: 8, equipment: "dumbbell" });
  it("goes up one real jump when every set hits the top at target RPE", () => {
    const c = loadCall(r, [{ weight: 20, reps: 10, rpe: 7 }, { weight: 20, reps: 10, rpe: 8 }, { weight: 20, reps: 10, rpe: 8 }], S);
    expect(c).toMatchObject({ decision: "up", used: 20, next: 22.5 });
  });
  it("holds when reps are short", () => {
    expect(loadCall(r, [{ weight: 20, reps: 10, rpe: 8 }, { weight: 20, reps: 9, rpe: 8 }, { weight: 20, reps: 8, rpe: 9 }], S).decision).toBe("hold");
  });
  it("comes down after two failed sets", () => {
    const c = loadCall(r, [{ weight: 20, reps: 6, failed: true }, { weight: 20, reps: 5, failed: true }, { weight: 20, reps: 8 }], S);
    expect(c).toMatchObject({ decision: "down", next: 17.5 });
  });
  it("lets the weaker side set the weight", () => {
    const c = loadCall(rx({ sets: 1, reps: "6-8", rpe: 8 }), [
      { side: "L", weight: 12.5, reps: 8, rpe: 8 }, { side: "R", weight: 16, reps: 8, rpe: 7 },
    ], S);
    expect(c).toMatchObject({ decision: "up", used: 12.5, next: 15 });
  });
  it("counts a failed left + right on the same set as one failed set", () => {
    const r1 = rx({ sets: 3, reps: "8", rpe: 8, eachSide: true });
    const one = loadCall(r1, [
      { side: "L", weight: 20, reps: 6, failed: true }, { side: "R", weight: 20, reps: 6, failed: true },
      { side: "L", weight: 20, reps: 8, rpe: 8 }, { side: "R", weight: 20, reps: 8, rpe: 8 },
    ], S);
    expect(one.decision).not.toBe("down");
    const two = loadCall(r1, [
      { side: "L", weight: 20, reps: 6, failed: true }, { side: "R", weight: 20, reps: 8 },
      { side: "L", weight: 20, reps: 5, failed: true }, { side: "R", weight: 20, reps: 8 },
    ], S);
    expect(two.decision).toBe("down"); // the left side failed twice
  });

  it("never touches locked lifts", () => {
    expect(loadCall({ ...r, locked: true }, [{ weight: 20, reps: 10, rpe: 6 }], S).decision).toBe("none");
  });
});

describe("volumeDelta", () => {
  it("adds a set when it was too easy", () => {
    expect(volumeDelta({ muscle: "glutes", pump: 1, soreness: 0, workload: 0 }).delta).toBe(1);
  });
  it("removes a set when still sore or too much", () => {
    expect(volumeDelta({ muscle: "glutes", pump: 3, soreness: 3, workload: 2 }).delta).toBe(-1);
    expect(volumeDelta({ muscle: "glutes", pump: 2, soreness: 2, workload: 3 }).delta).toBe(-1);
    expect(volumeDelta({ muscle: "glutes", pump: 2, soreness: 1, workload: 1, jointPain: true }).delta).toBe(-1);
  });
  it("holds when on target", () => {
    expect(volumeDelta({ muscle: "glutes", pump: 2, soreness: 2, workload: 2 }).delta).toBe(0);
  });
});

describe("suggestionsFromSession → applyPatch", () => {
  const w1 = W(1, [rx({ id: "ht", name: "Hip thrust", muscles: ["glutes"], load: 80, reps: "8-10" }), rx({ id: "kb", name: "Kickback", muscles: ["glutes"], accessory: true, load: 10 })]);
  const w2 = W(2, [rx({ id: "ht2", name: "Hip thrust", muscles: ["glutes"], load: 80, reps: "8-10" }), rx({ id: "kb2", name: "Kickback", muscles: ["glutes"], accessory: true, load: 10 })]);
  const sess: Session = {
    id: "s1", clientId: "c1", workoutId: "w1", date: "2026-11-27", mode: "normal", blocks: w1.blocks, todayChanges: [],
    logs: { ht: [1, 2, 3].map(() => ({ weight: 80, reps: 10, rpe: 7 })) },
    pain: [], feedback: [{ muscle: "glutes", pump: 1, soreness: 0, workload: 1 }], done: true,
  };

  it("proposes next week's load and volume, and approval changes the program", () => {
    const sug = suggestionsFromSession(sess, w1, [w1, w2], S);
    const load = sug.find(x => x.kind === "load")!;
    const vol = sug.find(x => x.kind === "volume")!;
    expect(load.patches[0]).toMatchObject({ type: "load", workoutId: "w2", rxId: "ht2", from: 80, to: 82.5 });
    expect(vol.patches[0]).toMatchObject({ type: "sets", workoutId: "w2", rxId: "ht2", from: 3, to: 4 });
    let after = w2;
    for (const p of [...load.patches, ...vol.patches]) after = applyPatch(after, p);
    const ht = after.blocks[0].items.find(i => i.id === "ht2")!;
    expect(ht.load).toBe(82.5);
    expect(ht.sets).toBe(4);
    expect(w2.blocks[0].items[0].load).toBe(80); // original untouched
  });

  it("doesn't add weight after a lighter day", () => {
    const sug = suggestionsFromSession({ ...sess, mode: "light" }, w1, [w1, w2], S);
    expect(sug.find(x => x.kind === "load")).toBeUndefined();
    expect(sug.find(x => x.kind === "volume")).toBeDefined();
  });

  it("carries a pain swap forward as a suggestion", () => {
    const sug = suggestionsFromSession({ ...sess, feedback: [], logs: {}, pain: [{ rxId: "ht", area: "low back", score: 5, swappedTo: "Glute bridge" }] }, w1, [w1, w2], S);
    const sw = sug.find(x => x.kind === "swap")!;
    expect(sw.patches[0]).toMatchObject({ type: "swap", rxId: "ht2", to: "Glute bridge" });
  });

  it("does nothing when there is no next week", () => {
    expect(suggestionsFromSession(sess, w2, [w1, w2], S)).toEqual([]);
  });
});

describe("e1rm", () => {
  it("uses Epley up to 12 reps", () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(e1rm(100, 5)).toBe(116.7);
    expect(e1rm(100, 15)).toBeNull();
    expect(e1rm(undefined, 5)).toBeNull();
  });
});

describe("stalls and PRs", () => {
  const weeks = [1, 2, 3, 4].map(n => W(n, [rx({ id: "bp" + n, name: "Bench", muscles: ["chest"], load: 60, sets: 3, reps: "6-8" })]));
  const sess = (n: number, weight: number, reps: number): Session => ({
    id: "s" + n, clientId: "c1", workoutId: "w" + n, date: `2026-11-0${n}`, mode: "normal", blocks: weeks[n - 1].blocks,
    todayChanges: [], logs: { ["bp" + n]: [1, 2, 3].map(() => ({ weight, reps, rpe: 9 })) }, pain: [], done: true,
  });

  it("lines up exposures across weeks by name", () => {
    const ex = exposures("Bench", [sess(2, 60, 7), sess(1, 60, 6)], weeks);
    expect(ex.map(e => e.week)).toEqual([1, 2]);
    expect(ex[0].top).toBe(60);
  });

  it("calls a stall after 3 sessions with no new best", () => {
    const flat = exposures("Bench", [sess(1, 60, 7), sess(2, 60, 7), sess(3, 60, 6)], weeks);
    expect(isStalled(flat)).toMatch(/3 sessions/);
    const up = exposures("Bench", [sess(1, 60, 7), sess(2, 60, 7), sess(3, 60, 8)], weeks);
    expect(isStalled(up)).toBeNull();
    expect(isStalled(flat.slice(0, 2))).toBeNull();
  });

  it("suggests a lighter week with one less set for a stalled lift", () => {
    const hist = [sess(1, 60, 7), sess(2, 60, 7)];
    const out = stallSuggestions(sess(3, 60, 6), weeks[2], weeks, hist, S);
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe("deload");
    expect(out[0].patches).toEqual([
      { type: "load", workoutId: "w4", rxId: "bp4", from: 60, to: 55 },
      { type: "sets", workoutId: "w4", rxId: "bp4", from: 3, to: 2 },
    ]);
  });

  it("drops at least one real jump when 10% rounds back up", () => {
    const kb = weeks.map(w => ({ ...w, blocks: [{ ...w.blocks[0], items: w.blocks[0].items.map(i => ({ ...i, equipment: "kettlebell" as const, load: 16 })) }] }));
    const ks = (n: number): Session => ({ ...sess(n, 16, 8), blocks: kb[n - 1].blocks });
    const out = stallSuggestions(ks(3), kb[2], kb, [ks(1), ks(2)], S);
    expect(out[0].patches[0]).toMatchObject({ type: "load", from: 16, to: 12 });
  });

  it("leaves skipped and locked lifts alone", () => {
    const hist = [sess(1, 60, 7), sess(2, 60, 7)];
    expect(stallSuggestions(sess(3, 60, 6), weeks[2], weeks, hist, S, new Set(["bp3"]))).toEqual([]);
    const locked = weeks.map(w => ({ ...w, blocks: [{ ...w.blocks[0], items: w.blocks[0].items.map(i => ({ ...i, locked: true })) }] }));
    expect(stallSuggestions(sess(3, 60, 6), locked[2], locked, hist, S)).toEqual([]);
  });

  it("spots new PRs but not first-time baselines", () => {
    expect(sessionPRs(sess(1, 60, 7), [], weeks)).toEqual([]);
    expect(sessionPRs(sess(2, 62.5, 6), [sess(1, 60, 7)], weeks)).toEqual([{ name: "Bench", kind: "weight", value: 62.5, prev: 60 }]);
    expect(sessionPRs(sess(2, 60, 8), [sess(1, 60, 7)], weeks)[0]).toMatchObject({ kind: "e1rm", value: 76 });
    expect(sessionPRs(sess(2, 60, 6), [sess(1, 60, 7)], weeks)).toEqual([]);
  });
});

describe("runs", () => {
  it("reads typed times", () => {
    expect(parseClock("32")).toBe(1920);
    expect(parseClock("32:30")).toBe(1950);
    expect(parseClock("1:05:00")).toBe(3900);
    expect(parseClock("90s")).toBe(90);
    expect(parseClock("")).toBeUndefined();
  });

  const run = (id: string, o: Partial<Rx> = {}): Rx => rx({ id, name: "Easy Run (Zone 2)", kind: "cardio", muscles: [], equipment: "other", sets: 1, reps: "30 min", targetSec: 1800, rpe: 4, load: undefined, ...o });
  const rep = (id: string, sets: number): Rx => rx({ id, name: "400 m Repeats", kind: "cardio", muscles: [], equipment: "other", sets, reps: "400m", targetM: 400, rpe: 7.5, load: undefined });
  const wk = (n: number, items: Rx[]) => W(n, items, { title: "Run day" });
  const sess = (w: Workout, logs: Session["logs"]): Session => ({ id: "s", clientId: "c1", workoutId: w.id, date: "2026-12-01", mode: "normal", blocks: w.blocks, todayChanges: [], logs, pain: [], done: true });

  it("adds about 10% when an easy run felt easy and next week is the same", () => {
    const w1 = wk(1, [run("r1")]), w2 = wk(2, [run("r2")]);
    const out = cardioSuggestions(sess(w1, { r1: [{ sec: 1800, dist: 5, rpe: 3 }] }), w1, [w1, w2]);
    expect(out[0].kind).toBe("run");
    expect(out[0].patches[0]).toMatchObject({ type: "cardio", rxId: "r2", fromSec: 1800, toSec: 1980 });
    expect(applyPatch(w2, out[0].patches[0]).blocks[0].items[0]).toMatchObject({ targetSec: 1980, reps: "33 min" });
  });

  it("leaves it alone when the program already builds next week", () => {
    const w1 = wk(1, [run("r1")]), w2 = wk(2, [run("r2", { targetSec: 2100, reps: "35 min" })]);
    expect(cardioSuggestions(sess(w1, { r1: [{ sec: 1800, rpe: 3 }] }), w1, [w1, w2])).toEqual([]);
  });

  it("holds the build when the run felt much harder than planned", () => {
    const w1 = wk(1, [run("r1")]), w2 = wk(2, [run("r2", { targetSec: 2100, reps: "35 min" })]);
    const out = cardioSuggestions(sess(w1, { r1: [{ sec: 1800, rpe: 7 }] }), w1, [w1, w2]);
    expect(out[0].patches[0]).toMatchObject({ fromSec: 2100, toSec: 1800 });
  });

  it("adds an interval when every rep was done under the planned effort", () => {
    const w1 = wk(1, [rep("i1", 4)]), w2 = wk(2, [rep("i2", 4)]);
    const out = cardioSuggestions(sess(w1, { i1: [1, 2, 3, 4].map(() => ({ sec: 95, rpe: 7 })) }), w1, [w1, w2]);
    expect(out[0].patches[0]).toMatchObject({ fromSets: 4, toSets: 5 });
  });

  it("shortens runs on a low-energy day and keeps them out of the weight engine", () => {
    const w = wk(1, [run("r1", { targetSec: 2700, reps: "45 min" })]);
    const t = plan2(w, { sleep: 1, energy: 1, soreness: 4, minutes: 60, location: "gym" }, S);
    expect(t.blocks[0].items[0]).toMatchObject({ targetSec: 2160, reps: "36 min", rpe: 3 });
    expect(loadCall(run("r"), [{ sec: 1800, rpe: 3 }], S).decision).toBe("none");
  });
});

describe("life outside the program", () => {
  const legDay = W(1, [rx({ id: "sq", name: "Squat", muscles: ["quads"], sets: 4, rpe: 8 }), rx({ id: "bp", name: "Bench", muscles: ["chest"], sets: 4, rpe: 8 })]);
  const act = (type: string, intensity: 1 | 2 | 3, minutes: number, date: string) => ({ id: type + date, clientId: "c1", date, type, minutes, intensity });
  const today = new Date(2026, 11, 2); // Wed Dec 2

  it("eases only the body part a hard session yesterday hit", () => {
    const hit = hardLoadYesterday([act("Run", 3, 60, "2026-12-01")], legDay.blocks, today);
    expect(hit?.area).toBe("legs");
    expect(hardLoadYesterday([act("Run", 2, 60, "2026-12-01")], legDay.blocks, today)).toBeNull(); // moderate: fine
    expect(hardLoadYesterday([act("Run", 3, 30, "2026-12-01")], legDay.blocks, today)).toBeNull(); // short: fine
    expect(hardLoadYesterday([act("Yoga", 3, 90, "2026-12-01")], legDay.blocks, today)).toBeNull();
    expect(hardLoadYesterday([act("Run", 3, 60, "2026-11-29")], legDay.blocks, today)).toBeNull(); // not yesterday
  });

  it("does nothing to a workout without a check-in or a hard day", () => {
    const t = planToday(legDay, undefined, S, []);
    expect(t.changes).toEqual([]);
  });

  it("suggests a lighter week only when two or more things say so", () => {
    const ci = (a: object) => ({ id: "c", clientId: "c1", weekOf: "2026-11-29", answers: a, status: "new" as const, createdAt: "" });
    expect(recoverySuggestion("c1", ci({ sleep: 2, stress: 3 }), [], [legDay], S)).toBeNull();
    const sug = recoverySuggestion("c1", ci({ sleep: 2, stress: 4 }), [], [legDay], S)!;
    expect(sug.kind).toBe("recovery");
    expect(sug.summary).toMatch(/sleep 2\/5, stress 4\/5/);
    expect(sug.patches).toContainEqual({ type: "load", workoutId: "w1", rxId: "sq", from: 20, to: 17.5 });
    expect(sug.patches).toContainEqual({ type: "sets", workoutId: "w1", rxId: "sq", from: 4, to: 3 });
    const busy = [act("Boxing", 3, 60, "2026-11-24"), act("MMA", 3, 60, "2026-11-26"), act("Run", 3, 60, "2026-11-27")];
    expect(recoverySuggestion("c1", ci({ sleep: 2 }), busy, [legDay], S)?.reason).toMatch(/3 hard sessions/);
  });
});
