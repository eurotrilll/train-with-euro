/* ---------- Train With Euro · data model ---------- */

export type Role = "coach" | "client";

export type Muscle =
  | "chest" | "back" | "shoulders" | "biceps" | "triceps"
  | "quads" | "hamstrings" | "glutes" | "calves" | "core" | "adductors";

export const MUSCLES: Muscle[] = [
  "chest", "back", "shoulders", "biceps", "triceps",
  "quads", "hamstrings", "glutes", "calves", "core", "adductors",
];

export type Equipment = "dumbbell" | "barbell" | "kettlebell" | "machine" | "cable" | "bodyweight" | "band" | "other";

export interface Profile {
  id: string;
  name: string;
  role: Role;
  email?: string;
  /** The client's answer to "have you filled out my intake form?" (the form is in Jotform) */
  intake?: "done" | "later";
  intakeAt?: string;
}

/** Euro's intake form (Jotform). The client fills it out; the coach matches it before assigning a program. */
export const INTAKE_FORM = { url: "https://form.jotform.com/262427502588058", submissions: "https://www.jotform.com/inbox/262427502588058", title: "range over ego | 2026 training intake" };

/** Clients train in Relay, not here (Dec 2026): where they get it. */
export const RELAY_APP = {
  ios: "https://apps.apple.com/us/app/relay-athletic/id6760289866",
  android: "https://play.google.com/store/apps/details?id=com.relayathletic.app",
};

/** Per-client settings the coach controls. */
export interface ClientSettings {
  clientId: string;
  /** Pain tracking is hidden unless the coach turns it on (or the client taps "Something hurts"). */
  painEnabled: boolean;
  /** Pain limits per area, 0–10. Above the limit, the engine swaps the move. */
  painLimits: { area: string; max: number }[];
  /** Today's readiness / pain changes apply right away when true; otherwise they wait for approval too. */
  autoApplyToday: boolean;
  units: "kg" | "lb";
  /** Smallest weight jump per equipment type, in the client's units. */
  steps: Partial<Record<Equipment, number>>;
  /** Free-text rules shown to the coach, e.g. "no overhead pulling". */
  rules: string;
  /** Coach's labels for grouping clients, e.g. "1:1", "3-Day", "Online" */
  tags?: string[];
  /** Show the "Outside the gym" activity log on the client's home screen */
  trackActivities?: boolean;
  /** Weekly check-in day, 0 = Sunday … 6 = Saturday (default Sunday) */
  checkinDay?: number;
  /** Turn the weekly check-in off for this client */
  checkinsOff?: boolean;
  /** Coach has matched the client's Jotform intake answers */
  intakeMatched?: boolean;
  /** Turn off the mobility check (every 8 weeks by default) */
  mobilityChecksOff?: boolean;
  /** What their body weight should do: drives the "weight flat 3 weeks" flag (off for "maintain") */
  weightGoal?: "lose" | "gain" | "maintain";
  /** Daily protein target in grams, shown in the weekly check-in */
  proteinTarget?: number;
  /** Other emails this client books Calendly sessions with (linked by the coach) */
  bookingEmails?: string[];
}

/** One prescribed exercise inside a workout. */
export interface Rx {
  id: string;
  name: string;
  muscles: Muscle[];
  equipment: Equipment;
  sets: number;
  reps: string;            // "8", "8-10", "30s", "AMRAP"
  load?: number;           // starting weight, client's units
  rpe?: number;            // target RPE
  restSec?: number;
  tempo?: string;
  cue?: string;
  eachSide?: boolean;
  /** Which body areas this move loads, for pain swaps: "knee", "shoulder", "low back"… */
  painAreas?: string[];
  /** Pre-approved swaps, best first. Used for pain and for travel/home mode. */
  swaps?: string[];
  travelSwap?: string;
  /** Accessory = dropped first when time is short. */
  accessory?: boolean;
  /** Locked by the coach: the engine never suggests changes to it. */
  locked?: boolean;
  /** Warm-up / mobility items are not progressed. */
  warmup?: boolean;
  /** Runs, rows, rides: logged as time, distance, heart rate and effort instead of weight and reps. */
  kind?: "cardio";
  /** Cardio target per rep/interval: seconds and/or meters (e.g. 30 min = 1800, 400 m repeat = 400). */
  targetSec?: number;
  targetM?: number;
  /** Mobility: the steps from easiest to hardest. Without one, holds and stretches use the "Find it → Own it → Load it" ladder. */
  ladder?: string[];
  /** Mobility: which step of the ladder this client is on (0 = first). */
  level?: number;
}

