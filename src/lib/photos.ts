/* ---------- progress photos: front, side and back, every 4 weeks (coach only) ---------- */
import { addDays, fromYmd, ymd } from "./util";

export const POSES = ["front", "side", "back"] as const;
export type Pose = (typeof POSES)[number];
export const EVERY_DAYS = 28;

export interface PhotoClient {
  id: string;
  name: string;
  /** When the first set is due (nothing = not planned yet) */
  due?: string;
  /** OK to post? "" = not asked yet */
  post: "" | "no" | "noface" | "yes";
  archived: boolean;
}
export type PhotoSet = { id: string; clientId: string; date: string; note: string } & Partial<Record<Pose, string>>;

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
