import { describe, expect, it } from "vitest";
import { COMEBACK_DAYS, planToday } from "./engine";
import { daysSinceLastWorkout } from "./actions";
import { checkinFlags, proteinGoal, weightFlat } from "./checkin";
import { bodySummary, liftProgress, rangeHeadline, strengthHeadline } from "./progress";
import type { CheckIn, ClientSettings, MobilityCheck, Rx, Session, Workout } from "./types";

const S: ClientSettings = { clientId: "c1", painEnabled: false, painLimits: [], autoApplyToday: true, units: "kg", steps: {}, rules: "" };
const rx = (o: Partial<Rx>): Rx => ({ id: o.id || o.name || "x", name: "Lift", muscles: ["quads"], equipment: "dumbbell", sets: 3, reps: "8-10", load: 20, rpe: 8, ...o });
const W = (week: number, items: Rx[], o: Partial<Workout> = {}): Workout => ({ id: "w" + week, programId: "p", week, day: 1, title: "Lower", minutes: 60, blocks: [{ title: "Main", items }], ...o });
const sess = (o: Partial<Session>): Session => ({ id: "s", clientId: "c1", workoutId: "w1", date: "2026-11-02", mode: "normal", blocks: [], todayChanges: [], logs: {}, pain: [], done: true, ...o });
const ci = (weekOf: string, answers: CheckIn["answers"]): CheckIn => ({ id: weekOf, clientId: "c1", weekOf, answers, status: "new", createdAt: weekOf + "T10:00:00Z" });


describe("comeback after 10+ days off", () => {
  const w = W(1, [rx({ id: "sq", load: 40, equipment: "barbell" }), rx({ id: "kb", load: 16, equipment: "kettlebell" }), rx({ id: "wu", name: "Couch stretch", warmup: true, load: undefined }), rx({ id: "lk", load: 30, locked: true })]);
  it("starts about 10% lighter, kettlebells at least one bell down, locked and warm-ups untouched", () => {
    const p = planToday(w, undefined, S, [], 12);
    const items = p.blocks[0].items;
    expect(items.find(i => i.id === "sq")!.load).toBe(35); // 36 rounds to the 2.5 kg step: 35
    expect(items.find(i => i.id === "kb")!.load).toBe(12);
    expect(items.find(i => i.id === "lk")!.load).toBe(30);
    expect(p.mode).toBe("light");
    expect(p.changes[0]).toMatch(/Back after 12 days/);
  });
  it("doesn't kick in under 10 days, and doesn't stack with a low-energy day", () => {
    expect(planToday(w, undefined, S, [], COMEBACK_DAYS - 1).changes).toEqual([]);
    const low = { sleep: 1, energy: 1, soreness: 5, minutes: 60, location: "gym" as const };
    const p = planToday(w, low, S, [], 14);
    expect(p.blocks[0].items.find(i => i.id === "sq")!.load).toBe(35); // not 10% off twice
    expect(p.changes.some(c => /Low-energy day: 1 less set, RPE 1 lower$/.test(c))).toBe(true);
  });
  it("counts days since the last finished workout", () => {
    const today = new Date(2026, 10, 30);
    expect(daysSinceLastWorkout([], undefined, today)).toBeUndefined();
    expect(daysSinceLastWorkout([sess({ date: "2026-11-15" }), sess({ date: "2026-11-18" }), sess({ date: "2026-11-28", done: false })], undefined, today)).toBe(12);
    expect(daysSinceLastWorkout([sess({ workoutId: "w9", date: "2026-11-29" })], "w9", today)).toBeUndefined(); // reopening today's workout
  });
});

