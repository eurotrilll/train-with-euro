/* ---------- progress photos: front, side and back, every 4 weeks (coach only) ---------- */
import { addDays, fromYmd, ymd } from "./util";

export const POSES = ["front", "side", "back"] as const;
export type Pose = (typeof POSES)[number];
export const EVERY_DAYS = 28;

export interface ExtraPhoto { key: string; label: string }
export interface PhotoClient {
  id: string;
  name: string;
  /** When the first set is due (nothing = not planned yet) */
  due?: string;
  /** OK to post? "" = not asked yet */
  post: "" | "no" | "noface" | "yes";
  archived: boolean;
  /** The Relay client this folder was made for */
  relayId?: string;
}
export type PhotoSet = { id: string; clientId: string; date: string; note: string; extra?: ExtraPhoto[] } & Partial<Record<Pose, string>>;

export const shiftDay = (day: string, n: number) => ymd(addDays(fromYmd(day), n));
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
/** One client's sets, newest first */
export const setsOf = (sets: PhotoSet[], id: string) => sets.filter(s => s.clientId === id).sort((a, b) => b.date.localeCompare(a.date));

export interface Due { date?: string; days: number; now: boolean; text: string }
/** `sets` = this client's, newest first */
export function dueFor(c: PhotoClient, sets: PhotoSet[], today: string): Due {
  const date = sets[0] ? shiftDay(sets[0].date, EVERY_DAYS) : c.due;
  if (!date) return { days: Infinity, now: false, text: "Not started" };
  const n = daysBetween(today, date), late = Math.abs(n), d = late === 1 ? "day" : "days";
  return { date, days: n, now: n <= 0, text: n > 0 ? `In ${n} ${d}` : n === 0 ? "Due today" : `${sets[0] ? "Overdue" : "First set late"} ${late} ${d}` };
}

/** Every photo file a set points to */
export const keysOf = (s: PhotoSet): string[] => [...POSES.map(p => s[p]), ...(s.extra || []).map(e => e.key)].filter((k): k is string => !!k);

/* ---------- moving in from the claude.ai photo page ("Save all for my app") ---------- */

export interface ImportSet { date: string; note: string; photos: Partial<Record<Pose, string>>; extra: { data: string; label: string }[] }
export interface ImportClient { name: string; post: PhotoClient["post"]; sets: ImportSet[] }

const isPhoto = (x: unknown): x is string => typeof x === "string" && /^data:image\/[\w.+-]+;base64,/.test(x);
/** Reads the file, or says plainly that it's the wrong one. Clients without photos are left out. */
export function parseImport(text: string): ImportClient[] {
  let j: any;
  try { j = JSON.parse(text); } catch { /* handled below */ }
  if (j?.type !== "twe-progress-photos" || !Array.isArray(j.clients)) throw new Error("That isn't a file from your photo page. Use the one \"Save all for my app\" made.");
  return j.clients.map((c: any): ImportClient => ({
    name: String(c?.name || "").trim().slice(0, 120),
    post: ["no", "noface", "yes"].includes(c?.post) ? c.post : "",
    sets: (Array.isArray(c?.sets) ? c.sets : []).map((s: any): ImportSet => ({
      date: String(s?.date), note: String(s?.note || ""),
      photos: Object.fromEntries(POSES.filter(p => isPhoto(s?.photos?.[p])).map(p => [p, s.photos[p]])),
      extra: (Array.isArray(s?.extra) ? s.extra : []).filter((e: any) => isPhoto(e?.data)).map((e: any) => ({ data: e.data, label: String(e.label || "") })),
    })).filter((s: ImportSet) => /^\d{4}-\d\d-\d\d$/.test(s.date) && (Object.keys(s.photos).length || s.extra.length)),
  })).filter((c: ImportClient) => c.name && c.sets.length);
}

/** The folder this person most likely already has. Only when exactly one fits: "Sam Lee" → "samlee.fit", never a coin toss. */
export function guessFolder(name: string, folders: PhotoClient[]): PhotoClient | undefined {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const same = folders.filter(f => plain(f.name) === plain(name));
  if (same.length) return same.length === 1 ? same[0] : undefined;
  const first = plain(name.split(" ")[0]);
  const near = first.length < 4 ? [] : folders.filter(f => plain(f.name).includes(first));
  return near.length === 1 ? near[0] : undefined;
}

export function dataToBlob(data: string): Blob {
  const cut = data.indexOf(","), bin = atob(data.slice(cut + 1));
  return new Blob([Uint8Array.from(bin, ch => ch.charCodeAt(0))], { type: data.slice(5, data.indexOf(";")) });
}

/** Shrinks to 1600 px and redraws as a JPEG, which also drops the location and everything else the phone stored in it. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((ok, no) => { img.onload = () => ok(); img.onerror = () => no(new Error("This photo type won't open here. Save it as a JPEG and try again.")); img.src = url; });
    const m = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * m); c.height = Math.round(img.naturalHeight * m);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error("Couldn't read that photo."))), "image/jpeg", 0.86));
  } finally { URL.revokeObjectURL(url); }
}