export interface Block {
  title: string;
  superset?: boolean;
  items: Rx[];
}

export interface Workout {
  id: string;
  programId: string;
  week: number;   // 1-based
  day: number;    // 1-7, day 1 = program start weekday
  title: string;
  minutes: number;
  note?: string;
  blocks: Block[];
}

export interface Program {
  id: string;
  clientId: string;
  title: string;
  startDate: string; // YYYY-MM-DD
  weeks: number;
  /** When it was added: workouts dated before this don't count as missed (clients who join mid-program) */
  createdAt?: string;
}

export interface Readiness {
  sleep: number;    // 1 (awful) – 5 (great)
  energy: number;   // 1–5
  soreness: number; // 1 (none) – 5 (very sore)
  minutes: number;  // time available today
  location: "gym" | "hotel" | "home";
  pain?: { area: string; score: number }[];
}

export type SessionMode = "normal" | "light" | "short" | "travel";

export interface SetLog {
  weight?: number;
  reps?: number;
  rpe?: number;
  side?: "L" | "R";
  /** Not a working set: a warm-up, a drop set, or (runs) a warm-up or cool-down. Left out of progress and progression. */
  type?: SetType;
  failed?: boolean;
  /** Ticked ✓ by the client. Older logs have no flag: weight + reps counts as done. */
  done?: boolean;
  drop?: { weight?: number; reps?: number };
  /** Cardio: time in seconds, distance in km (kg clients) or miles (lb clients), average heart rate */
  sec?: number;
  dist?: number;
  hr?: number;
}

export type SetType = "warmup" | "drop" | "cooldown";

export interface PainReport {
  rxId: string;
  area: string;
  score: number;
  swappedTo?: string;
}

/** RP-style per-muscle feedback after a session. */
export interface MuscleFeedback {
  muscle: Muscle;
  pump: 0 | 1 | 2 | 3;      // 0 none · 1 mild · 2 good · 3 amazing
  soreness: 0 | 1 | 2 | 3;  // 0 never sore · 1 healed well before · 2 healed just on time · 3 still sore
  workload: 0 | 1 | 2 | 3;  // 0 easy · 1 just right · 2 pushed my limits · 3 too much
  jointPain?: boolean;
}

export interface Session {
  id: string;
  clientId: string;
  workoutId: string;
  date: string;
  readiness?: Readiness;
  mode: SessionMode;
  /** The session as the client actually got it today (after readiness/pain changes). */
  blocks: Block[];
  /** Short list of what changed today and why. */
  todayChanges: string[];
  logs: Record<string, SetLog[]>;
  pain: PainReport[];
  feedback?: MuscleFeedback[];
  note?: string;
  /** Exercises stopped today (pain over the limit with no swap). */
  skipped?: string[];
  /** Client opened pain tracking this session with "Something hurts". */
  painOpened?: boolean;
  /** Lifts: "Full range on every rep?" Short = the weight holds, whatever the reps say. */
  range?: Record<string, "full" | "short">;
  /** First workout back after this many days off (10+): it started lighter */
  comeback?: number;
  /** Mobility moves: how it felt. Easy twice in a row = ready for the next level. */
  feel?: Record<string, Feel>;
  /** When they tapped Start and Finish, for the time on the "Workout done" screen */
  startedAt?: string;
  finishedAt?: string;
  done: boolean;
}

export type Feel = "hard" | "right" | "easy";

/** A change the engine wants to make. Nothing touches the program until the coach approves. */
export type Patch =
  | { type: "sets"; workoutId: string; rxId: string; from: number; to: number }
  | { type: "load"; workoutId: string; rxId: string; from?: number; to: number }
  | { type: "swap"; workoutId: string; rxId: string; from: string; to: string }
  /** Cardio: change the time (seconds) and/or interval count of a run */
  | { type: "cardio"; workoutId: string; rxId: string; fromSec?: number; toSec?: number; fromSets?: number; toSets?: number }
  /** Mobility: move up (or down) a step of the ladder */
  | { type: "level"; workoutId: string; rxId: string; from: number; to: number }
  /** Today's adjusted session, used when the coach wants to OK today's changes first. */
  | { type: "today"; sessionId: string; mode: SessionMode; blocks: Block[] };

export type SuggestionKind = "load" | "volume" | "swap" | "today" | "deload" | "run" | "recovery" | "level";

