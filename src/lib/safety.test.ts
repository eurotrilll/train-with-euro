import { afterEach, describe, expect, it, vi } from "vitest";
import { _resetReports, ignorable, report } from "./errors";
import { exportFileName } from "./export";
import { deviceName, groupProblems } from "../ui/coach/Problems";
import { store } from "./store";
import type { AppError } from "./types";

describe("crash reports", () => {
  afterEach(() => { vi.restoreAllMocks(); _resetReports(); });
  it("skips noise: no signal, browser extensions, a harmless browser warning", () => {
    expect(ignorable("Failed to fetch")).toBe(true);
    expect(ignorable("ResizeObserver loop limit exceeded")).toBe(true);
    expect(ignorable("x is undefined", "at foo (chrome-extension://abc/script.js:1:1)")).toBe(true);
    expect(ignorable("Cannot read properties of undefined (reading 'sets')")).toBe(false);
  });
  it("sends each problem once per visit, with where it happened", () => {
    const spy = vi.spyOn(store, "reportError").mockResolvedValue();
    vi.stubGlobal("location", { pathname: "/w/123", search: "" });
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1", onLine: true });
    report(new Error("boom"));
    report(new Error("boom"));
    report(new Error("boom"), "Screen crashed");
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0][0]).toMatchObject({ message: "boom", page: "/w/123" });
    expect(spy.mock.calls[1][0].message).toBe("Screen crashed: boom");
    vi.unstubAllGlobals();
  });
  it("names the phone and groups the same problem", () => {
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile Safari/604.1")).toBe("iPhone · Safari");
    expect(deviceName("Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36")).toBe("Android · Chrome");
    const e = (id: string, message: string, at: string, userId?: string): AppError => ({ id, message, at, userId });
    const g = groupProblems([e("1", "A", "2026-11-29T10:00:00Z", "u1"), e("2", "B", "2026-11-30T09:00:00Z", "u2"), e("3", "A", "2026-11-30T10:00:00Z", "u2")], id => id || "?");
    expect(g.map(x => [x.message, x.items.length, x.people.join("+")])).toEqual([["A", 2, "u1+u2"], ["B", 1, "u2"]]);
  });
});

describe("data export", () => {
  it("names the file after the client and the date", () => {
    expect(exportFileName("Alex Smith")).toMatch(/^Train With Euro - Alex Smith - \d{4}-\d{2}-\d{2}\.json$/);
    expect(exportFileName("../../etc")).not.toContain("/"); // no folders in a file name
  });
});
