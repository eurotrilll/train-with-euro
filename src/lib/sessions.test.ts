import { describe, expect, it } from "vitest";
import { bookingKinds, bookingLinks, needsAttendance, nextBooking, sessionStats } from "./sessions";
import { adherence } from "./adherence";
import type { Booking } from "./types";

const b = (id: string, start: string, o: Partial<Booking> = {}): Booking => ({
  id, email: "j@x.com", name: "Jony", eventName: "In Person 1:1", startAt: start, endAt: new Date(new Date(start).getTime() + 3600e3).toISOString(),
  kind: "in_person", status: "booked", clientId: "jony", ...o,
});
const NOW = new Date("2026-11-30T15:00:00Z");

describe("sessions", () => {
  it("reads the In person / Virtual 1:1 tags", () => {
    expect(bookingKinds(["In person 1:1"])).toEqual({ inPerson: true, virtual: false });
    expect(bookingKinds(["in-person", "Virtual 1:1"])).toEqual({ inPerson: true, virtual: true });
    expect(bookingKinds(["Online"])).toEqual({ inPerson: false, virtual: false });
  });
  it("builds booking links with the client's name and email filled in", () => {
    const l = bookingLinks({ inPersonUrl: "https://calendly.com/euro/in-person", virtualUrl: "https://calendly.com/euro/virtual" }, ["Virtual 1:1"], { name: "Jony Ceesay", email: "j@x.com" });
    expect(l).toEqual([{ kind: "virtual", label: "Book a virtual session", url: "https://calendly.com/euro/virtual?name=Jony+Ceesay&email=j%40x.com" }]);
    expect(bookingLinks({}, ["In person 1:1"], {})).toEqual([]); // no link set yet
  });
  it("finds the next session, the ones to mark, and attendance", () => {
    const list = [
      b("past-done", "2026-11-20T23:00:00Z", { status: "attended" }), b("past-noshow", "2026-11-24T23:00:00Z", { status: "no_show" }),
      b("past-unmarked", "2026-11-27T23:00:00Z"), b("canceled", "2026-11-28T23:00:00Z", { status: "canceled" }),
      b("today-later", "2026-11-30T23:00:00Z"), b("next-week", "2026-12-07T23:00:00Z"),
    ];
    expect(nextBooking(list, NOW)?.id).toBe("today-later");
    expect(needsAttendance(list, NOW).map(x => x.id)).toEqual(["past-unmarked"]);
    expect(sessionStats(list, NOW)).toEqual({ due: 3, attended: 1, noShow: 1 });
  });
  it("counts attended sessions in adherence, even with no program", () => {
    const list = [b("a", "2026-11-20T23:00:00Z", { status: "attended" }), b("b", "2026-11-24T23:00:00Z", { status: "no_show" })];
    const a = adherence(undefined, [], [], NOW, list);
    expect(a).toMatchObject({ due: 2, done: 1, pct: 50 });
  });
});
