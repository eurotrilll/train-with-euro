/* ---------- Train With Euro · data store ----------
   One interface, two backends:
   - "cloud": Supabase (when VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY are set)
   - "demo":  everything saved on this device, with a fictional client, for trying the app */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  Activity, AppError, Booking, CalendlyConfig, ChangeLogEntry, CheckIn, Invite, ClientSettings, Exercise, FormCheck, MobilityCheck, Profile, Program, Session, Suggestion, Workout,
} from "./types";
import type { RelaySnapshot, RelayStatus, RelayWorkout } from "./relay";
import type { PayStatus } from "./packs";
import { POSES, setsOf, type PhotoClient, type PhotoSet } from "./photos";
import { DEMO_CLIENT, DEMO_COACH, DEMO_LIBRARY, defaultSettings, demoProgram } from "./seed";
import { uid } from "./util";
import { withOffline } from "./offline";

export interface Store {
  mode: "demo" | "cloud";
  me(): Promise<Profile | null>;
  onAuthChange(cb: () => void): () => void;
  /** `path` = where the sign-in link lands, e.g. "/join?code=ABCD-EFGH" */
  sendLoginLink(email: string, path?: string): Promise<void>;
  /** The 6-digit code from the same sign-in email (for the home-screen app, where links open in Safari) */
  verifyEmailCode(email: string, code: string): Promise<void>;
  /** Which sign-in providers are switched on in Supabase */
  authProviders(): Promise<{ google: boolean; apple: boolean }>;
  /** Leaves the page for Google or Apple, comes back signed in to `path` */
  signInWith(provider: "google" | "apple", path?: string): Promise<void>;
  demoSignIn?(role: "coach" | "client"): Promise<void>;
  signOut(): Promise<void>;
  updateProfile(p: Profile): Promise<void>;
  /** Client: "I've filled out the intake form" / "later" */
  setIntake(clientId: string, intake: "done" | "later"): Promise<void>;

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
  /** Re-file a logged session under another workout (e.g. the same day in a new program). Logs stay as they are. */
  moveSession(sessionId: string, toWorkoutId: string): Promise<void>;

  listSuggestions(f?: { clientId?: string; status?: Suggestion["status"] }): Promise<Suggestion[]>;
  addSuggestions(list: Suggestion[]): Promise<void>;
  updateSuggestion(s: Suggestion): Promise<void>;

  addLog(e: Omit<ChangeLogEntry, "id" | "at">): Promise<void>;
  listLog(clientId?: string): Promise<ChangeLogEntry[]>;

  addFormCheck(fc: FormCheck): Promise<void>;
  listFormChecks(clientId?: string): Promise<FormCheck[]>;
  updateFormCheck(fc: FormCheck): Promise<void>;

  /** Activity outside the program, newest first. `since` = YYYY-MM-DD */
  listActivities(clientId: string, since?: string): Promise<Activity[]>;
  saveActivity(a: Activity): Promise<void>;
  deleteActivity(id: string): Promise<void>;

  /* weekly check-ins */
  listCheckins(f?: { clientId?: string; since?: string }): Promise<CheckIn[]>;
  /** Client files this week's check-in (once per week). */
  addCheckin(c: CheckIn): Promise<void>;
  /** Coach marks it reviewed, with an optional reply the client sees. */
  reviewCheckin(id: string, coachNote?: string): Promise<void>;

  /* sessions booked in Calendly */
  listBookings(f?: { clientId?: string; from?: string; to?: string }): Promise<Booking[]>;
  /** Coach: attendance, or linking a booking to a client */
  updateBooking(id: string, patch: { status?: Booking["status"]; clientId?: string | null }): Promise<void>;
  getCalendly(): Promise<CalendlyConfig>;
  /** Coach: booking links */
  saveCalendly(c: CalendlyConfig): Promise<void>;
  /** Coach: connect (with a Calendly personal access token), sync again, or disconnect */
  calendlyAction(action: "connect" | "sync" | "disconnect", token?: string): Promise<{ name?: string; synced?: number }>;

  /* session packs (Stripe) */
  payStatus(): Promise<PayStatus>;
  payAction(action: "connect" | "disconnect", key?: string): Promise<PayStatus>;

  /* Relay (coach dashboard): read-only */
  relayStatus(): Promise<RelayStatus>;
  /** Relay's sign-in page to send the coach to */
  relayConnect(): Promise<string>;
  relayRefresh(today: string): Promise<RelaySnapshot>;
  relayAthlete(id: string, today: string): Promise<RelayWorkout[]>;
  relayDisconnect(): Promise<void>;

  /* progress photos: coach only, never kept on the device */
  listPhotos(): Promise<{ clients: PhotoClient[]; sets: PhotoSet[] }>;
  savePhotoClient(c: PhotoClient): Promise<void>;
  savePhotoSet(s: PhotoSet): Promise<void>;
  /** The row only: delete its photos first */
  deletePhotoSet(id: string): Promise<void>;
  /** The folder and its sets: delete the photos first */
  deletePhotoClient(id: string): Promise<void>;
  /** Returns the photo's key */
  uploadPhoto(jpeg: Blob): Promise<string>;
  loadPhoto(key: string): Promise<Blob>;
  deletePhoto(key: string): Promise<void>;

