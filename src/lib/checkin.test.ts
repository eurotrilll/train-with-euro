import { describe, expect, it } from "vitest";
import { checkinFlags, checkinState, lastCheckinDay } from "./checkin";
import type { CheckIn, ClientSettings } from "./types";

const S: ClientSettings = { clientId: "c", painEnabled: false, painLimits: [], autoApplyToday: true, units: "kg", steps: {}, rules: "" };
const ci = (weekOf: string): CheckIn => ({ id: weekOf, clientId: "c", weekOf, answers: {}, status: "new", createdAt: weekOf });
// 2026-11-29 is a Sunday
const sun = new Date(2026, 10, 29), mon = new Date(2026, 10, 30), wed = new Date(2026, 11, 2), sat = new Date(2026, 10, 28);

describe("weekly check-in timing", () => {
  it("finds the last check-in day", () => {
    expect(lastCheckinDay(0, sun).getDate()).toBe(29);
    expect(lastCheckinDay(0, mon).getDate()).toBe(29);
    expect(lastCheckinDay(0, sat).getDate()).toBe(22);
    expect(lastCheckinDay(5, sun).getDate()).toBe(27); // Friday check-ins
  });
  it("pops up on the day, then a catch-up card for two days, then nothing", () => {
    expect(checkinState(S, [], sun)).toEqual({ weekOf: "2026-11-29", state: "popup" });
    expect(checkinState(S, [], mon).state).toBe("catchup");
    expect(checkinState(S, [], wed).state).toBe("none");
    expect(checkinState(S, [], sat).state).toBe("none");
  });
  it("stops once done, and respects the coach's settings", () => {
    expect(checkinState(S, [ci("2026-11-29")], sun).state).toBe("done");
    expect(checkinState(S, [ci("2026-11-22")], sun).state).toBe("popup");
    expect(checkinState({ ...S, checkinsOff: true }, [], sun).state).toBe("off");
    expect(checkinState({ ...S, checkinDay: 1 }, [], mon)).toEqual({ weekOf: "2026-11-30", state: "popup" });
  });
});

describe("check-in flags", () => {
  it("flags low scores and big drops from last week", () => {
    expect(checkinFlags({ sleep: 2, stress: 4, energy: 3 })).toEqual(["Poor sleep", "High stress"]);
    expect(checkinFlags({ energy: 3, stress: 2 }, { energy: 5, stress: 1 })).toEqual(["Energy down 2"]);
    expect(checkinFlags({ sleep: 4 }, { sleep: 4 })).toEqual([]);
  });
});