describe("protein and flat weight", () => {
  it("flags 2 or fewer protein days", () => {
    expect(checkinFlags({ proteinDays: 2 })).toContain("Protein 2/7 days");
    expect(checkinFlags({ proteinDays: 5 })).toEqual([]);
  });
  const hist = [ci("2026-11-01", { weight: 80.2 }), ci("2026-11-08", { weight: 80.0 }), ci("2026-11-15", { weight: 80.4 }), ci("2026-11-22", { weight: 80.1 })];
  it("flags weight flat for 3 weeks only for a lose or gain goal", () => {
    expect(weightFlat(hist, "2026-11-22", "kg")).toBeNull(); // no weight goal: no flag
    expect(weightFlat(hist, "2026-11-22", "kg", "lose")).toBe("Weight flat 3 weeks (goal: lose)");
    expect(weightFlat(hist, "2026-11-22", "kg", "maintain")).toBeNull();
    expect(checkinFlags(hist[3].answers, hist[2].answers, { history: hist, weekOf: "2026-11-22", units: "kg", goal: "gain" })).toContain("Weight flat 3 weeks (goal: gain)");
  });
  it("needs 4 weekly weigh-ins within ½ kg (1 lb)", () => {
    expect(weightFlat(hist.slice(1), "2026-11-22", "kg", "lose")).toBeNull();
    const moving = [...hist.slice(0, 3), ci("2026-11-22", { weight: 79.4 })];
    expect(weightFlat(moving, "2026-11-22", "kg", "lose")).toBeNull();
    const lb = [ci("2026-11-01", { weight: 180 }), ci("2026-11-08", { weight: 180.8 }), ci("2026-11-15", { weight: 180.4 }), ci("2026-11-22", { weight: 180.6 })];
    expect(weightFlat(lb, "2026-11-22", "lb", "gain")).toBe("Weight flat 3 weeks (goal: gain)");
    const gappy = [ci("2026-08-01", { weight: 80 }), ...hist.slice(1)];
    expect(weightFlat(gappy, "2026-11-22", "kg", "lose")).toBeNull(); // an old weigh-in isn't 3 weeks of data
  });
  it("gives every client a daily protein goal: the coach's, or about 0.8 g per lb", () => {
    expect(proteinGoal({ units: "kg", proteinTarget: 160 }, hist)).toEqual({ grams: 160, auto: false });
    expect(proteinGoal({ units: "kg" }, hist)).toEqual({ grams: 145, auto: true }); // 80.1 kg × 1.8 = 144 → 145
    expect(proteinGoal({ units: "lb" }, [ci("2026-11-22", { weight: 180 })])).toEqual({ grams: 145, auto: true });
    expect(proteinGoal({ units: "kg" }, [])).toBeUndefined();
  });
});

describe("progress lanes", () => {
  it("strength: average change in estimated max", () => {
    const ws = [W(1, [rx({ id: "a", name: "Squat" })]), W(2, [rx({ id: "b", name: "Squat" })], { id: "w2" })];
    const ss = [sess({ id: "1", workoutId: "w1", blocks: ws[0].blocks, logs: { a: [{ weight: 100, reps: 5 }] } }),
      sess({ id: "2", workoutId: "w2", date: "2026-11-09", blocks: ws[1].blocks, logs: { b: [{ weight: 110, reps: 5 }] } })];
    const lifts = liftProgress(ss, ws);
    expect(lifts[0]).toMatchObject({ name: "Squat", pct: 10, best: 128.3 });
    expect(strengthHeadline(lifts)).toEqual({ value: "+10%", caption: "est. max, 1 lift" });
    expect(strengthHeadline([]).value).toBe("–");
  });
  it("range: results better since the first check", () => {
    const m = (id: string, date: string, results: MobilityCheck["results"]): MobilityCheck => ({ id, clientId: "c1", date, results, createdAt: date });
    expect(rangeHeadline([]).value).toBe("Not yet");
    expect(rangeHeadline([m("a", "2026-09-01", { toeTouch: 1 })]).value).toBe("Baseline");
    expect(rangeHeadline([m("a", "2026-09-01", { toeTouch: 1, sitRise: 7 }), m("b", "2026-11-01", { toeTouch: 2, sitRise: 8 })]).value).toBe("2 better");
  });
  it("body: weight change and 4-week habit averages", () => {
    const b = bodySummary([ci("2026-11-22", { weight: 79, proteinDays: 6, sleep: 4 }), ci("2026-11-01", { weight: 81, proteinDays: 3, sleep: 3 })]);
    expect(b).toMatchObject({ firstWeight: 81, lastWeight: 79, change: -2, since: "2026-11-01", proteinAvg: 4.5, proteinLast: 6, sleepAvg: 3.5 });
  });
});