export interface Suggestion {
  id: string;
  clientId: string;
  createdAt: string;
  kind: SuggestionKind;
  summary: string;
  reason: string;
  patches: Patch[];
  status: "pending" | "approved" | "rejected";
  /** true when it was applied to today's session automatically and only needs a look. */
  autoApplied?: boolean;
  decidedAt?: string;
}

export interface ChangeLogEntry {
  id: string;
  clientId: string;
  at: string;
  by: "coach" | "engine" | "client";
  text: string;
}

export interface FormCheck {
  id: string;
  clientId: string;
  sessionId: string;
  rxId: string;
  exercise: string;
  frames: string[];
  note: string;
  status: "new" | "reviewed";
  coachNote?: string;
  createdAt: string;
}

/** One move in Euro's exercise library: demo video, plain-language cues, muscle map. */
export interface Exercise {
  id: string;
  name: string;
  /** Doing most of the work (red on the muscle map) */
  primary: Muscle[];
  /** Helping or holding position (light red) */
  secondary: Muscle[];
  equipment: Equipment;
  /** One cue per line, plain words */
  cues: string;
  /** Uploaded demo video, served from /api/videos/<videoKey> */
  videoKey?: string;
  youtubeUrl?: string;
  tags: string[];
}

/** Training outside the program: a class, a climb, a swim. Kept simple: what, how long, how hard. */
export const ACTIVITY_TYPES = [
  "Pilates", "Yoga", "Rock climbing", "Swimming", "Boxing", "Kickboxing", "MMA", "Dance class",
  "Run", "Bike", "Hike", "Team sport", "Other",
] as const;

export interface Activity {
  id: string;
  clientId: string;
  date: string;          // YYYY-MM-DD
  type: string;          // one of ACTIVITY_TYPES, or free text for "Other"
  minutes: number;
  intensity: 1 | 2 | 3;  // easy · moderate · hard
  note?: string;
  createdAt?: string;
}

/** A client invite: a code/link the coach shares; the client's setup is applied when they join. */
export interface Invite {
  id: string;
  code: string;            // e.g. 7LFN-LB6A
  email?: string;
  name: string;
  settings: Partial<ClientSettings>;
  program?: { title: string; startDate: string; weeks: number; workouts: Omit<Workout, "id" | "programId">[] };
  status: "pending" | "accepted" | "cancelled";
  createdAt: string;
  acceptedBy?: string;
  acceptedAt?: string;
}

/** Weekly check-in answers. Scales are 1 (bad) – 5 (great), except stress: 1 calm – 5 very stressed. */
export interface CheckInAnswers {
  weight?: number;        // client's units
  sleep?: number;
  energy?: number;
  stress?: number;
  recovery?: number;
  nutrition?: number;
  /** Days this week they hit their protein, 0–7 */
  proteinDays?: number;
  wins?: string;
  hard?: string;
  note?: string;
}

export interface CheckIn {
  id: string;
  clientId: string;
  /** The check-in day this belongs to (YYYY-MM-DD), e.g. that week's Sunday */
  weekOf: string;
  answers: CheckInAnswers;
  status: "new" | "reviewed";
  coachNote?: string;
  createdAt: string;
  reviewedAt?: string;
}

/** The mobility check: a handful of simple tests, every 8 weeks. Lengths are stored in cm. */
export interface MobilityCheck {
  id: string;
  clientId: string;
  date: string;              // YYYY-MM-DD
  results: Partial<Record<string, number>>; // test id (+ ".L"/".R" for sides) → value
  note?: string;
  createdAt: string;
}

/** Something broke on someone's phone: the coach sees it under Problems. */
export interface AppError {
  id: string;
  userId?: string;
  at: string;
  message: string;
  stack?: string;
  page?: string;
  device?: string;
  version?: string;
}

/** A coaching session booked in Calendly. */
export interface Booking {
  id: string;
  clientId?: string;
  email: string;
  name: string;
  eventName: string;
  startAt: string;   // ISO
  endAt: string;
  kind: "in_person" | "virtual";
  location?: string;
  joinUrl?: string;
  status: "booked" | "canceled" | "attended" | "no_show";
  cancelUrl?: string;
  rescheduleUrl?: string;
}

/** The coach's Calendly setup, readable by everyone signed in (no secrets here). */
export interface CalendlyConfig {
  connected?: boolean;
  name?: string;
  schedulingUrl?: string;
  /** Booking pages (event type links) */
  inPersonUrl?: string;
  virtualUrl?: string;
  connectedAt?: string;
}
