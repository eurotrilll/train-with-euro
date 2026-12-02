/* Program library: the coach's saved programs (programs/*.json in the repo, built into the app),
   plus the parser for pasted programs. Assigning one copies it to a client with a start date. */
import type { Block, Program, Workout } from "./types";
import { store } from "./store";
import { uid } from "./util";
import { notify } from "./push";
import { carryOver } from "./carry";
import { convertBlocks, convertSession, convertWorkout, type Units } from "./units";

export interface ProgramFile {
  title: string;
  startDate?: string;
  weeks?: number;
  units?: "kg" | "lb";
  description?: string;
  workouts: { week: number; day: number; title: string; minutes?: number; note?: string; blocks: Block[] }[];
}

export interface LibraryEntry { slug: string; load: () => Promise<ProgramFile> }

// Vite bundles each file separately and only downloads it when the coach opens it.
const files = import.meta.glob<ProgramFile>("/programs/*.json", { import: "default" });

export const LIBRARY: LibraryEntry[] = Object.entries(files)
  .map(([path, load]) => ({ slug: path.split("/").pop()!.replace(/\.json$/, ""), load }))
  .sort((a, b) => a.slug.localeCompare(b.slug));

/** Check a program (pasted or from the library) and turn it into workouts ready to save. */
export function parseProgram(j: any): { title: string; startDate?: string; weeks: number; units?: "kg" | "lb"; workouts: Omit<Workout, "id" | "programId">[] } {
  if (!j || !j.title || !Array.isArray(j.workouts)) throw new Error("Needs a title and workouts.");
  const workouts = j.workouts.map((w: any) => {
    if (!w.week || !w.day || !Array.isArray(w.blocks)) throw new Error("Each workout needs week, day and blocks.");
    return {
      week: Number(w.week), day: Number(w.day), title: String(w.title || "Workout"), minutes: Number(w.minutes || 60), note: w.note,
      blocks: w.blocks.map((b: any) => ({
        title: String(b.title || ""), superset: !!b.superset,
        items: (b.items || []).map((i: any) => ({ equipment: "other", muscles: [], sets: 3, reps: "10", ...i, id: uid() })),
      })),
    };
  });
  if (!workouts.length) throw new Error("The program has no workouts.");
  const weeks = Number(j.weeks) || Math.max(...workouts.map((w: Workout) => w.week));
  return { title: String(j.title), startDate: j.startDate, weeks, units: j.units, workouts };
}

/** Give a program to a client: a fresh copy with its own ids, starting on `startDate`. */
export async function assignProgram(clientId: string, src: any, opts: { startDate: string; title?: string; setUnits?: boolean; from?: string }): Promise<Program> {
  const p = parseProgram(src);
  const title = opts.title?.trim() || p.title;
  let workouts = p.workouts;
  if (p.units) {
    const s = await store.getSettings(clientId);
    if (s.units !== p.units) {
      // A client who hasn't trained yet takes the program's units. Anyone with history keeps theirs,
      // and the program's weights are converted, so every number they see is in one unit.
      const trained = (await store.listSessions(clientId)).some(x => x.done);
      if (opts.setUnits && !trained) {
        await store.saveSettings({ ...s, units: p.units });
        await store.addLog({ clientId, by: "coach", text: `Settings · units ${p.units} (to match ${title})` });
      } else {
        workouts = workouts.map(w => ({ ...w, blocks: convertBlocks(w.blocks, p.units!, s.units) }));
        await store.addLog({ clientId, by: "coach", text: `${title}: weights converted from ${p.units} to ${s.units} (their units)` });
      }
    }
  }
  const prog = await store.createProgram({ clientId, title, startDate: opts.startDate, weeks: p.weeks }, workouts);
  await store.addLog({ clientId, by: "coach", text: `Added program ${title} (${p.weeks} weeks, ${p.workouts.length} workouts, starts ${opts.startDate})${opts.from ? " from " + opts.from : ""}` });
  // workouts they already logged on the new program's days move over onto it
  const [all, sessions] = await Promise.all([store.listWorkouts(clientId), store.listSessions(clientId)]);
  for (const m of carryOver(prog, all, all, sessions)) {
    try {
      await store.moveSession(m.sessionId, m.toWorkoutId);
      await store.addLog({ clientId, by: "coach", text: `Kept what they logged on ${m.date} (${m.from}) as ${m.to} in ${title}` });
    } catch (e) { console.warn("carry over", e); }
  }
  notify(clientId, "New program from Euro", `${title} starts ${opts.startDate}. Open the app to see your first workout.`, "/");
  return prog;
}

/**
 * Where a program should start: its own start date when that's recent or coming up (a program copied
 * from an athlete's Relay calendar keeps its days), otherwise next Monday.
 */
export function defaultStart(p?: { startDate?: string }, from = new Date()): string {
  if (p?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(p.startDate)) {
    const days = (new Date(p.startDate + "T00:00:00").getTime() - from.getTime()) / 864e5;
    if (days > -21 && days < 60) return p.startDate;
  }
  return nextMonday(from);
}

/** Next Monday (or today if it's Monday), as YYYY-MM-DD. */
export function nextMonday(from = new Date()): string {
  const d = new Date(from); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7));
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

/**
 * Switch a client between kg and lb, converting everything already in the app: every workout in their
 * programs and every weight they've logged. Body weights in past check-ins stay as they were typed.
 */
export async function switchClientUnits(clientId: string, from: Units, to: Units): Promise<{ workouts: number; sessions: number }> {
  if (from === to) return { workouts: 0, sessions: 0 };
  const [workouts, sessions] = await Promise.all([store.listWorkouts(clientId), store.listSessions(clientId)]);
  const ws = workouts.filter(w => w.blocks.some(b => b.items.some(i => i.load != null)));
  for (const w of ws) await store.saveWorkout(convertWorkout(w, from, to));
  const ss = sessions.filter(x => Object.values(x.logs).some(a => a.some(l => l && (l.weight != null || l.dist != null))));
  for (const x of ss) await store.saveSession(convertSession(x, from, to));
  await store.addLog({ clientId, by: "coach", text: `Units ${from} → ${to}: converted ${ws.length} workout${ws.length === 1 ? "" : "s"} and ${ss.length} logged session${ss.length === 1 ? "" : "s"}` });
  return { workouts: ws.length, sessions: ss.length };
}

/** Fix a program whose weights were typed in the other unit: convert just this program's workouts. */
export async function convertProgramUnits(clientId: string, workouts: Workout[], from: Units, to: Units, title: string): Promise<number> {
  const ws = workouts.filter(w => w.blocks.some(b => b.items.some(i => i.load != null)));
  for (const w of ws) await store.saveWorkout(convertWorkout(w, from, to));
  await store.addLog({ clientId, by: "coach", text: `${title}: weights converted ${from} → ${to}` });
  return ws.length;
}
