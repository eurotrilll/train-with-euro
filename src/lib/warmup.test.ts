import { describe, expect, it } from "vitest";
import { WARMUP, warmupMinutes, warmupStreak } from "./warmup";

describe("daily warm-up", () => {
  it("has 10 moves in order, each with its own slice of the video", () => {
    expect(WARMUP.moves.map(m => m.name)).toEqual(["Lil Jumps", "Lil Twist Jumps", "Around the World", "Spinal Waves", "Ballerina Squat", "Chop Lunges", "Shinbox to Hip Extension", "Butterfly Openers", "Dynamic Horse Stance", "Somatic Taps"]);
    for (let i = 0; i < WARMUP.moves.length; i++) {
      const m = WARMUP.moves[i];
      expect(m.end).toBeGreaterThan(m.start);
      if (i) expect(m.start).toBeGreaterThanOrEqual(WARMUP.moves[i - 1].end);
      expect(m.end).toBeLessThanOrEqual(61.2);
    }
    expect(warmupMinutes()).toBe(5);
  });
  it("counts a streak of days in a row", () => {
    const now = new Date(2026, 11, 3, 9);
    expect(warmupStreak(["2026-12-01", "2026-12-02", "2026-12-03"], now)).toBe(3);
    expect(warmupStreak(["2026-12-01", "2026-12-02"], now)).toBe(2); // not done yet today: still counts
    expect(warmupStreak(["2026-11-29", "2026-12-02"], now)).toBe(1);
    expect(warmupStreak([], now)).toBe(0);
  });
});
