import { describe, expect, it } from "vitest";
import { displayOrder, labels } from "./sets";
import { bestE1rm, cardioSuggestions, loadCall } from "./engine";
import type { ClientSettings, Rx, Session, Workout } from "./types";

const S: ClientSettings = { clientId: "c", painEnabled: false, painLimits: [], autoApplyToday: true, units: "kg", steps: {}, rules: "" };
const rx: Rx = { id: "sq", name: "Squat", muscles: ["quads"], equipment: "barbell", sets: 3, reps: "8-10", load: 60, rpe: 8 };

describe("set types", () => {
  it("orders warm-ups first and numbers working sets on their own", () => {
    const rows = displayOrder([{ i: 0 }, { i: 1 }, { i: 2, type: "drop" as const }, { i: 3, type: "warmup" as const }, { i: 4 }]);
    expect(rows.map(r => r.i)).toEqual([3, 0, 1, 2, 4]);
    expect(labels(rows)).toEqual(["W", "1", "2", "D", "3"]);
  });
  it("a warm-up with fewer reps doesn't block adding weight; a drop set doesn't count as the best set", () => {
    const logs = [{ weight: 40, reps: 5, type: "warmup" as const }, { weight: 60, reps: 10, rpe: 7 }, { weight: 60, reps: 10, rpe: 7 }, { weight: 60, reps: 10, rpe: 8 }];
    expect(loadCall(rx, logs, S).decision).toBe("up");
    expect(bestE1rm([{ weight: 60, reps: 5 }, { weight: 50, reps: 12, type: "drop" }])).toBe(70); // 60×5, not the 50×12 drop set
  });
  it("run warm-ups and cool-downs don't count as reps", () => {
    const run: Rx = { id: "r", name: "400 m Repeats", muscles: [], equipment: "other", sets: 2, reps: "400m", kind: "cardio", targetM: 400, rpe: 8 };
    const w1: Workout = { id: "w1", programId: "p", week: 1, day: 1, title: "Speed", minutes: 40, blocks: [{ title: "A", items: [run] }] };
    const w2: Workout = { ...w1, id: "w2", week: 2, blocks: [{ title: "A", items: [{ ...run, id: "r2" }] }] };
    const sess = (logs: Session["logs"]["r"]): Session => ({ id: "s", clientId: "c", workoutId: "w1", date: "2026-12-07", mode: "normal", blocks: w1.blocks, todayChanges: [], logs: { r: logs }, pain: [], done: true });
    // only one real rep done + a warm-up: not "every rep done", so no extra rep next week
    expect(cardioSuggestions(sess([{ sec: 600, rpe: 3, type: "warmup" }, { sec: 95, rpe: 7 }]), w1, [w1, w2])).toHaveLength(0);
    expect(cardioSuggestions(sess([{ sec: 600, rpe: 3, type: "warmup" }, { sec: 95, rpe: 7 }, { sec: 96, rpe: 8 }]), w1, [w1, w2])[0].patches[0]).toMatchObject({ toSets: 3 });
  });
});
