import { describe, expect, it } from "vitest";
import { dueFor, setsOf, type PhotoClient, type PhotoSet } from "./photos";

const c: PhotoClient = { id: "a", name: "Sam", post: "", archived: false };
const set = (date: string): PhotoSet => ({ id: date, clientId: "a", date, note: "" });

describe("progress photos", () => {
  it("counts 4 weeks from the newest set, whatever the first due date says", () => {
    const sets = setsOf([set("2026-10-26"), set("2026-11-23"), { ...set("2026-12-20"), clientId: "b" }], "a");
    expect(sets.map(s => s.date)).toEqual(["2026-11-23", "2026-10-26"]);
    expect(dueFor({ ...c, due: "2026-01-01" }, sets, "2026-12-20")).toMatchObject({ date: "2026-12-21", now: false, text: "In 1 day" });
    expect(dueFor(c, sets, "2026-12-21")).toMatchObject({ now: true, text: "Due today" });
    expect(dueFor(c, sets, "2026-12-23").text).toBe("Overdue 2 days");
  });
  it("before the first set, uses the date the coach picked", () => {
    expect(dueFor({ ...c, due: "2026-12-22" }, [], "2026-12-23").text).toBe("First set late 1 day");
    expect(dueFor(c, [], "2026-12-23")).toMatchObject({ now: false, text: "Not started" });
  });
});