  /** Coach: delete a client and everything they logged. Returns their name. */
  deleteClient(clientId: string): Promise<string>;

  /* crash reports */
  reportError(e: Omit<AppError, "id" | "at" | "userId">): Promise<void>;
  listErrors(): Promise<AppError[]>;
  clearErrors(ids: string[]): Promise<void>;

  /* mobility check (every 8 weeks) */
  listMobilityChecks(clientId: string): Promise<MobilityCheck[]>;
  addMobilityCheck(m: MobilityCheck): Promise<void>;

  /* invites */
  listInvites(): Promise<Invite[]>;
  createInvite(i: Omit<Invite, "id" | "code" | "status" | "createdAt">): Promise<Invite>;
  cancelInvite(id: string): Promise<void>;
  /** Before sign-in: is this code valid, and for whom? */
  previewInvite(code: string): Promise<{ name: string; email?: string } | null>;
  setInviteEmail(code: string, email: string): Promise<void>;
  /** Signed-in client: apply an invite (by code, or the one sent to their email). Returns the name, or null. */
  claimInvite(code?: string): Promise<string | null>;
  /** Coach: email the client their sign-in link for an invite. Doesn't touch the coach's own session. */
  emailInvite(inv: Invite): Promise<void>;
  /** Notifications: remember this device for the signed-in person */
  savePushSubscription(endpoint: string, p256dh: string, auth: string, tz: string): Promise<void>;
  deletePushSubscription(endpoint: string): Promise<void>;
  /** The signed-in person's request headers, for the app's own server (/api/...) */
  authHeaders?(): Promise<Record<string, string>>;
  /** Offline support (live app only): send what's waiting, and watch the outbox. */
  sync?(): Promise<void>;
  syncState?(): { pending: number; online: boolean; syncing: boolean; lastError?: string };
  onSync?(cb: (s: { pending: number; online: boolean; syncing: boolean; lastError?: string }) => void): () => void;
  /** Demo only: join as a new client from an invite. */
  demoJoin?(code: string, email: string): Promise<void>;

  listExercises(): Promise<Exercise[]>;
  saveExercise(e: Exercise): Promise<Exercise>;
  deleteExercise(id: string): Promise<void>;
  /** Upload a demo video; returns its storage key. Coach only. */
  uploadVideo(file: File, onProgress?: (pct: number) => void): Promise<string>;
  deleteVideo(key: string): Promise<void>;
}

/** Where a library video plays from */
export const videoSrc = (key: string) => `/api/videos/${key}`;

/** YouTube link → privacy-friendly embed that loops, muted, inline. */
export function youtubeEmbed(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:shorts\/|embed\/|watch\?(?:.*&)?v=))([A-Za-z0-9_-]{11})/);
  if (!m) return null;
  const id = m[1];
  return `https://www.youtube-nocookie.com/embed/${id}?playlist=${id}&loop=1&mute=1&playsinline=1&rel=0&modestbranding=1`;
}

/** Invite codes: 8 letters/digits without look-alikes (0/O, 1/I/L), shown as ABCD-EFGH */
export function inviteCode(): string {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  (globalThis.crypto?.getRandomValues ? globalThis.crypto.getRandomValues(bytes) : bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); }));
  const s = Array.from(bytes, b => abc[b % abc.length]).join("");
  return s.slice(0, 4) + "-" + s.slice(4);
}
/** What people type: "7lfn lb6a", "7LFNLB6A" → "7LFN-LB6A" */
export const normCode = (c: string) => {
  const s = c.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s.length === 8 ? s.slice(0, 4) + "-" + s.slice(4) : c.trim().toUpperCase();
};
export const inviteLink = (code: string) => `${window.location.origin}/join?code=${code}`;

/** Supabase's email rate limit message, in plain words */
function friendlyAuthError(m: string): string {
  if (/rate limit|too many|seconds/i.test(m)) return "Too many emails just now. Wait a minute and try again, or copy the invite link and text it instead.";
  return m;
}

/** Library lookup by exercise name (case/space-insensitive) */
export const exKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

const SAME_DAY = "There's already a set on that date.";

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
  exercises?: Exercise[];
  activities?: Activity[];
  invites?: Invite[];
  checkins?: CheckIn[];
  mobility?: MobilityCheck[];
  errors?: AppError[];
  bookings?: Booking[];
  calendly?: CalendlyConfig;
  photos?: { clients: PhotoClient[]; sets: PhotoSet[]; files: Record<string, string> };
  relay?: RelayStatus & { workouts?: Record<string, RelayWorkout[]> };
}

const LS = "twe-demo-v1";

