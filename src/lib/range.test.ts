import { describe, expect, it } from "vitest";
import { applyPatch, describePatch, loadCall, sessionPRs, suggestionsFromSession } from "./engine";
import { OWN_IT_LADDER, checkState, compareChecks, fmtChange, fmtResult, fromCm, ladderFor, levelSuggestions, sitRiseScore, TESTS, toCm } from "./mobility";
import { balanceFor, countWeek, flagsFor, patternOf } from "./balance";
import type { ClientSettings, MobilityCheck, Program, Rx, Session, Workout } from "./types";

const S: ClientSettings = { clientId: "c1", painEnabled: false, painLimits: [], autoApplyToday: true, units: "kg", steps: {}, rules: "" };
const rx = (o: Partial<Rx>): Rx => ({ id: o.id || o.name || "x", name: "Lift", muscles: ["quads"], equipment: "dumbbell", sets: 3, reps: "8-10", load: 20, rpe: 8, ...o });
const W = (week: number, items: Rx[], o: Partial<Workout> = {}): Workout => ({ id: "w" + week, programId: "p", week, day: 1, title: "Lower", minutes: 60, blocks: [{ title: "Main", items }], ...o });
const sess = (o: Partial<Session>): Session => ({ id: "s1", clientId: "c1", workoutId: "w1", date: "2026-11-02", mode: "normal", blocks: [], todayChanges: [], logs: {}, pain: [], done: true, ...o });
const topSets = [{ weight: 20, reps: 10, rpe: 7 }, { weight: 20, reps: 10, rpe: 7 }, { weight: 20, reps: 10, rpe: 8 }];

describe("full range on every rep", () => {
  it("adds weight only when the range was full", () => {
    const r = rx({ id: "sq", name: "Goblet squat" });
    expect(loadCall(r, topSets, S).decision).toBe("up");
    expect(loadCall(r, topSets, S, "full").decision).toBe("up");
    const short = loadCall(r, topSets, S, "short");
    expect(short.decision).toBe("hold");
    expect(short.reason).toMatch(/full range/);
  });
  it("still lowers the weight when sets fail, whatever the range", () => {
    const r = rx({ id: "sq" });
    const failed = [{ weight: 20, reps: 5, failed: true }, { weight: 20, reps: 5, failed: true }, { weight: 20, reps: 6 }];
    expect(loadCall(r, failed, S, "short").decision).toBe("down");
  });
  it("files no weight increase for next week after a short-range session", () => {
    const r = rx({ id: "sq", name: "Goblet squat" });
    const all = [W(1, [r]), W(2, [rx({ id: "sq2", name: "Goblet squat" })])];
    const base = sess({ blocks: all[0].blocks, logs: { sq: topSets } });
    expect(suggestionsFromSession(base, all[0], all, S).filter(x => x.kind === "load")).toHaveLength(1);
    expect(suggestionsFromSession({ ...base, range: { sq: "short" } }, all[0], all, S).filter(x => x.kind === "load")).toHaveLength(0);
  });
  it("doesn't count a record set with the range cut short", () => {
    const r = rx({ id: "sq", name: "Goblet squat" });
    const ws = [W(1, [r]), W(2, [rx({ id: "sq2", name: "Goblet squat" })])];
    const old = sess({ id: "a", workoutId: "w1", blocks: ws[0].blocks, logs: { sq: [{ weight: 20, reps: 8 }] } });
    const now = sess({ id: "b", workoutId: "w2", blocks: ws[1].blocks, logs: { sq2: [{ weight: 30, reps: 8 }] } });
    expect(sessionPRs(now, [old], ws)).toHaveLength(1);
    expect(sessionPRs({ ...now, range: { sq2: "short" } }, [old], ws)).toHaveLength(0);
  });
});

