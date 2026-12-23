import { describe, expect, it } from "vitest";
import { dataToBlob, dueFor, guessFolder, parseImport, setsOf, type PhotoClient, type PhotoSet } from "./photos";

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
  it("reads the photo page's file, dropping what isn't a photo", async () => {
    const jpg = "data:image/jpeg;base64,/9j/";
    const file = { type: "twe-progress-photos", clients: [
      { name: "Sam Lee", post: "no", sets: [{ date: "2026-11-23", photos: { front: jpg, side: "https://x.test/a.jpg" }, extra: [{ data: jpg, label: "Flexed" }] }, { date: "soon", photos: { front: jpg } }] },
      { name: "Kim", sets: [] },
    ] };
    expect(parseImport(JSON.stringify(file))).toEqual([{ name: "Sam Lee", post: "no", sets: [{ date: "2026-11-23", note: "", photos: { front: jpg }, extra: [{ data: jpg, label: "Flexed" }] }] }]);
    expect([...new Uint8Array(await dataToBlob(jpg).arrayBuffer())]).toEqual([0xff, 0xd8, 0xff]);
    expect(() => parseImport("{}")).toThrow("isn't a file from your photo page");
    expect(() => parseImport("nope")).toThrow("isn't a file from your photo page");
  });
  it("guesses a folder only when one fits", () => {
    const f = (...names: string[]) => names.map(name => ({ ...c, id: name, name }));
    expect(guessFolder("Samuel Lee", f("samuellee.fit", "Kim"))?.name).toBe("samuellee.fit");
    expect(guessFolder("Samuel", f("samuel", "samuel.b"))?.name).toBe("samuel");
    expect(guessFolder("Samuel Lee", f("samuel.a", "samuel.b"))).toBeUndefined();
    expect(guessFolder("Kim", f("kimberly"))).toBeUndefined(); // too short to be sure
  });
});
