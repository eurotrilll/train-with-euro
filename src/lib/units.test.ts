import { describe, expect, it } from "vitest";
import { convertBlocks, convertLoad, convertSession } from "./units";
import type { Session } from "./types";
import { defaultStart } from "./library";

describe("kg ↔ lb", () => {
  it("rounds to weights a gym has", () => {
    expect(convertLoad(175, "lb", "kg", "barbell")).toBe(80);   // 79.4
    expect(convertLoad(60, "kg", "lb", "barbell")).toBe(130);   // 132.3
    expect(convertLoad(35, "lb", "kg", "dumbbell")).toBe(16);   // 15.9
    expect(convertLoad(15, "lb", "kg", "dumbbell")).toBe(7);    // 6.8
    expect(convertLoad(14, "kg", "lb", "dumbbell")).toBe(30);   // 30.9
    expect(convertLoad(4, "kg", "lb", "dumbbell")).toBe(10);    // 8.8 → nearest 2.5
  });
  it("snaps kettlebells to real bells", () => {
    expect(convertLoad(53, "lb", "kg", "kettlebell")).toBe(24);
    expect(convertLoad(35, "lb", "kg", "kettlebell")).toBe(16);
    expect(convertLoad(16, "kg", "lb", "kettlebell")).toBe(35);
    expect(convertLoad(24, "kg", "lb", "kettlebell")).toBe(53);
  });
  it("leaves same-unit, empty and bodyweight loads alone", () => {
    expect(convertLoad(100, "kg", "kg")).toBe(100);
    expect(convertLoad(0, "lb", "kg")).toBe(0);
    const b = convertBlocks([{ title: "A", items: [{ id: "1", name: "Push-up", muscles: [], equipment: "bodyweight", sets: 3, reps: "10" }] }], "lb", "kg");
    expect(b[0].items[0].load).toBeUndefined();
  });
  it("converts a session's logged weights, drop sets and run distances", () => {
    const s: Session = {
      id: "s", clientId: "c", workoutId: "w", date: "2026-11-02", mode: "normal", todayChanges: [], pain: [], done: true,
      blocks: [{ title: "A", items: [{ id: "ht", name: "BB Hip Thrust", muscles: [], equipment: "barbell", sets: 2, reps: "8", load: 175 },
        { id: "run", name: "Run", muscles: [], equipment: "other", sets: 1, reps: "30 min", kind: "cardio" }] }],
      logs: { ht: [{ weight: 175, reps: 8 }, { weight: 175, reps: 6, failed: true, drop: { weight: 135, reps: 6 } }], run: [{ sec: 1800, dist: 3.1 }] },
    };
    const out = convertSession(s, "lb", "kg");
    expect(out.blocks[0].items[0].load).toBe(80);
    expect(out.logs.ht[0].weight).toBe(80);
    expect(out.logs.ht[1].drop?.weight).toBe(60);
    expect(out.logs.run[0].dist).toBe(4.99);
    expect(s.logs.ht[0].weight).toBe(175); // original untouched
  });
});

describe("program start date", () => {
  const now = new Date("2026-11-30T10:00:00");
  it("keeps a recent program's own start (copied from Relay), otherwise next Monday", () => {
    expect(defaultStart({ startDate: "2026-11-27" }, now)).toBe("2026-11-27");
    expect(defaultStart({ startDate: "2026-12-14" }, now)).toBe("2026-12-14");
    expect(defaultStart({ startDate: "2025-01-06" }, now)).toBe("2026-11-30"); // an old template: next Monday (today is one)
    expect(defaultStart(undefined, now)).toBe("2026-11-30");
  });
});
