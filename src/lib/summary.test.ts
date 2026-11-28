import { describe, expect, it } from "vitest";
import { equipmentLine, rxSummary, setLines, totals } from "./summary";
import type { Block, Rx } from "./types";

const rx = (o: Partial<Rx>): Rx => ({ id: "x", name: "X", muscles: [], equipment: "bodyweight", sets: 3, reps: "8", ...o });
const lower: Block[] = [
  { title: "Acceleration and Elasticity", items: [
    rx({ name: "Pogo Hops", warmup: true, sets: 1, reps: "3 × 20s" }), rx({ name: "A-Skip", warmup: true, sets: 1, reps: "2 × 20m" }),
    rx({ name: "Lateral Hop", warmup: true, sets: 1, reps: "4 × 4/side" }), rx({ name: "Broad Jump", warmup: true, sets: 1, reps: "3 × 3" }),
    rx({ name: "Sprint to Stop", warmup: true, sets: 1, reps: "4 × 10m" }),
  ] },
  { title: "Lower Strength", items: [
    rx({ name: "RFE", equipment: "dumbbell", sets: 4, reps: "8", load: 20, eachSide: true, rpe: 7 }), rx({ name: "Hip Thrust", equipment: "barbell", sets: 4, load: 175 }),
    rx({ name: "SL RDL", equipment: "kettlebell", sets: 3, load: 35 }), rx({ name: "Nordic", sets: 3, reps: "4" }),
    rx({ name: "Copenhagen", warmup: true, sets: 1, reps: "3 × 20s/side" }),
  ] },
];

describe("workout summary", () => {
  it("counts sets the way Relay does (10 exercises · 33 sets)", () => {
    expect(totals(lower)).toEqual({ exercises: 10, sets: 33 });
  });
  it("lists equipment in a fixed order", () => {
    expect(equipmentLine(lower)).toBe("Bodyweight, Dumbbell, Barbell, Kettlebell");
  });
  it("writes compact prescriptions", () => {
    expect(rxSummary(lower[0].items[0], "lb")).toBe("3×20s");
    expect(rxSummary(lower[1].items[0], "lb")).toBe("4×8/side @ 20 lb");
    expect(rxSummary(rx({ kind: "cardio", sets: 4, reps: "400m" }), "lb")).toBe("4×400m");
    expect(setLines(lower[1].items[0], "lb")[0]).toBe("Set 1  8 reps each side · 20 lb · RPE 7");
  });
});
