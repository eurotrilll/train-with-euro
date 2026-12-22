/* ---------- Relay → coach dashboard ----------
   Euro's clients still train in Relay. The app's server (worker/relay.ts) reads Relay for him, and these
   pure functions turn Relay's plain-text answers into rows. Relay's text can change: anything that doesn't
   match is skipped and counted, never guessed. */

export interface RelayCounts { scheduled: number; done: number; skipped: number; missed: number }
export interface RelayAthlete {
  id: string;
  name: string;
  /** The coach's own training, shown apart from the clients */
  isCoach: boolean;
  tags: string[];
  programs: string[];
  today: RelayCounts;
  week: RelayCounts;     // last 7 days, today included
  month: RelayCounts;    // last 28 days, today included
  /** The day the last finished workout was planned for (can be ahead of today if they did it early) */
  lastDone?: string;
  next?: { date: string; title: string };
}
export interface RelaySnapshot { at: string; today: string; athletes: RelayAthlete[] }
export interface RelayStatus { connected: boolean; needsReconnect?: boolean; snapshot?: RelaySnapshot }

export interface RelayComment { date: string; who: string; on?: string; text: string; media: boolean }
export interface RelayWorkout {
  id: string; date: string; title: string;
  status: "done" | "skipped" | "started" | "todo";
  /** "28/31 sets logged", "rpe 8/10", "48min"… as Relay says it */
  facts: string[];
  comments: RelayComment[];
}

const none = (): RelayCounts => ({ scheduled: 0, done: 0, skipped: 0, missed: 0 });

type Row = { id: string; name: string; isCoach: boolean; tags: string[]; programs: string[]; counts: RelayCounts; lastDone?: string; next?: { date: string; title: string } };

/** One `search athletes` answer with activity. Throws when it doesn't look like a client list at all. */
export function parseRoster(text: string): { rows: Row[]; skipped: number } {
  const lines = text.split("\n").filter(l => l.startsWith("- "));
  const rows: Row[] = [];
  let skipped = 0;
  for (const line of lines) {
    const who = line.match(/^- (.+?) \[(ath_\w+)\]: (.*)$/);
    const n = who?.[3].match(/ · (\d+) scheduled, (\d+) done, (\d+) skipped, (\d+) missed/);
    if (!who || !n) { skipped++; continue; }
    const head = who[3].slice(0, n.index), tail = who[3].slice(n.index! + n[0].length);
    const cut = head.indexOf(" · ");
    const role = cut < 0 ? head : head.slice(0, cut);
    const programs = cut < 0 ? [] : [...head.slice(cut + 3).matchAll(/(?:^|, )(.+?) \[prog_\w+\]/g)].map(m => m[1]);
    const last = tail.match(/ · last done \w{3} (\d{4}-\d\d-\d\d)/);
    const next = tail.match(/ · next \w{3} (\d{4}-\d\d-\d\d) (.*?) \[wkt_\w+\]/);
    rows.push({
      id: who[2], name: who[1], isCoach: !/^athlete\b/.test(role),
      tags: (role.match(/, tags: (.*)$/)?.[1] || "").split(", ").filter(Boolean),
      programs: [...new Set(programs)],
      counts: { scheduled: +n[1], done: +n[2], skipped: +n[3], missed: +n[4] },
      lastDone: last?.[1], next: next ? { date: next[1], title: next[2] } : undefined,
    });
  }
  const total = text.match(/^(\d+) members? match/m);
  if (!rows.length && (!total || Number(total[1]) > 0)) throw new Error("Relay answered in a way the app doesn't understand.");
  return { rows, skipped };
}

