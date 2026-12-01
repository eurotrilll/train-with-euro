import { describe, expect, it } from "vitest";
import { carryOver } from "./carry";
import type { Program, Rx, Session, Workout } from "./types";

const rx = (name: string): Rx => ({ id: name, name, muscles: [], equipment: "other", sets: 3, reps: "8" });
const W = (id: string, programId: string, week: number, day: number, title: string, items: string[]): Workout => ({ id, programId, week, day, title, minutes: 60, blocks: [{ title: "A", items: items.map(rx) }] });
const S = (id: string, workoutId: string, date: string, blocks: Workout["blocks"], done = true): Session => ({ id, clientId: "c", workoutId, date, mode: "normal", blocks, todayChanges: [], logs: { x: [{ reps: 8, weight: 20 }] }, pain: [], done });

describe("carrying logged workouts into a new program", () => {
  // new program starts Fri Nov 27: W1 D4 = Mon Nov 30 has two workouts
  const prog: Program = { id: "new", clientId: "c", title: "Jersey", startDate: "2026-11-27", weeks: 8 };
  const oldUpper = W("o1", "old", 3, 2, "Upper Push", ["DB Incline Bench Press", "Dips"]);
  const oldSpeed = W("o2", "old", 3, 3, "Sprint day", ["400 m Repeats"]);
  const oldEarly = W("o3", "old", 2, 1, "Lower", ["Squat"]);
  const speed = W("n1", "new", 1, 4, "Speed and Change of Direction", ["Easy Run (Zone 2)", "400 m Repeats", "5-10-5 Shuttle"]);
  const upper = W("n2", "new", 1, 4, "Upper Strength", ["DB Incline Bench Press", "Dips", "Pull-up (Over)"]);
  const tue = W("n3", "new", 1, 5, "Power and Lower Strength 2", ["KB Swing"]);
  const all = [oldUpper, oldSpeed, oldEarly, speed, upper, tue];

  it("moves each logged workout onto the same day's best match", () => {
    const sessions = [S("s1", "o1", "2026-11-30", oldUpper.blocks), S("s2", "o2", "2026-11-30", oldSpeed.blocks)];
    expect(carryOver(prog, all, all, sessions).map(m => [m.sessionId, m.toWorkoutId])).toEqual([["s1", "n2"], ["s2", "n1"]]);
  });
  it("leaves alone what's before the program, not logged, or already done on the new day", () => {
    const sessions = [
      S("before", "o3", "2026-11-20", oldEarly.blocks),
      { ...S("empty", "o1", "2026-11-30", oldUpper.blocks, false), logs: {} },
      S("s1", "o1", "2026-11-30", oldUpper.blocks), S("already", "n2", "2026-11-30", upper.blocks),
    ];
    expect(carryOver(prog, all, all, sessions)).toEqual([{ sessionId: "s1", toWorkoutId: "n1", from: "Upper Push", to: "Speed and Change of Direction", date: "2026-11-30" }]);
  });
});
