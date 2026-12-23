import { describe, expect, it } from "vitest";
import { dayKey, shouldOpen } from "./opening";

const first = { path: "/", search: "", lastSeen: null, today: "2026-12-23", reducedMotion: false };

describe("opening animation", () => {
  it("plays on the first open of the day, then not again until tomorrow", () => {
    expect(shouldOpen(first)).toBe(true);
    expect(shouldOpen({ ...first, lastSeen: "2026-12-23" })).toBe(false);
    expect(shouldOpen({ ...first, lastSeen: "2026-12-22" })).toBe(true);
  });
  it("plays for a new client on their invite link", () => {
    expect(shouldOpen({ ...first, path: "/join", search: "?code=ABC" })).toBe(true);
  });
  it("stays out of the way when a link or notification opens a screen", () => {
    expect(shouldOpen({ ...first, path: "/w/123" })).toBe(false);
  });
  it("never plays for people who turned motion off", () => {
    expect(shouldOpen({ ...first, search: "?intro", reducedMotion: true })).toBe(false);
  });
  it("can be replayed with ?intro", () => {
    expect(shouldOpen({ ...first, search: "?intro", lastSeen: "2026-12-23" })).toBe(true);
  });
  it("uses the device's own date", () => {
    expect(dayKey(new Date(2026, 11, 23, 23, 59))).toBe("2026-12-23");
  });
});
