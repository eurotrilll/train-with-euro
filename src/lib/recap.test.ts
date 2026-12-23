import { describe, expect, it } from "vitest";
import { checkinDefaults, recap } from "./recap";
import type { Session } from "./types";

const rx = (id: string, reps: string, extra = {}) => ({ id, name: id, muscles: [], equipment: "dumbbell", sets: 3, reps, ...extra });
const base = (p: Partial<Session> = {}): Session => ({
  id: "s", clientId: "c", workoutId: "w", date: "2026-12-22", mode: "normal", todayChanges: [], pain: [], done: true,
  blocks: [{ title: "A", items: [rx("press", "8-10"), rx("split", "8", { eachSide: true }), rx("hold", "30s"), rx("run", "10 min", { kind: "cardio" })] }] as any,
  logs: {
    press: [{ weight: 20, reps: 10, done: true }, { weight: 20, reps: 8, done: true }, { weight: 20, reps: 8, done: false }],
    split: [{ weight: 10, reps: 8, side: "L", done: true }, { weight: 10, reps: 8, side: "R", done: true }],
    hold: [{ weight: 16, reps: 30, done: true }],
    run: [{ sec: 600 }],
  }, ...p,
});

describe("recap", () => {
  it("adds up ticked sets only, both sides, and leaves holds and runs out of weight moved", () => {
    expect(recap(base())).toEqual({ sets: 6, lifted: 520, minutes: undefined });
  });
  it("shows time only when it makes sense", () => {
    expect(recap(base({ startedAt: "2026-12-22T10:00:00Z", finishedAt: "2026-12-22T10:52:00Z" })).minutes).toBe(52);
    expect(recap(base({ startedAt: "2026-12-22T10:00:00Z", finishedAt: "2026-12-23T09:00:00Z" })).minutes).toBeUndefined();
  });
});

describe("checkinDefaults", () => {
  const tired = base({ workoutId: "old", readiness: { sleep: 1, energy: 2, soreness: 4, minutes: 20, location: "home", pain: [{ area: "knee", score: 6 }] } });
  it("carries recent answers, but never pain or a short day", () => {
    const d = checkinDefaults([tired], "w", 55, "2026-12-24");
    expect(d.from).toBe("2026-12-22");
    expect(d.readiness).toEqual({ sleep: 1, energy: 2, soreness: 4, minutes: 55, location: "home", pain: [] });
  });
  it("forgets how they felt after a few days, but keeps the place", () => {
    const d = checkinDefaults([tired], "w", 55, "2026-12-30");
    expect(d.from).toBeUndefined();
    expect(d.readiness).toMatchObject({ sleep: 3, energy: 3, soreness: 2, location: "home" });
  });
});