function seedDB(): DemoDB {
  const { program, workouts } = demoProgram(DEMO_CLIENT.id);
  return {
    me: null,
    profiles: [DEMO_COACH, DEMO_CLIENT],
    settings: { [DEMO_CLIENT.id]: defaultSettings(DEMO_CLIENT.id) },
    programs: [program], workouts, sessions: [], suggestions: [], log: [], formChecks: [],
    exercises: DEMO_LIBRARY,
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
  const ph = () => (db.photos ||= { clients: [], sets: [], files: {} });
  const c = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

  return {
    mode: "demo",
    me: async () => c(db.profiles.find(p => p.id === db.me) || null),
    onAuthChange: cb => { subs.add(cb); return () => subs.delete(cb); },
    sendLoginLink: async () => { throw new Error("Demo mode: use the demo buttons."); },
    verifyEmailCode: async () => { throw new Error("Demo mode: use the demo buttons."); },
    authProviders: async () => ({ google: false, apple: false }),
    signInWith: async () => { throw new Error("Demo mode: use the demo buttons."); },
    demoSignIn: async role => { db.me = role === "coach" ? DEMO_COACH.id : DEMO_CLIENT.id; save(); subs.forEach(f => f()); },
    signOut: async () => { db.me = null; save(); subs.forEach(f => f()); },
    updateProfile: async p => { upsert(db.profiles, p); return ok(); },
    setIntake: async (id, intake) => { const p = db.profiles.find(x => x.id === id); if (p) Object.assign(p, { intake, intakeAt: new Date().toISOString() }); return ok(); },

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
      const prog: Program = { ...p, id: uid(), createdAt: new Date().toISOString() };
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
    moveSession: async (id, to) => {
      const x = db.sessions.find(s => s.id === id);
      if (!x) throw new Error("That workout isn't logged anymore.");
      if (db.sessions.some(s => s.clientId === x.clientId && s.workoutId === to && s.id !== id)) throw new Error("That day already has a logged workout.");
      x.workoutId = to; return ok();
    },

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

    listActivities: async (cid, since) => c((db.activities || [])
      .filter(a => a.clientId === cid && (!since || a.date >= since))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || "").localeCompare(a.createdAt || ""))),
    saveActivity: async a => { db.activities = db.activities || []; upsert(db.activities, c({ ...a, createdAt: a.createdAt || new Date().toISOString() })); return ok(); },
    deleteActivity: async id => { db.activities = (db.activities || []).filter(a => a.id !== id); return ok(); },

    listCheckins: async (f = {}) => c((db.checkins || [])
      .filter(x => (!f.clientId || x.clientId === f.clientId) && (!f.since || x.weekOf >= f.since))
      .sort((a, b) => b.weekOf.localeCompare(a.weekOf) || b.createdAt.localeCompare(a.createdAt))),
    addCheckin: async x => {
      db.checkins = db.checkins || [];
      if (db.checkins.some(y => y.clientId === x.clientId && y.weekOf === x.weekOf)) throw new Error("This week's check-in is already in.");
      db.checkins.push(c(x)); return ok();
    },
    reviewCheckin: async (id, note) => {
      const x = (db.checkins || []).find(y => y.id === id);
      if (x) Object.assign(x, { status: "reviewed", coachNote: note || undefined, reviewedAt: new Date().toISOString() });
      return ok();
    },

    listBookings: async (f = {}) => c((db.bookings || [])
      .filter(b => (!f.clientId || b.clientId === f.clientId) && (!f.from || b.startAt >= f.from) && (!f.to || b.startAt < f.to))
      .sort((a, b) => a.startAt.localeCompare(b.startAt))),
    updateBooking: async (id, patch) => {
      const b = (db.bookings || []).find(x => x.id === id);
      if (b) { if (patch.status) b.status = patch.status; if (patch.clientId !== undefined) b.clientId = patch.clientId || undefined; }
      return ok();
    },
    getCalendly: async () => c(db.calendly || {}),
    saveCalendly: async x => { db.calendly = { ...(db.calendly || {}), ...c(x) }; return ok(); },
    calendlyAction: async () => { throw new Error("Calendly works on the live app, not in demo mode."); },

    payStatus: async () => ({ ready: false, live: false }),
    payAction: async () => { throw new Error("Payments work on the live app, not in demo mode."); },

    relayStatus: async () => c(db.relay || { connected: false }),
    relayConnect: async () => { throw new Error("Relay works on the live app, not in demo mode."); },
    relayRefresh: async () => { if (!db.relay?.snapshot) throw new Error("Relay works on the live app, not in demo mode."); return c(db.relay.snapshot); },
    relayAthlete: async id => c(db.relay?.workouts?.[id] || []),
    relayDisconnect: async () => { delete db.relay; return ok(); },

    listPhotos: async () => c({ clients: ph().clients, sets: ph().sets }),
    savePhotoClient: async x => { upsert(ph().clients, c(x)); return ok(); },
    savePhotoSet: async x => {
      if (setsOf(ph().sets, x.clientId).some(s => s.date === x.date && s.id !== x.id)) throw new Error(SAME_DAY);
      upsert(ph().sets, c(x)); return ok();
    },
    deletePhotoSet: async id => { ph().sets = ph().sets.filter(s => s.id !== id); return ok(); },
    deletePhotoClient: async id => { const p = ph(); p.clients = p.clients.filter(x => x.id !== id); p.sets = p.sets.filter(s => s.clientId !== id); return ok(); },
    uploadPhoto: async jpeg => {
      const key = uid();
      ph().files[key] = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(jpeg); });
      save(); return key;
    },
    loadPhoto: async key => { const f = ph().files[key]; if (!f) throw new Error("That photo is gone."); return (await fetch(f)).blob(); },
    deletePhoto: async key => { delete ph().files[key]; return ok(); },

    deleteClient: async cid => {
      const p = db.profiles.find(x => x.id === cid && x.role === "client");
      if (!p) throw new Error("That client doesn't exist.");
      const progs = new Set(db.programs.filter(x => x.clientId === cid).map(x => x.id));
      db.profiles = db.profiles.filter(x => x.id !== cid);
      delete db.settings[cid];
      db.programs = db.programs.filter(x => x.clientId !== cid);
      db.workouts = db.workouts.filter(x => !progs.has(x.programId));
      db.sessions = db.sessions.filter(x => x.clientId !== cid);
      db.suggestions = db.suggestions.filter(x => x.clientId !== cid);
      db.log = db.log.filter(x => x.clientId !== cid);
      db.formChecks = db.formChecks.filter(x => x.clientId !== cid);
      db.activities = (db.activities || []).filter(x => x.clientId !== cid);
      db.checkins = (db.checkins || []).filter(x => x.clientId !== cid);
      db.mobility = (db.mobility || []).filter(x => x.clientId !== cid);
      db.errors = (db.errors || []).filter(x => x.userId !== cid);
      db.bookings = (db.bookings || []).filter(x => x.clientId !== cid);
      await ok(); return p.name;
    },
    reportError: async e => {
      db.errors = [...(db.errors || []), { ...e, id: uid(), at: new Date().toISOString(), userId: db.me || undefined }].slice(-200);
      save();
    },
    listErrors: async () => c((db.errors || []).slice().sort((a, b) => b.at.localeCompare(a.at))),
    clearErrors: async ids => { db.errors = (db.errors || []).filter(x => !ids.includes(x.id)); return ok(); },

    listMobilityChecks: async cid => c((db.mobility || []).filter(m => m.clientId === cid)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))),
    addMobilityCheck: async m => { db.mobility = db.mobility || []; upsert(db.mobility, c(m)); return ok(); },

    listInvites: async () => c((db.invites || []).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
    createInvite: async i => {
      db.invites = db.invites || [];
      let code = inviteCode();
      while (db.invites.some(x => x.code === code)) code = inviteCode();
      const inv: Invite = { ...c(i), id: uid(), code, status: "pending", createdAt: new Date().toISOString() };
      db.invites.push(inv); await ok(); return c(inv);
    },
    cancelInvite: async id => { const x = (db.invites || []).find(i => i.id === id); if (x) x.status = "cancelled"; return ok(); },
    previewInvite: async code => {
      const x = (db.invites || []).find(i => i.code === normCode(code) && i.status === "pending");
      return x ? { name: x.name, email: x.email } : null;
    },
    setInviteEmail: async (code, email) => { const x = (db.invites || []).find(i => i.code === normCode(code) && i.status === "pending"); if (x && !x.email) x.email = email.toLowerCase(); return ok(); },
    claimInvite: async code => {
      const me = db.profiles.find(p => p.id === db.me);
      if (!me || me.role !== "client") return null;
      const x = (db.invites || []).find(i => i.status === "pending" && (code ? i.code === normCode(code) : !!i.email && i.email === me.email?.toLowerCase()));
      if (!x) return null;
      if (x.name) me.name = x.name;
      db.settings[me.id] = { ...(db.settings[me.id] || defaultSettings(me.id)), ...c(x.settings), clientId: me.id };
      if (x.program) {
        const prog: Program = { id: uid(), clientId: me.id, title: x.program.title, startDate: x.program.startDate, weeks: x.program.weeks, createdAt: new Date().toISOString() };
        db.programs.push(prog);
        for (const w of x.program.workouts) db.workouts.push({ ...c(w), id: uid(), programId: prog.id } as Workout);
      }
      Object.assign(x, { status: "accepted", acceptedBy: me.id, acceptedAt: new Date().toISOString(), email: x.email || me.email });
      db.log.push({ id: uid(), clientId: me.id, at: new Date().toISOString(), by: "client", text: `Joined from invite ${x.code}${x.program ? ` · program ${x.program.title} starts ${x.program.startDate}` : ""}` });
      await ok(); return x.name || "ok";
    },
    emailInvite: async () => { throw new Error("Demo mode can't send email. Copy the link instead."); },
    savePushSubscription: async () => { throw new Error("Notifications work on the live app, not in demo mode."); },
    deletePushSubscription: async () => {},
    demoJoin: async (code, email) => {
      const x = (db.invites || []).find(i => i.code === normCode(code) && i.status === "pending");
      if (!x) throw new Error("This invite isn't valid anymore.");
      const me: Profile = { id: uid(), name: email.split("@")[0], role: "client", email: email.toLowerCase() };
      db.profiles.push(me); db.me = me.id; save();
      subs.forEach(f => f());
    },

    listExercises: async () => c((db.exercises || (db.exercises = DEMO_LIBRARY)).slice().sort((a, b) => a.name.localeCompare(b.name))),
    saveExercise: async e => {
      db.exercises = db.exercises || [];
      const dupe = db.exercises.find(x => x.id !== e.id && exKey(x.name) === exKey(e.name));
      if (dupe) throw new Error(`"${dupe.name}" is already in your library.`);
      const out = { ...c(e), id: e.id || uid() };
      upsert(db.exercises, out); await ok(); return c(out);
    },
    deleteExercise: async id => { db.exercises = (db.exercises || []).filter(e => e.id !== id); return ok(); },
    uploadVideo: async () => { throw new Error("Video uploads work on the live app, not in demo mode."); },
    deleteVideo: async () => {},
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

  const toProfile = (r: any): Profile => ({ id: r.id, name: r.name, role: r.role, email: r.email, intake: r.intake || undefined, intakeAt: r.intake_at || undefined });
  const toProgram = (r: any): Program => ({ id: r.id, clientId: r.client_id, title: r.title, startDate: r.start_date, weeks: r.weeks, createdAt: r.created_at || undefined });
  const toWorkout = (r: any): Workout => ({ id: r.id, programId: r.program_id, week: r.week, day: r.day, title: r.title, minutes: r.minutes, note: r.note || undefined, blocks: r.blocks || [] });
  const toSession = (r: any): Session => ({ ...(r.data || {}), id: r.id, clientId: r.client_id, workoutId: r.workout_id, date: r.date, done: r.done });
  const toSugg = (r: any): Suggestion => ({ id: r.id, clientId: r.client_id, createdAt: r.created_at, kind: r.kind, summary: r.summary, reason: r.reason, patches: r.patches || [], status: r.status, autoApplied: r.auto_applied, decidedAt: r.decided_at || undefined });
  const toLog = (r: any): ChangeLogEntry => ({ id: r.id, clientId: r.client_id, at: r.at, by: r.by, text: r.text });
  const toFC = (r: any): FormCheck => ({ id: r.id, clientId: r.client_id, sessionId: r.session_id, rxId: r.rx_id, exercise: r.exercise, frames: r.frames || [], note: r.note, status: r.status, coachNote: r.coach_note || undefined, createdAt: r.created_at });

  const toInvite = (r: any): Invite => ({ id: r.id, code: r.code, email: r.email || undefined, name: r.name, settings: r.settings || {}, program: r.program || undefined, status: r.status, createdAt: r.created_at, acceptedBy: r.accepted_by || undefined, acceptedAt: r.accepted_at || undefined });
  const toEx = (r: any): Exercise => ({ id: r.id, name: r.name, primary: r.primary_muscles || [], secondary: r.secondary_muscles || [], equipment: r.equipment, cues: r.cues || "", videoKey: r.video_key || undefined, youtubeUrl: r.youtube_url || undefined, tags: r.tags || [] });
  const authHeaders = async () => {
    const { data } = await sb.auth.getSession();
    if (!data.session) throw new Error("Please sign in again.");
    return { authorization: `Bearer ${data.session.access_token}`, apikey: key };
  };

  const relayApi = async (action: string, method = "POST", body: object = {}) => {
    const r = await fetch(`/api/relay/${action}`, { method, headers: { ...(await authHeaders()), "content-type": "application/json" }, ...(method === "GET" ? {} : { body: JSON.stringify(body) }) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw new Error(j?.error || `Couldn't reach Relay (${r.status}).`);
    return j;
  };

  const photoFile = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(`/api/photos${path}`, { ...init, cache: "no-store", headers: { ...(await authHeaders()), ...(init.body ? { "content-type": "image/jpeg" } : {}) } });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `Couldn't reach the photos (${r.status}).`);
    return r;
  };
  const photoRow = <T,>(r: { data: T | null; error: { message: string; code?: string } | null }): T => {
    if (r.error?.code === "23505") throw new Error(SAME_DAY);
    if (r.error && /'(extra|relay_id)'|column.*(extra|relay_id)/.test(r.error.message)) throw new Error("One more step to switch this on: run supabase/migrations/012_photo_extras.sql in Supabase.");
    if (r.error && /photo_(clients|sets)/.test(r.error.message) && /exist|schema/.test(r.error.message)) throw new Error("Progress photos aren't switched on yet: run supabase/migrations/011_photos.sql in Supabase.");
    return must(r);
  };

  const clientOf = async (workoutProgramId: string) => {
    const r = must(await sb.from("programs").select("client_id").eq("id", workoutProgramId).single()) as any;
    return r.client_id as string;
  };

  return {
    mode: "cloud",
    me: async () => {
      // the session is kept on the phone, so this works without signal
      const { data } = await sb.auth.getSession();
      const user = data.session?.user;
      if (!user) return null;
      const r = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle();
      // no signal: throw, so the offline layer answers with the last known profile (never guess "client")
      if (r.error) throw new Error(r.error.message);
      return r.data ? toProfile(r.data) : { id: user.id, name: user.email || "", role: "client", email: user.email || undefined };
    },
    onAuthChange: cb => {
      const { data } = sb.auth.onAuthStateChange(() => cb());
      return () => data.subscription.unsubscribe();
    },
    sendLoginLink: async (email, path = "") => {
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin + path } });
      if (error) throw new Error(friendlyAuthError(error.message));
    },
    verifyEmailCode: async (email, code) => {
      const token = code.replace(/\D/g, "");
      if (token.length < 6) throw new Error("Enter the 6-digit code from the email.");
      const { error } = await sb.auth.verifyOtp({ email: email.trim(), token, type: "email" });
      if (error) throw new Error(/expired|invalid/i.test(error.message) ? "That code didn't work. It may have expired: send a new email and use the newest code." : friendlyAuthError(error.message));
    },
    authProviders: async () => {
      try {
        const r = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
        const j = await r.json();
        return { google: !!j?.external?.google, apple: !!j?.external?.apple };
      } catch { return { google: false, apple: false }; }
    },
    signInWith: async (provider, path = "") => {
      const { error } = await sb.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.origin + path } });
      if (error) throw new Error(error.message);
    },
    signOut: async () => { await sb.auth.signOut(); },
    updateProfile: async p => { must(await sb.from("profiles").update({ name: p.name }).eq("id", p.id)); },
    setIntake: async (id, intake) => {
      const r = await sb.from("profiles").update({ intake, intake_at: new Date().toISOString() }).eq("id", id);
      if (r.error && /intake/.test(r.error.message)) throw new Error("Couldn't save that yet: Euro needs to run supabase/migrations/007_intake.sql.");
      must(r);
    },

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

    moveSession: async (id, to) => {
      const r = await sb.from("sessions").update({ workout_id: to, updated_at: new Date().toISOString() }).eq("id", id);
      if (r.error?.code === "23505") throw new Error("That day already has a logged workout.");
      must(r);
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

    listActivities: async (cid, since) => {
      let q = sb.from("activities").select("*").eq("client_id", cid).order("date", { ascending: false }).order("created_at", { ascending: false }).limit(200);
      if (since) q = q.gte("date", since);
      const r = await q;
      // before 003_activities.sql is run, the table doesn't exist: treat as "no activities" instead of breaking the page
      if (r.error && /activities/.test(r.error.message)) return [];
      return must(r).map((x: any): Activity => ({ id: x.id, clientId: x.client_id, date: x.date, type: x.type, minutes: x.minutes, intensity: x.intensity, note: x.note || undefined, createdAt: x.created_at }));
    },
    saveActivity: async a => {
      const r = await sb.from("activities").upsert({ id: a.id, client_id: a.clientId, date: a.date, type: a.type, minutes: a.minutes, intensity: a.intensity, note: a.note ?? null });
      if (r.error && /activities/.test(r.error.message) && /exist|schema/.test(r.error.message)) throw new Error("Activity tracking isn't switched on yet: run supabase/migrations/003_activities.sql in Supabase.");
      must(r);
    },
    deleteActivity: async id => { must(await sb.from("activities").delete().eq("id", id)); },

    listCheckins: async (f = {}) => {
      let q = sb.from("checkins").select("*").order("week_of", { ascending: false }).order("created_at", { ascending: false }).limit(400);
      if (f.clientId) q = q.eq("client_id", f.clientId);
      if (f.since) q = q.gte("week_of", f.since);
      const r = await q;
      if (r.error && /checkins/.test(r.error.message)) return []; // 005_checkins.sql not run yet
      return must(r).map((x: any): CheckIn => ({ id: x.id, clientId: x.client_id, weekOf: x.week_of, answers: x.answers || {}, status: x.status, coachNote: x.coach_note || undefined, createdAt: x.created_at, reviewedAt: x.reviewed_at || undefined }));
    },
    addCheckin: async x => {
      const r = await sb.from("checkins").insert({ id: x.id, client_id: x.clientId, week_of: x.weekOf, answers: x.answers });
      if (r.error?.code === "23505") throw new Error("This week's check-in is already in.");
      if (r.error && /checkins/.test(r.error.message) && /exist|schema/.test(r.error.message)) throw new Error("Check-ins aren't switched on yet. Euro needs to run supabase/migrations/005_checkins.sql.");
      must(r);
    },
    reviewCheckin: async (id, note) => { must(await sb.from("checkins").update({ status: "reviewed", coach_note: note?.trim() || null, reviewed_at: new Date().toISOString() }).eq("id", id)); },

    listBookings: async (f = {}) => {
      let q = sb.from("bookings").select("*").order("start_at").limit(500);
      if (f.clientId) q = q.eq("client_id", f.clientId);
      if (f.from) q = q.gte("start_at", f.from);
      if (f.to) q = q.lt("start_at", f.to);
      const r = await q;
      if (r.error && /bookings/.test(r.error.message)) return []; // 010_sessions.sql not run yet
      return must(r).map((x: any): Booking => ({
        id: x.id, clientId: x.client_id || undefined, email: x.email, name: x.name, eventName: x.event_name, startAt: x.start_at, endAt: x.end_at,
        kind: x.kind, location: x.location || undefined, joinUrl: x.join_url || undefined, status: x.status, cancelUrl: x.cancel_url || undefined, rescheduleUrl: x.reschedule_url || undefined,
      }));
    },
    updateBooking: async (id, patch) => {
      const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (patch.status) row.status = patch.status;
      if (patch.clientId !== undefined) row.client_id = patch.clientId;
      must(await sb.from("bookings").update(row).eq("id", id));
    },
    getCalendly: async () => {
      const r = await sb.from("app_config").select("value").eq("key", "calendly").maybeSingle();
      if (r.error) return {};
      return ((r.data as any)?.value || {}) as CalendlyConfig;
    },
    saveCalendly: async x => {
      const cur = await sb.from("app_config").select("value").eq("key", "calendly").maybeSingle();
      const r = await sb.from("app_config").upsert({ key: "calendly", value: { ...((cur.data as any)?.value || {}), ...x }, updated_at: new Date().toISOString() });
      if (r.error && /app_config/.test(r.error.message)) throw new Error("Sessions aren't switched on yet: run supabase/migrations/010_sessions.sql in Supabase.");
      must(r);
    },
    calendlyAction: async (action, token) => {
      const r = await fetch(`/api/calendly/${action}`, { method: "POST", headers: { ...(await authHeaders()), "content-type": "application/json" }, body: JSON.stringify(token ? { token } : {}) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || `Couldn't reach Calendly (${r.status}).`);
      return body;
    },

    payStatus: async () => {
      const r = await fetch("/api/pay/status");
      if (!r.ok) throw new Error(`Couldn't check payments (${r.status}).`);
      return r.json();
    },
    payAction: async (action, k) => {
      const r = await fetch(`/api/pay/${action}`, { method: "POST", headers: { ...(await authHeaders()), "content-type": "application/json" }, body: JSON.stringify(k ? { key: k } : {}) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) throw new Error(j?.error || `Couldn't reach Stripe (${r.status}).`);
      return j;
    },

    relayStatus: () => relayApi("status", "GET"),
    relayConnect: async () => (await relayApi("connect")).url,
    relayRefresh: async today => (await relayApi("refresh", "POST", { today })).snapshot,
    relayAthlete: async (id, today) => (await relayApi("athlete", "POST", { id, today })).workouts,
    relayDisconnect: async () => { await relayApi("disconnect"); },

    listPhotos: async () => {
      const [cs, ss] = await Promise.all([sb.from("photo_clients").select("*").order("name"), sb.from("photo_sets").select("*").order("date", { ascending: false })]);
      return {
        clients: photoRow(cs).map((x: any): PhotoClient => ({ id: x.id, name: x.name, due: x.due || undefined, post: x.post, archived: x.archived, relayId: x.relay_id || undefined })),
        sets: photoRow(ss).map((x: any): PhotoSet => ({ id: x.id, clientId: x.client_id, date: x.date, note: x.note, front: x.front || undefined, side: x.side || undefined, back: x.back || undefined, extra: x.extra })),
      };
    },
    savePhotoClient: async x => { photoRow(await sb.from("photo_clients").upsert({ id: x.id, name: x.name, due: x.due ?? null, post: x.post, archived: x.archived, ...(x.relayId ? { relay_id: x.relayId } : {}) })); },
    savePhotoSet: async x => { photoRow(await sb.from("photo_sets").upsert({ id: x.id, client_id: x.clientId, date: x.date, note: x.note, ...Object.fromEntries(POSES.map(p => [p, x[p] ?? null])), ...(x.extra ? { extra: x.extra } : {}) })); },
    deletePhotoSet: async id => { photoRow(await sb.from("photo_sets").delete().eq("id", id)); },
    deletePhotoClient: async id => { photoRow(await sb.from("photo_clients").delete().eq("id", id)); },
    uploadPhoto: async jpeg => (await (await photoFile("", { method: "POST", body: jpeg })).json()).key,
    loadPhoto: async key => (await photoFile("/" + key)).blob(),
    deletePhoto: async key => { await photoFile("/" + key, { method: "DELETE" }); },

    deleteClient: async cid => {
      const r = await sb.rpc("delete_client", { p_client: cid });
      if (r.error) throw new Error(/delete_client/.test(r.error.message) && /function|exist|schema/.test(r.error.message)
        ? "Deleting clients isn't switched on yet: run supabase/migrations/009_safety.sql in Supabase." : r.error.message);
      return (r.data as string) || "";
    },
    reportError: async e => {
      // best effort: a crash report must never cause another one
      try { await sb.from("app_errors").insert({ message: e.message.slice(0, 500), stack: e.stack?.slice(0, 4000) ?? null, page: e.page?.slice(0, 300) ?? null, device: e.device?.slice(0, 300) ?? null, version: e.version?.slice(0, 40) ?? null }); } catch { /* ignore */ }
    },
    listErrors: async () => {
      const r = await sb.from("app_errors").select("*").order("at", { ascending: false }).limit(300);
      if (r.error && /app_errors/.test(r.error.message)) return []; // 009_safety.sql not run yet
      return must(r).map((x: any): AppError => ({ id: x.id, userId: x.user_id || undefined, at: x.at, message: x.message, stack: x.stack || undefined, page: x.page || undefined, device: x.device || undefined, version: x.version || undefined }));
    },
    clearErrors: async ids => { if (ids.length) must(await sb.from("app_errors").delete().in("id", ids)); },

    listMobilityChecks: async cid => {
      const r = await sb.from("mobility_checks").select("*").eq("client_id", cid).order("date", { ascending: false }).order("created_at", { ascending: false }).limit(100);
      if (r.error && /mobility_checks/.test(r.error.message)) return []; // 008_mobility.sql not run yet
      return must(r).map((x: any): MobilityCheck => ({ id: x.id, clientId: x.client_id, date: x.date, results: x.results || {}, note: x.note || undefined, createdAt: x.created_at }));
    },
    addMobilityCheck: async m => {
      const r = await sb.from("mobility_checks").upsert({ id: m.id, client_id: m.clientId, date: m.date, results: m.results, note: m.note ?? null });
      if (r.error && /mobility_checks/.test(r.error.message) && /exist|schema/.test(r.error.message)) throw new Error("The mobility check isn't switched on yet. Euro needs to run supabase/migrations/008_mobility.sql.");
      must(r);
    },

    listInvites: async () => {
      const r = await sb.from("invites").select("*").order("created_at", { ascending: false }).limit(200);
      if (r.error && /invites/.test(r.error.message)) return []; // 004_invites.sql not run yet
      return must(r).map(toInvite);
    },
    createInvite: async i => {
      for (let tries = 0; tries < 5; tries++) {
        const r = await sb.from("invites").insert({ code: inviteCode(), email: i.email?.trim().toLowerCase() || null, name: i.name.trim(), settings: i.settings, program: i.program ?? null }).select().single();
        if (r.error?.code === "23505") continue; // code collision: try another
        if (r.error && /invites/.test(r.error.message) && /exist|schema/.test(r.error.message)) throw new Error("Invites aren't switched on yet: run supabase/migrations/004_invites.sql in Supabase.");
        return toInvite(must(r));
      }
      throw new Error("Couldn't make a unique code. Try again.");
    },
    cancelInvite: async id => { must(await sb.from("invites").update({ status: "cancelled" }).eq("id", id)); },
    previewInvite: async code => {
      const r = await sb.rpc("invite_preview", { p_code: normCode(code) });
      if (r.error) throw new Error(r.error.message);
      const row = (r.data as any[])?.[0];
      return row ? { name: row.name, email: row.email || undefined } : null;
    },
    setInviteEmail: async (code, email) => { await sb.rpc("invite_set_email", { p_code: normCode(code), p_email: email }); },
    claimInvite: async code => {
      const r = await sb.rpc("claim_invite", { p_code: code ? normCode(code) : null });
      if (r.error) { if (/claim_invite/.test(r.error.message)) return null; throw new Error(r.error.message); }
      return (r.data as string | null) || null;
    },
    savePushSubscription: async (endpoint, p256dh, auth, tz) => {
      const r = await sb.rpc("save_push_subscription", { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_tz: tz });
      if (r.error) throw new Error(/save_push_subscription/.test(r.error.message) ? "Notifications aren't switched on yet: run supabase/migrations/006_push.sql in Supabase." : r.error.message);
    },
    deletePushSubscription: async endpoint => { await sb.from("push_subscriptions").delete().eq("endpoint", endpoint); },
    authHeaders: () => authHeaders(),
    emailInvite: async inv => {
      if (!inv.email) throw new Error("Add their email first.");
      // a throwaway client so sending their link never signs the coach out
      const tmp = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "twe-invite-mailer" } });
      const { error } = await tmp.auth.signInWithOtp({ email: inv.email, options: { emailRedirectTo: `${window.location.origin}/join?code=${inv.code}` } });
      if (error) throw new Error(friendlyAuthError(error.message));
    },

    listExercises: async () => must(await sb.from("exercises").select("*").order("name")).map(toEx),
    saveExercise: async e => {
      const row = { name: e.name.trim(), primary_muscles: e.primary, secondary_muscles: e.secondary, equipment: e.equipment, cues: e.cues, video_key: e.videoKey ?? null, youtube_url: e.youtubeUrl ?? null, tags: e.tags, updated_at: new Date().toISOString() };
      const r = e.id
        ? await sb.from("exercises").update(row).eq("id", e.id).select().single()
        : await sb.from("exercises").insert(row).select().single();
      if (r.error?.code === "23505") throw new Error(`"${e.name.trim()}" is already in your library.`);
      return toEx(must(r));
    },
    deleteExercise: async id => { must(await sb.from("exercises").delete().eq("id", id)); },
    uploadVideo: async (file, onProgress) => {
      const headers = await authHeaders();
      const ext = file.name.split(".").pop()?.toLowerCase();
      const type = file.type || (ext === "mov" ? "video/quicktime" : ext === "webm" ? "video/webm" : "video/mp4");
      return new Promise<string>((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open("POST", "/api/videos");
        x.setRequestHeader("authorization", headers.authorization);
        x.setRequestHeader("apikey", headers.apikey);
        x.setRequestHeader("content-type", type);
        x.upload.onprogress = ev => { if (ev.lengthComputable && onProgress) onProgress(Math.round((ev.loaded / ev.total) * 100)); };
        x.onload = () => {
          let body: any = {};
          try { body = JSON.parse(x.responseText); } catch { /* not JSON */ }
          if (x.status >= 200 && x.status < 300 && body.key) resolve(body.key);
          else reject(new Error(body.error || `Upload failed (${x.status}). Check your connection and try again.`));
        };
        x.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
        x.send(file);
      });
    },
    deleteVideo: async k => {
      const headers = await authHeaders();
      await fetch(videoSrc(k), { method: "DELETE", headers }).catch(() => undefined);
    },
  };
}

/* ---------- pick one ---------- */

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY_ = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const store: Store = URL_ && KEY_ ? withOffline(cloudStore(URL_, KEY_)) : demoStore();
