/* ---------- Train With Euro · data store ----------
   One interface, two backends:
   - "cloud": Supabase (when VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY are set)
   - "demo":  everything saved on this device, with a fictional client, for trying the app */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  ChangeLogEntry, ClientSettings, FormCheck, Profile, Program, Session, Suggestion, Workout,
} from "./types";
import { DEMO_CLIENT, DEMO_COACH, defaultSettings, demoProgram } from "./seed";
import { uid } from "./util";

export interface Store {
  mode: "demo" | "cloud";
  me(): Promise<Profile | null>;
  onAuthChange(cb: () => void): () => void;
  sendLoginLink(email: string): Promise<void>;
  demoSignIn?(role: "coach" | "client"): Promise<void>;
  signOut(): Promise<void>;
  updateProfile(p: Profile): Promise<void>;

  listClients(): Promise<Profile[]>;
  getSettings(clientId: string): Promise<ClientSettings>;
  saveSettings(s: ClientSettings): Promise<void>;

  listPrograms(clientId: string): Promise<Program[]>;
  listWorkouts(clientId: string): Promise<Workout[]>;
  saveWorkout(w: Workout): Promise<void>;
  createProgram(p: Omit<Program, "id">, workouts: Omit<Workout, "id" | "programId">[]): Promise<Program>;
  deleteProgram(id: string): Promise<void>;

  getSession(clientId: string, workoutId: string): Promise<Session | null>;
  listSessions(clientId: string): Promise<Session[]>;
  saveSession(s: Session): Promise<void>;

  listSuggestions(f?: { clientId?: string; status?: Suggestion["status"] }): Promise<Suggestion[]>;
  addSuggestions(list: Suggestion[]): Promise<void>;
  updateSuggestion(s: Suggestion): Promise<void>;

  addLog(e: Omit<ChangeLogEntry, "id" | "at">): Promise<void>;
  listLog(clientId?: string): Promise<ChangeLogEntry[]>;

  addFormCheck(fc: FormCheck): Promise<void>;
  listFormChecks(clientId?: string): Promise<FormCheck[]>;
  updateFormCheck(fc: FormCheck): Promise<void>;
}

/* ---------- demo store ---------- */

interface DemoDB {
  me: string | null;
  profiles: Profile[];
  settings: Record<string, ClientSettings>;
  programs: Program[];
  workouts: Workout[];
  sessions: Session[];
  suggestions: Suggestion[];
  log: ChangeLogEntry[];
  formChecks: FormCheck[];
}

const LS = "twe-demo-v1";

function seedDB(): DemoDB {
  const { program, workouts } = demoProgram(DEMO_CLIENT.id);
  return {
    me: null,
    profiles: [DEMO_COACH, DEMO_CLIENT],
    settings: { [DEMO_CLIENT.id]: defaultSettings(DEMO_CLIENT.id) },
    programs: [program], workouts, sessions: [], suggestions: [], log: [], formChecks: [],
  };
}

