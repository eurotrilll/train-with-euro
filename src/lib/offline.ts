/* ---------- Train With Euro · works without signal ----------
   Wraps the cloud store so a gym basement never loses a set:
   - Writes (sets, check-ins, activities, notes, suggestions) are saved on this phone first, then sent.
     No signal: they wait in an outbox and go out on their own when the phone is back online.
   - Reads remember their last good answer, so the app still opens and shows today's workout offline.
   Real server errors (not "no signal") still surface, so nothing fails silently. */
import type { Store } from "./store";
import type { MobilityCheck, Session } from "./types";

const OUTBOX = "twe-outbox-v1";
const CACHE = "twe-cache-v1";

export interface SyncState { pending: number; online: boolean; syncing: boolean; lastError?: string }

type Op = { id: string; method: QueuedMethod; args: unknown[]; at: number; tries: number };
type QueuedMethod = "saveSession" | "addLog" | "addSuggestions" | "saveActivity" | "addCheckin" | "addMobilityCheck";

/** Did this fail because there's no connection (vs. the server saying no)? */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const m = String((e as { message?: string })?.message ?? e);
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed|the internet connection|offline|timed? ?out|ECONN|ENOTFOUND/i.test(m);
}

/** A retried insert that already went through isn't an error. */
const alreadyThere = (e: unknown) => /duplicate key|already exists|23505|already in/i.test(String((e as { message?: string })?.message ?? e));

const ls = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full: keep going in memory */ } },
};

