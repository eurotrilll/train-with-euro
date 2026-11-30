/* Who's training, who's slipping: numbers for the coach's client list. Pure functions. */
import type { Booking, Program, Session, Workout } from "./types";
import { addDays, workoutDate, ymd } from "./util";

export interface Adherence {
  /** Workouts due in the last 28 days (through today) */
  due: number;
  done: number;
  /** done / due, 0–100, or null when nothing was due yet */
  pct: number | null;
  /** Due before today and not done */
  missed: number;
  /** This program week */
  weekDone: number;
  weekTotal: number;
  lastDone?: string;      // YYYY-MM-DD
  daysSince?: number;
  /** Pain reports in the last 14 days */
  pain: { area: string; score: number; date: string }[];
  /** Consecutive missed workouts, most recent first */
  missStreak: number;
  flag: "ok" | "watch" | "off";
  /** The workout scheduled today, if any */
  today?: { id: string; title: string; status: "done" | "started" | "todo" };
}

/**
 * `bookings`: coaching sessions from Calendly. Ones that have taken place in the last 28 days count as
 * due, attended ones as done, so in-person and virtual clients' adherence includes their sessions.
 */
export function adherence(program: Program | undefined, workouts: Workout[], sessions: Session[], today = new Date(), bookings: Booking[] = []): Adherence {
  const t = new Date(today); t.setHours(0, 0, 0, 0);
  const from = addDays(t, -27);
  const doneIds = new Set(sessions.filter(s => s.done).map(s => s.workoutId));
  const ws = program ? workouts.filter(w => w.programId === program.id) : [];
  // workouts dated before the program was added (a client joining mid-program) aren't owed
  const added = program?.createdAt ? new Date(program.createdAt) : null;
  if (added) added.setHours(0, 0, 0, 0);
  const dated = ws.map(w => ({ w, d: workoutDate(program!.startDate, w.week, w.day) }))
    .filter(x => !added || x.d >= added || doneIds.has(x.w.id))
    .sort((a, b) => a.d.getTime() - b.d.getTime());

  const window = dated.filter(x => x.d >= from && x.d <= t);
  const due = window.length;
  const done = window.filter(x => doneIds.has(x.w.id)).length;
  const missed = dated.filter(x => x.d < t && !doneIds.has(x.w.id)).length;

  let missStreak = 0;
  for (const x of dated.filter(x => x.d < t).reverse()) {
    if (doneIds.has(x.w.id)) break;
    missStreak++;
  }

  const weekStart = program ? (() => {
    const n = Math.floor((t.getTime() - workoutDate(program.startDate, 1, 1).getTime()) / 864e5);
    return Math.max(1, Math.min(program.weeks, Math.floor(n / 7) + 1));
  })() : 1;
  const thisWeek = ws.filter(w => w.week === weekStart);

  const doneSessions = sessions.filter(s => s.done).sort((a, b) => b.date.localeCompare(a.date));
  const lastDone = doneSessions[0]?.date;
  const daysSince = lastDone ? Math.round((t.getTime() - new Date(lastDone + "T00:00:00").getTime()) / 864e5) : undefined;

  const cut = ymd(addDays(t, -13));
  const pain = sessions.filter(s => s.date >= cut)
    .flatMap(s => [...(s.pain || []).map(p => ({ area: p.area, score: p.score })), ...(s.readiness?.pain || []).filter(p => p.score > 0)]
      .map(p => ({ ...p, date: s.date })));

  const now = new Date(today);
  const coached = bookings.filter(b => b.status !== "canceled" && new Date(b.endAt) <= now && new Date(b.startAt) >= from);
  const due2 = due + coached.length, done2 = done + coached.filter(b => b.status === "attended").length;
  const pct = due2 ? Math.round((done2 / due2) * 100) : null;
  const flag: Adherence["flag"] = missStreak >= 3 || (pct != null && pct < 50 && due >= 3) ? "off"
    : missStreak >= 1 || (pct != null && pct < 80) || pain.some(p => p.score >= 4) ? "watch" : "ok";

  const todayW = dated.find(x => x.d.getTime() === t.getTime())?.w;
  const todaySess = todayW && sessions.find(s => s.workoutId === todayW.id);
  const todayOut = todayW && {
    id: todayW.id, title: todayW.title,
    status: todaySess?.done ? "done" as const : todaySess && (todaySess.readiness || Object.keys(todaySess.logs).length) ? "started" as const : "todo" as const,
  };

  return {
    today: todayOut, due: due2, done: done2, pct, missed, weekDone: thisWeek.filter(w => doneIds.has(w.id)).length, weekTotal: thisWeek.length,
    lastDone, daysSince, pain, missStreak, flag,
  };
}