describe("mobility check", () => {
  const check = (date: string, results: MobilityCheck["results"]): MobilityCheck => ({ id: date, clientId: "c1", date, results, createdAt: date + "T08:00:00Z" });
  it("asks for a starting point, then every 8 weeks", () => {
    expect(checkState([], {}).state).toBe("baseline");
    expect(checkState([], { mobilityChecksOff: true }).state).toBe("off");
    const st = checkState([check("2026-10-01", {})], {}, new Date(2026, 10, 1));
    expect(st.state).toBe("ok");
    if (st.state === "ok") expect(st.next.getDate()).toBe(26); // Oct 1 + 56 days = Nov 26
    expect(checkState([check("2026-10-01", {})], {}, new Date(2026, 10, 26)).state).toBe("due");
  });
  it("scores sit to stand like the sitting-rising test", () => {
    expect(sitRiseScore(0, 0, false)).toBe(10);
    expect(sitRiseScore(1, 2, true)).toBe(6.5);
    expect(sitRiseScore(5, 5, true)).toBe(0);
  });
  it("shows lengths in the client's units and changes in words", () => {
    const ankle = TESTS.find(t => t.id === "ankle")!, toe = TESTS.find(t => t.id === "toeTouch")!;
    expect(toCm(4, "lb")).toBe(10.2);
    expect(fromCm(10.2, "lb")).toBe(4);
    expect(fmtResult(ankle, 9, "kg")).toBe("9 cm");
    expect(fmtResult(toe, 3, "kg")).toBe("Fingertips touch the floor");
    expect(fmtChange(ankle, 8, 10.5, "kg")).toEqual({ text: "+2.5 cm", dir: "up" });
    expect(fmtChange(toe, 1, 3, "kg")).toEqual({ text: "+2 levels", dir: "up" });
    expect(fmtChange(toe, 2, 2, "kg")?.dir).toBe("same");
  });
  it("counts better and worse results, each side on its own", () => {
    const a = check("2026-09-01", { "ankle.L": 8, "ankle.R": 9, toeTouch: 1, sitRise: 7 });
    const b = check("2026-11-01", { "ankle.L": 10, "ankle.R": 9, toeTouch: 2, sitRise: 6.5 });
    expect(compareChecks(a, b)).toEqual({ better: 2, worse: 1, same: 1 });
  });
});

describe("mobility ladders", () => {
  it("gives holds and stretches the Find it / Own it / Load it ladder, not drills", () => {
    expect(ladderFor(rx({ name: "Couch Stretch", warmup: true }))).toBe(OWN_IT_LADDER);
    expect(ladderFor(rx({ name: "Passive Hang", warmup: true }))).toBe(OWN_IT_LADDER);
    expect(ladderFor(rx({ name: "Pogo Hops", warmup: true }))).toBeNull();
    expect(ladderFor(rx({ name: "Copenhagen Plank", warmup: true }))).toBeNull();
    expect(ladderFor(rx({ name: "Couch Stretch" }))).toBeNull(); // a working set, not mobility
    expect(ladderFor(rx({ name: "Bear crawl", warmup: true, ladder: ["a", "b"] }))).toEqual(["a", "b"]);
  });
  const stretch = (id: string, level?: number) => rx({ id, name: "Couch Stretch", warmup: true, reps: "60s", level });
  const ws = [W(1, [stretch("c1")]), W(2, [stretch("c2")]), W(3, [stretch("c3")]), W(4, [stretch("c4", 2)])];
  const s1 = sess({ id: "a", workoutId: "w1", date: "2026-11-02", blocks: ws[0].blocks, feel: { c1: "easy" } });
  it("moves up a step after two easy sessions, for every later workout still on that step", () => {
    const s2 = sess({ id: "b", workoutId: "w2", date: "2026-11-09", blocks: ws[1].blocks, feel: { c2: "easy" } });
    const out = levelSuggestions(s2, ws[1], ws, [s1]);
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe("level");
    expect(out[0].summary).toMatch(/level 2 \(Own it\)/);
    expect(out[0].patches).toEqual([{ type: "level", workoutId: "w3", rxId: "c3", from: 0, to: 1 }]); // week 4 was already moved by hand
    const after = applyPatch(ws[2], out[0].patches[0]);
    expect(after.blocks[0].items[0].level).toBe(1);
    expect(describePatch(out[0].patches[0], ws[2])).toMatch(/level 1 → 2 \(Own it\)/);
  });
  it("needs two in a row, and steps back after two hard ones", () => {
    const right = sess({ id: "b", workoutId: "w2", blocks: ws[1].blocks, feel: { c2: "right" } });
    expect(levelSuggestions(right, ws[1], ws, [s1])).toHaveLength(0);
    const up = [W(1, [stretch("c1", 1)]), W(2, [stretch("c2", 1)]), W(3, [stretch("c3", 1)])];
    const h1 = sess({ id: "a", workoutId: "w1", date: "2026-11-02", blocks: up[0].blocks, feel: { c1: "hard" } });
    const h2 = sess({ id: "b", workoutId: "w2", date: "2026-11-09", blocks: up[1].blocks, feel: { c2: "hard" } });
    const out = levelSuggestions(h2, up[1], up, [h1]);
    expect(out[0].summary).toMatch(/back to level 1/);
    expect(out[0].patches[0]).toMatchObject({ from: 1, to: 0 });
  });
});

