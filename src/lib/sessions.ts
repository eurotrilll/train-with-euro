/* ---------- Train With Euro · coaching sessions (booked in Calendly) ----------
   In person 1:1 and virtual 1:1 clients book from the app; bookings sync in from Calendly; the coach
   marks each one attended or no-show, and attended sessions count toward adherence. Pure functions. */
import type { Booking, CalendlyConfig } from "./types";

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Which booking buttons a client gets, from their tags ("In person 1:1", "Virtual 1:1"). */
export function bookingKinds(tags: string[] = []): { inPerson: boolean; virtual: boolean } {
  const t = tags.map(norm);
  return { inPerson: t.some(x => /\bin ?person\b/.test(x)), virtual: t.some(x => /\bvirtual\b/.test(x)) };
}

/** The client's booking links, with their name and email filled in on Calendly's page. */
export function bookingLinks(c: CalendlyConfig, tags: string[], who: { name?: string; email?: string }): { kind: Booking["kind"]; label: string; url: string }[] {
  const k = bookingKinds(tags);
  const fill = (base: string) => {
    const u = new URL(base);
    if (who.name) u.searchParams.set("name", who.name);
    if (who.email) u.searchParams.set("email", who.email);
    return u.toString();
  };
  const out: { kind: Booking["kind"]; label: string; url: string }[] = [];
  if (k.inPerson && c.inPersonUrl) out.push({ kind: "in_person", label: "Book in person", url: fill(c.inPersonUrl) });
  if (k.virtual && c.virtualUrl) out.push({ kind: "virtual", label: "Book a virtual session", url: fill(c.virtualUrl) });
  return out;
}

const live = (b: Booking) => b.status !== "canceled";

/** Their next session that hasn't finished yet. */
export const nextBooking = (bs: Booking[], now = new Date()) =>
  bs.filter(b => b.status === "booked" && new Date(b.endAt) > now).sort((a, b) => a.startAt.localeCompare(b.startAt))[0];

/** Sessions that have ended and still need Attended / No-show (last 30 days). */
export const needsAttendance = (bs: Booking[], now = new Date()) =>
  bs.filter(b => b.status === "booked" && new Date(b.endAt) <= now && now.getTime() - new Date(b.startAt).getTime() < 30 * 864e5)
    .sort((a, b) => b.startAt.localeCompare(a.startAt));

/** Attendance over the last `days`: sessions that took place (or should have) and how many were attended. */
export function sessionStats(bs: Booking[], now = new Date(), days = 28): { due: number; attended: number; noShow: number } {
  const from = now.getTime() - days * 864e5;
  const past = bs.filter(b => live(b) && new Date(b.endAt) <= now && new Date(b.startAt).getTime() >= from);
  return { due: past.length, attended: past.filter(b => b.status === "attended").length, noShow: past.filter(b => b.status === "no_show").length };
}

export const kindLabel = (k: Booking["kind"]) => (k === "virtual" ? "Virtual" : "In person");

/** "Tue, Dec 2 · 6:00 PM" in this device's time */
export const sessionWhen = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} · ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
};

/** Same calendar day on this device */
export const sameDay = (iso: string, d = new Date()) => new Date(iso).toDateString() === d.toDateString();