export function withOffline(inner: Store, opts: { flushEveryMs?: number; slowReadMs?: number } = {}): Store & {
  sync(): Promise<void>; syncState(): SyncState; onSync(cb: (s: SyncState) => void): () => void;
} {
  let outbox: Op[] = ls.get<Op[]>(OUTBOX, []);
  let cache: Record<string, unknown> = ls.get(CACHE, {});
  let syncing = false;
  let lastError: string | undefined;
  const subs = new Set<(s: SyncState) => void>();
  const online = () => typeof navigator === "undefined" || navigator.onLine !== false;
  const state = (): SyncState => ({ pending: outbox.length, online: online(), syncing, lastError });
  const emit = () => subs.forEach(f => f(state()));
  const saveOutbox = () => { ls.set(OUTBOX, outbox); emit(); };
  const remember = (key: string, v: unknown) => { cache[key] = v; ls.set(CACHE, cache); };

  /** Sessions waiting to go out, so reopening a workout offline shows what was logged. */
  const pendingSessions = (): Session[] => outbox.filter(o => o.method === "saveSession").map(o => o.args[0] as Session);
  const overlay = (list: Session[], clientId?: string) => {
    const mine = pendingSessions().filter(s => !clientId || s.clientId === clientId);
    const out = list.filter(s => !mine.some(p => p.id === s.id || (p.clientId === s.clientId && p.workoutId === s.workoutId)));
    return [...out, ...mine];
  };

  const run = (op: Op) => (inner[op.method] as (...a: unknown[]) => Promise<unknown>)(...op.args);

  async function sync(): Promise<void> {
    if (syncing || !outbox.length) return;
    syncing = true; emit();
    try {
      while (outbox.length) {
        const op = outbox[0];
        try { await run(op); }
        catch (e) {
          if (isNetworkError(e)) { op.tries++; saveOutbox(); break; } // still offline: try later
          if (!alreadyThere(e)) { lastError = String((e as Error)?.message ?? e); console.warn("Sync dropped a change the server refused:", op.method, e); }
        }
        outbox.shift(); lastError = lastError && outbox.length ? lastError : undefined; saveOutbox();
      }
    } finally { syncing = false; emit(); }
  }

  /** Save on the phone, then try to send. No signal → it waits in the outbox and the call still succeeds. */
  const queued = (method: QueuedMethod) => async (...args: unknown[]) => {
    const op: Op = { id: Math.random().toString(36).slice(2), method, args: JSON.parse(JSON.stringify(args)), at: Date.now(), tries: 0 };
    if (method === "saveSession") {
      // only the newest copy of a session matters
      const s = args[0] as Session;
      outbox = outbox.filter(o => !(o.method === "saveSession" && (o.args[0] as Session).id === s.id));
    }
    // anything already waiting goes first, to keep the order of events
    if (outbox.length) { outbox.push(op); saveOutbox(); await sync(); return; }
    try { await run(op); }
    catch (e) {
      if (isNetworkError(e)) { outbox.push(op); saveOutbox(); return; }
      throw e;
    }
  };

  /**
   * Read, remembering the answer. Offline: the last good answer, straight away.
   * Weak signal (Supabase retries a failed read for ~7 s): after a short wait, show the last good
   * answer and let the real one refresh the memory in the background.
   */
  const cached = <A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R>) => async (...args: A): Promise<R> => {
    const key = name + ":" + JSON.stringify(args);
    const have = key in cache;
    if (!online() && have) return cache[key] as R;
    const live = fn(...args).then(r => { remember(key, r); return r; });
    if (!have) {
      return live.catch(e => { throw e; });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<R>(res => { timer = setTimeout(() => res(cache[key] as R), opts.slowReadMs ?? 2500); });
    try {
      return await Promise.race([live, slow]);
    } catch (e) {
      if (isNetworkError(e)) return cache[key] as R;
      throw e;
    } finally {
      clearTimeout(timer);
      live.catch(() => undefined); // a late failure in the background is fine: we already answered
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("online", () => { emit(); void sync(); });
    window.addEventListener("offline", emit);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void sync(); });
    window.setInterval(() => { if (outbox.length) void sync(); }, opts.flushEveryMs ?? 30000);
    window.setTimeout(() => void sync(), 1500);
  }

  const s: Store = {
    ...inner,
    me: cached("me", () => inner.me()),
    listClients: cached("listClients", () => inner.listClients()),
    getSettings: cached("getSettings", (id: string) => inner.getSettings(id)),
    listPrograms: cached("listPrograms", (id: string) => inner.listPrograms(id)),
    listWorkouts: cached("listWorkouts", (id: string) => inner.listWorkouts(id)),
    listExercises: cached("listExercises", () => inner.listExercises()),
    listActivities: cached("listActivities", (id: string, since?: string) => inner.listActivities(id, since)),
    listCheckins: cached("listCheckins", (f?: Parameters<Store["listCheckins"]>[0]) => inner.listCheckins(f)),
    listBookings: cached("listBookings", (f?: Parameters<Store["listBookings"]>[0]) => inner.listBookings(f)),
    relayStatus: cached("relayStatus", () => inner.relayStatus()),
    getCalendly: cached("getCalendly", () => inner.getCalendly()),
    listMobilityChecks: async (id: string) => {
      // a check saved offline shows straight away
      const waiting = outbox.filter(o => o.method === "addMobilityCheck").map(o => o.args[0] as MobilityCheck).filter(m => m.clientId === id);
      const live = await cached("listMobilityChecks", (x: string) => inner.listMobilityChecks(x))(id);
      return [...waiting.filter(w => !live.some(l => l.id === w.id)), ...live];
    },
    listSessions: async (id: string) => overlay(await cached("listSessions", (x: string) => inner.listSessions(x))(id), id),
    getSession: async (cid: string, wid: string) => {
      const mine = pendingSessions().find(p => p.clientId === cid && p.workoutId === wid);
      if (mine) return mine;
      return cached("getSession", (a: string, b: string) => inner.getSession(a, b))(cid, wid);
    },
    saveSession: queued("saveSession") as Store["saveSession"],
    addLog: queued("addLog") as Store["addLog"],
    addSuggestions: queued("addSuggestions") as Store["addSuggestions"],
    saveActivity: queued("saveActivity") as Store["saveActivity"],
    addCheckin: queued("addCheckin") as Store["addCheckin"],
    addMobilityCheck: queued("addMobilityCheck") as Store["addMobilityCheck"],
    signOut: async () => { await sync().catch(() => undefined); cache = {}; ls.set(CACHE, {}); return inner.signOut(); },
  };
  return Object.assign(s, { sync, syncState: state, onSync: (cb: (st: SyncState) => void) => { subs.add(cb); return () => { subs.delete(cb); }; } });
}
