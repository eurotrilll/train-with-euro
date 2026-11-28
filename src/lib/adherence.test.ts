import { describe, expect, it } from "vitest";
import { adherence } from "./adherence";
import type { Program, Session, Workout } from "./types";

const P: Program = { id: "p", clientId: "c", title: "T", startDate: "2026-11-02", weeks: 4 };
const W = (week: number, day: number): Workout => ({ id: `w${week}-${day}`, programId: "p", week, day, title: "X", minutes: 45, blocks: [] });
const ws = [1, 2, 3, 4].flatMap(w => [W(w, 1), W(w, 3), W(w, 5)]);
const done = (id: string, date: string, extra: Partial<Session> = {}): Session => ({
  id: "s" + id, clientId: "c", workoutId: id, date, mode: "normal", blocks: [], todayChanges: [], logs: {}, pain: [], done: true, ...extra,
});
// Week 3 day 3 = 2026-11-18
const today = new Date(2026, 10, 18);

describe("adherence", () => {
  it("counts due, done and missed workouts", () => {
    const a = adherence(P, ws, [done("w1-1", "2026-11-02"), done("w1-3", "2026-11-04"), done("w2-1", "2026-11-09"), done("w3-1", "2026-11-16")], today);
    expect(a.due).toBe(8);       // w1 ×3, w2 ×3, w3 d1 + d3 (today)
    expect(a.done).toBe(4);
    expect(a.missed).toBe(3);    // w1-5, w2-3, w2-5 (today isn't missed yet)
    expect(a.missStreak).toBe(0);
    expect(a.weekTotal).toBe(3);
    expect(a.weekDone).toBe(1);
    expect(a.daysSince).toBe(2);
    expect(a.flag).toBe("watch");
    expect(a.today).toEqual({ id: "w3-3", title: "X", status: "todo" });
  });

  it("flags a client who has gone quiet", () => {
    const a = adherence(P, ws, [done("w1-1", "2026-11-02")], today);
    expect(a.missStreak).toBe(6);
    expect(a.flag).toBe("off");
  });

  it("reports recent pain", () => {
    const a = adherence(P, ws, [done("w3-1", "2026-11-16", { pain: [{ rxId: "x", area: "knee", score: 5 }] })], today);
    expect(a.pain).toEqual([{ area: "knee", score: 5, date: "2026-11-16" }]);
  });

  it("doesn't count workouts from before the program was added", () => {
    const a = adherence({ ...P, createdAt: "2026-11-16T15:00:00Z" }, ws, [], today);
    expect(a.missed).toBe(1);       // only w3-1 (Nov 16, the day it was added); w3-3 is today, weeks 1–2 aren't owed
    expect(a.missStreak).toBe(1);
    expect(a.due).toBe(2);
  });

  it("handles no program", () => {
    expect(adherence(undefined, [], [], today)).toMatchObject({ due: 0, pct: null, flag: "ok" });
  });
});
