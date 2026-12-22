import { describe, expect, it } from "vitest";
import { buildSnapshot, flagFor, leftToday, parseCalendar, parseRoster, pctDone } from "./relay";

// Same shape as Relay's answers, made-up people
const HEAD = `4 members match
Member limit: 4 of 15 active, 0 inactive, the count Billing shows, for the whole organization whatever the filters.
Activity Wed 2026-12-16..Tue 2026-12-22 (today Tue 2026-12-22): workouts dated in that window by status; last done = the planned day.
`;
const roster = (sam: string, kim = "0 scheduled, 0 done, 0 skipped, 0 missed") => `${HEAD}- Coach Demo [ath_00000001]: owner · Coach Demo - Program [prog_1a] · 4 scheduled, 1 done, 0 skipped, 3 missed · last done Thu 2026-12-17 · next Wed 2026-12-23 ATG Day [wkt_1a]
- Sam Lee [ath_00000002]: athlete, tags: 1:1, Range Over Ego · Sam · Chest, Back + Arms [prog_2a], Sam - Program [prog_2b] · ${sam} · last done Tue 2026-12-22 · next Thu 2026-12-24 Thursday · Squat, Hamstrings, Arms [wkt_2a]
- kim [ath_00000003]: athlete · ${kim} · no workout done yet · nothing scheduled ahead
- jo.x93 [ath_00000004]: athlete · Jo – Recomp (Home + Gym) [prog_4a] · 1 scheduled, 0 done, 0 skipped, 0 missed · last done Sat 2026-12-19 · next Tue 2026-12-22 Full Body [wkt_4a]`;

describe("Relay client list", () => {
  it("reads names, tags, programs, counts and what's next, dots and commas included", () => {
    const { rows, skipped } = parseRoster(roster("3 scheduled, 2 done, 0 skipped, 1 missed"));
    expect(skipped).toBe(0);
    expect(rows[0]).toMatchObject({ name: "Coach Demo", isCoach: true });
    expect(rows[1]).toEqual({
      id: "ath_00000002", name: "Sam Lee", isCoach: false, tags: ["1:1", "Range Over Ego"], programs: ["Sam · Chest, Back + Arms", "Sam - Program"],
      counts: { scheduled: 3, done: 2, skipped: 0, missed: 1 }, lastDone: "2026-12-22", next: { date: "2026-12-24", title: "Thursday · Squat, Hamstrings, Arms" },
    });
    expect(rows[2]).toMatchObject({ programs: [], tags: [], lastDone: undefined, next: undefined });
  });
  it("says so instead of dropping a client it can't read", () => {
    expect(() => parseRoster("Something new")).toThrow(/doesn't understand/);
    expect(parseRoster("0 members match").rows).toEqual([]);
    const broken = roster("3 workouts");
    expect(() => buildSnapshot("2026-12-22", "x", { today: broken, week: broken, month: broken })).toThrow(/1 client couldn't/);
  });
  it("puts the windows together and flags who needs a look", () => {
    const s = buildSnapshot("2026-12-22", "2026-12-22T15:00:00Z", {
      today: roster("1 scheduled, 1 done, 0 skipped, 0 missed"), week: roster("3 scheduled, 0 done, 0 skipped, 3 missed"), month: roster("10 scheduled, 7 done, 0 skipped, 3 missed"),
    });
    const [, sam, kim, jo] = s.athletes;
    expect(pctDone(sam.month)).toBe(70);
    expect(leftToday(sam)).toBe(0);
    expect(leftToday(jo)).toBe(1);
    expect(pctDone(jo.month)).toBeNull(); // still to do today isn't a miss
    expect(flagFor(sam)).toEqual({ level: "off", why: "Missed 3 this week" });
    expect(flagFor(kim)).toEqual({ level: "off", why: "Nothing scheduled" });
    expect(flagFor(jo).level).toBe("ok");
  });
});

it("reads a client's days with status and comments, without Relay's notes for AI assistants", () => {
  const w = parseCalendar(`Sam Lee [ath_00000002], tags: 1:1
fetched Tue 2026-12-22, range Tue 2026-12-15 → Tue 2026-12-29
notes: private note
2 workouts: 0 in past

Sam · Chest [prog_2a]

Mon 2026-12-21: Upper [wkt_0]
  W3 D7
  0/9 sets logged

Tue 2026-12-22: Chest A · Bench + Power [wkt_1]
  W4 D2
  completed, 28/31 sets logged, started 13:57, rpe 8/10, 48min, session load 384 AU, total load 1694kg
  comments (shortened):
    Tue 2026-12-22 athlete on Low-Incline DB Press (15°): (media attached, not visible to you; for a video, offer the coach 'the video link')
    Tue 2026-12-22 coach: Looks strong: keep it

  A. Form check [blk_1]

  Note [ent_1]: Video send-in: film your first set

Wed 2026-12-23: Easy Run [wkt_2]
  W4 D3
  4/9 sets logged

Questionnaires: none in range`);
  expect(w.map(x => [x.id, x.status])).toEqual([["wkt_0", "todo"], ["wkt_1", "done"], ["wkt_2", "started"]]);
  expect(w[1].title).toBe("Chest A · Bench + Power");
  expect(w[1].facts).toEqual(["28/31 sets logged", "rpe 8/10", "48min", "total load 1694kg"]);
  expect(w[1].comments).toEqual([
    { date: "2026-12-22", who: "athlete", on: "Low-Incline DB Press (15°)", text: "", media: true },
    { date: "2026-12-22", who: "coach", on: undefined, text: "Looks strong: keep it", media: false },
  ]);
});