describe("balance check", () => {
  it("reads movement patterns from exercise names", () => {
    expect(patternOf("DB RDL")).toBe("hinge");
    expect(patternOf("Seated Leg Curl")).toBe("kneeFlexion");
    expect(patternOf("DB Biceps Curl")).toBe("arms");
    expect(patternOf("Reverse Pec Deck")).toBe("horizontalPull");
    expect(patternOf("Pike Push-Up")).toBe("verticalPush");
    expect(patternOf("Inverted Crunch (Decline Bench)")).toBe("core");
    expect(patternOf("DB Triceps Kickback")).toBe("arms");
    expect(patternOf("BW Box Jump")).toBe("power");
  });
  it("flags what's light and says what to add", () => {
    const week = [W(1, [
      rx({ name: "Goblet Squat", sets: 4 }), rx({ name: "Leg Press", sets: 3 }), rx({ name: "DB RDL", sets: 3 }),
      rx({ name: "DB Bench Press", sets: 4 }), rx({ name: "Seated DB Shoulder Press", sets: 3 }), rx({ name: "DB One-Arm Row", sets: 3 }),
      rx({ name: "Couch Stretch", warmup: true }),
    ])];
    const c = countWeek(week);
    expect(c).toMatchObject({ push: 7, pull: 3, quads: 7, posterior: 3, curls: 0, singleLeg: 0, total: 20 });
    const keys = flagsFor(c).map(f => f.key);
    expect(keys).toEqual(["hams", "curls", "pull", "single", "side", "rotation"]);
  });
  it("calls a balanced week balanced", () => {
    const week = [W(1, [
      rx({ name: "DB RFE Split Squat", sets: 3 }), rx({ name: "DB RDL", sets: 3 }), rx({ name: "Seated Leg Curl", sets: 2 }),
      rx({ name: "Push-up", sets: 3 }), rx({ name: "DB One-Arm Row", sets: 3 }), rx({ name: "KB Goblet Cossack Squat", sets: 2 }),
      rx({ name: "Band Standing Pallof Press", sets: 2 }),
    ])];
    expect(flagsFor(countWeek(week))).toEqual([]);
  });
  it("looks at the program's current week", () => {
    const p: Program = { id: "p", clientId: "c1", title: "T", startDate: "2026-11-02", weeks: 2 };
    const ws = [W(1, [rx({ name: "DB RDL", sets: 3 })]), W(2, [rx({ name: "Goblet Squat", sets: 3 })], { id: "w2b" })];
    expect(balanceFor(p, ws, new Date(2026, 10, 3))?.week).toBe(1);
    expect(balanceFor(p, ws, new Date(2026, 10, 10))?.week).toBe(2);
    expect(balanceFor(p, ws, new Date(2027, 0, 1))?.week).toBe(2);
    expect(balanceFor(undefined, ws)).toBeNull();
  });
});