/** Put the three windows (today, 7 days, 28 days) together, one row per client. */
export function buildSnapshot(today: string, at: string, t: { today: string; week: string; month: string }): RelaySnapshot {
  const month = parseRoster(t.month), week = parseRoster(t.week), day = parseRoster(t.today);
  const skipped = Math.max(month.skipped, week.skipped, day.skipped);
  // a client silently missing from the dashboard is worse than an error
  if (skipped) throw new Error(`Relay's answer for ${skipped} client${skipped === 1 ? "" : "s"} couldn't be read.`);
  const counts = (r: { rows: Row[] }, id: string) => r.rows.find(x => x.id === id)?.counts || none();
  return {
    at, today,
    athletes: month.rows.map(({ counts: m, ...r }) => ({ ...r, month: m, week: counts(week, r.id), today: counts(day, r.id) })),
  };
}

const STATUS = /^(completed|skipped|in progress)\b|sets logged/;

/** `get_athlete_calendar`: each workout with its status and comments (exercises are left out). */
export function parseCalendar(text: string): RelayWorkout[] {
  const out: RelayWorkout[] = [];
  let w: RelayWorkout | null = null, comments = false;
  for (const line of text.split("\n")) {
    const head = line.match(/^\w{3} (\d{4}-\d\d-\d\d): (.+) \[(wkt_\w+)\]/);
    if (head) {
      w = { id: head[3], date: head[1], title: head[2], status: "todo", facts: [], comments: [] };
      out.push(w); comments = false; continue;
    }
    if (/^\S/.test(line)) { w = null; continue; }
    if (!w) continue;
    if (/^ {2}comments\b/.test(line)) { comments = true; continue; }
    if (comments) {
      const c = line.match(/^ {4}\w{3} (\d{4}-\d\d-\d\d)(?: \d\d:\d\d)? (.+?)(?: on (.+?))?: (.*)$/);
      if (c) {
        const media = /\(media attached/.test(c[4]);
        // Relay adds a note for AI assistants after "media attached": not something to show
        w.comments.push({ date: c[1], who: c[2], on: c[3], text: c[4].replace(/\s*\(media attached[^)]*\)/, "").trim(), media });
        continue;
      }
      if (/^ {4}/.test(line)) continue;
      comments = false;
    }
    const s = line.trim();
    if (/^ {2}\S/.test(line) && !w.facts.length && w.status === "todo" && STATUS.test(s)) {
      const parts = s.split(", ");
      const sets = s.match(/(\d+)\/\d+ sets logged/);
      w.status = parts[0] === "completed" ? "done" : parts[0].startsWith("skipped") ? "skipped" : parts[0] === "in progress" || (sets && +sets[1] > 0) ? "started" : "todo";
      w.facts = parts.filter(p => /sets logged|^rpe |min$|^total load/.test(p));
    }
  }
  return out;
}

/* ---------- what the coach should look at ---------- */

/** Finished out of what was due (workouts still ahead today don't count against anyone). */
export const pctDone = (c: RelayCounts): number | null => {
  const due = c.done + c.skipped + c.missed;
  return due ? Math.round((c.done / due) * 100) : null;
};
export const leftToday = (a: RelayAthlete) => Math.max(0, a.today.scheduled - a.today.done - a.today.skipped - a.today.missed);

export type RelayFlag = { level: "off" | "watch" | "ok"; why: string };
export function flagFor(a: RelayAthlete): RelayFlag {
  const pct = pctDone(a.month), due = a.month.done + a.month.skipped + a.month.missed;
  if (!a.next) return { level: "off", why: "Nothing scheduled" };
  if (a.week.missed >= 3) return { level: "off", why: `Missed ${a.week.missed} this week` };
  if (pct != null && pct < 50 && due >= 3) return { level: "off", why: "Falling off" };
  if (!a.lastDone) return { level: "watch", why: "Hasn't started" };
  if (a.week.missed) return { level: "watch", why: `Missed ${a.week.missed} this week` };
  if (pct != null && pct < 80) return { level: "watch", why: "Keep an eye" };
  return { level: "ok", why: "On track" };
}
const RANK = { off: 0, watch: 1, ok: 2 } as const;
export const sortByNeed = (list: RelayAthlete[]) =>
  [...list].sort((a, b) => RANK[flagFor(a).level] - RANK[flagFor(b).level] || a.name.localeCompare(b.name));
