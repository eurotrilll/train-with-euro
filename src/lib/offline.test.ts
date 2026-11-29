import { beforeEach, describe, expect, it } from "vitest";
import { isNetworkError, withOffline } from "./offline";
import type { Store } from "./store";
import type { Session } from "./types";

// A pretend server we can unplug.
function fakeServer() {
  const db = { sessions: [] as Session[], logs: [] as string[], checkins: new Set<string>() };
  let up = true;
  const net = () => { if (!up) throw new TypeError("Failed to fetch"); };
  const inner = {
    mode: "cloud",
    me: async () => { net(); return { id: "c1", name: "Jony", role: "client" }; },
    listWorkouts: async () => { net(); return [{ id: "w1", title: "Lower" }]; },
    listSessions: async () => { net(); return JSON.parse(JSON.stringify(db.sessions)); },
    getSession: async (_c: string, w: string) => { net(); return db.sessions.find(s => s.workoutId === w) || null; },
    saveSession: async (s: Session) => { net(); db.sessions = [...db.sessions.filter(x => x.id !== s.id), s]; },
    addLog: async (e: { text: string }) => { net(); db.logs.push(e.text); },
    addCheckin: async (c: { id: string }) => { net(); if (db.checkins.has(c.id)) throw new Error("duplicate key value violates unique constraint"); db.checkins.add(c.id); },
    addSuggestions: async () => { net(); throw new Error("new row violates row-level security policy"); },
    signOut: async () => {},
  } as unknown as Store;
  return { db, inner, unplug: () => { up = false; }, plug: () => { up = true; } };
}

const sess = (reps: number): Session => ({ id: "s1", clientId: "c1", workoutId: "w1", date: "2026-11-30", mode: "normal", blocks: [], todayChanges: [], logs: { rx: [{ weight: 20, reps }] }, pain: [], done: false });

describe("works without signal", () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* node: no storage */ } });

  it("recognises 'no signal' errors from Chrome, Safari and Firefox", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true);
    expect(isNetworkError(new Error("NetworkError when attempting to fetch resource."))).toBe(true);
    expect(isNetworkError(new Error("new row violates row-level security policy"))).toBe(false);
  });

  it("keeps sets logged offline and sends the newest copy once back online", async () => {
    const f = fakeServer(); const s = withOffline(f.inner);
    await s.listSessions("c1"); // a good read while online
    f.unplug();
    await s.saveSession(sess(8));   // no error thrown: saved on the phone
    await s.saveSession(sess(9));   // replaces the waiting copy
    await s.addLog({ clientId: "c1", by: "client", text: "Finished Lower" });
    expect(s.syncState().pending).toBe(2);
    expect(f.db.sessions).toEqual([]);
    // reopening the workout offline shows what was logged
    expect((await s.getSession("c1", "w1"))?.logs.rx[0].reps).toBe(9);
    expect((await s.listSessions("c1")).map(x => x.logs.rx[0].reps)).toEqual([9]);
    // the app still opens: reads fall back to the last good answer
    f.plug();
    await s.sync();
    expect(s.syncState().pending).toBe(0);
    expect(f.db.sessions[0].logs.rx[0].reps).toBe(9);
    expect(f.db.logs).toEqual(["Finished Lower"]);
  });

  it("answers reads from memory offline, and still says so when it has never seen them", async () => {
    const f = fakeServer(); const s = withOffline(f.inner);
    const online = await s.listWorkouts("c1");
    f.unplug();
    expect(await s.listWorkouts("c1")).toEqual(online);
    await expect(s.listPrograms?.("c1")).rejects.toBeTruthy(); // never fetched: real error, not made-up data
  });

  it("doesn't make you wait on a weak signal when it already knows the answer", async () => {
    const f = fakeServer(); const s = withOffline(f.inner, { slowReadMs: 50 });
    const first = await s.listWorkouts("c1");
    (f.inner as any).listWorkouts = () => new Promise(() => {}); // the network never answers
    const t = Date.now();
    expect(await s.listWorkouts("c1")).toEqual(first);
    expect(Date.now() - t).toBeLessThan(500);
  });

  it("doesn't double-file a check-in that reached the server before the signal dropped", async () => {
    const f = fakeServer(); const s = withOffline(f.inner);
    f.db.checkins.add("ci1");                // it got there…
    f.unplug();
    await s.addCheckin({ id: "ci1" } as never); // …but the phone never heard back
    f.plug();
    await s.sync();
    expect(s.syncState()).toMatchObject({ pending: 0, lastError: undefined });
  });

  it("still reports real server refusals instead of hiding them", async () => {
    const f = fakeServer(); const s = withOffline(f.inner);
    await expect(s.addSuggestions([])).rejects.toThrow(/row-level security/);
    expect(s.syncState().pending).toBe(0);
  });
});