export function demoStore(): Store {
  let db: DemoDB;
  try { db = JSON.parse(localStorage.getItem(LS) || "null") || seedDB(); } catch { db = seedDB(); }
  const subs = new Set<() => void>();
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(db)); } catch { /* storage full or blocked */ } };
  const upsert = <T extends { id: string }>(arr: T[], x: T) => {
    const i = arr.findIndex(a => a.id === x.id);
    if (i >= 0) arr[i] = x; else arr.push(x);
  };
  const ok = async () => { save(); };
  const c = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

  return {
    mode: "demo",
    me: async () => c(db.profiles.find(p => p.id === db.me) || null),
    onAuthChange: cb => { subs.add(cb); return () => subs.delete(cb); },
    sendLoginLink: async () => { throw new Error("Demo mode: use the demo buttons."); },
    demoSignIn: async role => { db.me = role === "coach" ? DEMO_COACH.id : DEMO_CLIENT.id; save(); subs.forEach(f => f()); },
    signOut: async () => { db.me = null; save(); subs.forEach(f => f()); },
    updateProfile: async p => { upsert(db.profiles, p); return ok(); },

    listClients: async () => c(db.profiles.filter(p => p.role === "client")),
    getSettings: async id => c(db.settings[id] || defaultSettings(id)),
    saveSettings: async s => { db.settings[s.clientId] = c(s); return ok(); },

    listPrograms: async id => c(db.programs.filter(p => p.clientId === id)),
    listWorkouts: async id => {
      const progs = new Set(db.programs.filter(p => p.clientId === id).map(p => p.id));
      return c(db.workouts.filter(w => progs.has(w.programId)).sort((a, b) => a.week - b.week || a.day - b.day));
    },
    saveWorkout: async w => { upsert(db.workouts, c(w)); return ok(); },
    createProgram: async (p, ws) => {
      const prog: Program = { ...p, id: uid() };
      db.programs.push(prog);
      for (const w of ws) db.workouts.push({ ...c(w), id: uid(), programId: prog.id } as Workout);
      await ok(); return c(prog);
    },
    deleteProgram: async id => {
      db.programs = db.programs.filter(p => p.id !== id);
      db.workouts = db.workouts.filter(w => w.programId !== id);
      return ok();
    },

    getSession: async (cid, wid) => c(db.sessions.find(s => s.clientId === cid && s.workoutId === wid) || null),
    listSessions: async cid => c(db.sessions.filter(s => s.clientId === cid)),
    saveSession: async s => { upsert(db.sessions, c(s)); return ok(); },

    listSuggestions: async (f = {}) => c(db.suggestions
      .filter(s => (!f.clientId || s.clientId === f.clientId) && (!f.status || s.status === f.status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
    addSuggestions: async list => { db.suggestions.push(...c(list)); return ok(); },
    updateSuggestion: async s => { upsert(db.suggestions, c(s)); return ok(); },

    addLog: async e => { db.log.push({ ...e, id: uid(), at: new Date().toISOString() }); return ok(); },
    listLog: async cid => c(db.log.filter(l => !cid || l.clientId === cid).sort((a, b) => b.at.localeCompare(a.at))),

    addFormCheck: async fc => { db.formChecks.push(c(fc)); return ok(); },
    listFormChecks: async cid => c(db.formChecks.filter(f => !cid || f.clientId === cid).sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
    updateFormCheck: async fc => { upsert(db.formChecks, c(fc)); return ok(); },
  };
}

export const resetDemo = () => { try { localStorage.removeItem(LS); } catch { /* ignore */ } };

/* ---------- Supabase store ---------- */

export function cloudStore(url: string, key: string): Store {
  const sb: SupabaseClient = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => {
    if (r.error) throw new Error(r.error.message);
    return r.data as T;
  };

  const toProfile = (r: any): Profile => ({ id: r.id, name: r.name, role: r.role, email: r.email });
  const toProgram = (r: any): Program => ({ id: r.id, clientId: r.client_id, title: r.title, startDate: r.start_date, weeks: r.weeks });
  const toWorkout = (r: any): Workout => ({ id: r.id, programId: r.program_id, week: r.week, day: r.day, title: r.title, minutes: r.minutes, note: r.note || undefined, blocks: r.blocks || [] });
  const toSession = (r: any): Session => ({ ...(r.data || {}), id: r.id, clientId: r.client_id, workoutId: r.workout_id, date: r.date, done: r.done });
  const toSugg = (r: any): Suggestion => ({ id: r.id, clientId: r.client_id, createdAt: r.created_at, kind: r.kind, summary: r.summary, reason: r.reason, patches: r.patches || [], status: r.status, autoApplied: r.auto_applied, decidedAt: r.decided_at || undefined });
  const toLog = (r: any): ChangeLogEntry => ({ id: r.id, clientId: r.client_id, at: r.at, by: r.by, text: r.text });
  const toFC = (r: any): FormCheck => ({ id: r.id, clientId: r.client_id, sessionId: r.session_id, rxId: r.rx_id, exercise: r.exercise, frames: r.frames || [], note: r.note, status: r.status, coachNote: r.coach_note || undefined, createdAt: r.created_at });

  const clientOf = async (workoutProgramId: string) => {
    const r = must(await sb.from("programs").select("client_id").eq("id", workoutProgramId).single()) as any;
    return r.client_id as string;
  };

  return {
    mode: "cloud",
    me: async () => {
      const { data } = await sb.auth.getUser();
      if (!data.user) return null;
      const r = await sb.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
      return r.data ? toProfile(r.data) : { id: data.user.id, name: data.user.email || "", role: "client", email: data.user.email || undefined };
    },
    onAuthChange: cb => {
      const { data } = sb.auth.onAuthStateChange(() => cb());
      return () => data.subscription.unsubscribe();
    },
    sendLoginLink: async email => {
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
      if (error) throw new Error(error.message);
    },
    signOut: async () => { await sb.auth.signOut(); },
    updateProfile: async p => { must(await sb.from("profiles").update({ name: p.name }).eq("id", p.id)); },

    listClients: async () => must(await sb.from("profiles").select("*").eq("role", "client").order("name")).map(toProfile),
    getSettings: async id => {
      const r = await sb.from("client_settings").select("data").eq("client_id", id).maybeSingle();
      return { ...defaultSettings(id), ...((r.data as any)?.data || {}), clientId: id };
    },
    saveSettings: async s => { must(await sb.from("client_settings").upsert({ client_id: s.clientId, data: s, updated_at: new Date().toISOString() })); },

    listPrograms: async id => must(await sb.from("programs").select("*").eq("client_id", id).order("start_date")).map(toProgram),
    listWorkouts: async id => must(await sb.from("workouts").select("*").eq("client_id", id).order("week").order("day")).map(toWorkout),
    saveWorkout: async w => {
      const client_id = await clientOf(w.programId);
      must(await sb.from("workouts").upsert({ id: w.id, program_id: w.programId, client_id, week: w.week, day: w.day, title: w.title, minutes: w.minutes, note: w.note ?? null, blocks: w.blocks, updated_at: new Date().toISOString() }));
    },
    createProgram: async (p, ws) => {
      const prog = toProgram(must(await sb.from("programs").insert({ client_id: p.clientId, title: p.title, start_date: p.startDate, weeks: p.weeks }).select().single()));
      if (ws.length) must(await sb.from("workouts").insert(ws.map(w => ({ program_id: prog.id, client_id: p.clientId, week: w.week, day: w.day, title: w.title, minutes: w.minutes, note: w.note ?? null, blocks: w.blocks }))));
      return prog;
    },
    deleteProgram: async id => { must(await sb.from("programs").delete().eq("id", id)); },

    getSession: async (cid, wid) => {
      const r = await sb.from("sessions").select("*").eq("client_id", cid).eq("workout_id", wid).maybeSingle();
      return r.data ? toSession(r.data) : null;
    },
    listSessions: async cid => must(await sb.from("sessions").select("*").eq("client_id", cid)).map(toSession),
    saveSession: async s => {
      const { id, clientId, workoutId, date, done, ...data } = s;
      must(await sb.from("sessions").upsert({ id, client_id: clientId, workout_id: workoutId, date, done, data, updated_at: new Date().toISOString() }, { onConflict: "client_id,workout_id" }));
    },

    listSuggestions: async (f = {}) => {
      let q = sb.from("suggestions").select("*").order("created_at", { ascending: false });
      if (f.clientId) q = q.eq("client_id", f.clientId);
      if (f.status) q = q.eq("status", f.status);
      return must(await q).map(toSugg);
    },
    addSuggestions: async list => {
      if (!list.length) return;
      must(await sb.from("suggestions").insert(list.map(s => ({ id: s.id, client_id: s.clientId, created_at: s.createdAt, kind: s.kind, summary: s.summary, reason: s.reason, patches: s.patches, status: s.status, auto_applied: !!s.autoApplied }))));
    },
    updateSuggestion: async s => {
      must(await sb.from("suggestions").update({ patches: s.patches, status: s.status, decided_at: s.decidedAt ?? null, summary: s.summary }).eq("id", s.id));
    },

    addLog: async e => { must(await sb.from("change_log").insert({ client_id: e.clientId, by: e.by, text: e.text })); },
    listLog: async cid => {
      let q = sb.from("change_log").select("*").order("at", { ascending: false }).limit(300);
      if (cid) q = q.eq("client_id", cid);
      return must(await q).map(toLog);
    },

    addFormCheck: async fc => { must(await sb.from("form_checks").insert({ id: fc.id, client_id: fc.clientId, session_id: fc.sessionId, rx_id: fc.rxId, exercise: fc.exercise, frames: fc.frames, note: fc.note, status: fc.status })); },
    listFormChecks: async cid => {
      let q = sb.from("form_checks").select("*").order("created_at", { ascending: false }).limit(100);
      if (cid) q = q.eq("client_id", cid);
      return must(await q).map(toFC);
    },
    updateFormCheck: async fc => { must(await sb.from("form_checks").update({ status: fc.status, coach_note: fc.coachNote ?? null }).eq("id", fc.id)); },
  };
}

/* ---------- pick one ---------- */

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY_ = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const store: Store = URL_ && KEY_ ? cloudStore(URL_, KEY_) : demoStore();
