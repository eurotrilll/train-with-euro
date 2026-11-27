export const uid = (): string =>
  (globalThis.crypto && "randomUUID" in globalThis.crypto)
    ? globalThis.crypto.randomUUID()
    : "id-" + Math.random().toString(36).slice(2) + Date.now().toString(36);

export const ymd = (d: Date): string =>
  d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");

export const fromYmd = (s: string): Date => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (d: Date, n: number): Date => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

/** Date of a program day. Day 1 = start date. */
export const workoutDate = (startDate: string, week: number, day: number): Date =>
  addDays(fromYmd(startDate), (week - 1) * 7 + (day - 1));

/** Which program week/day a calendar date falls on, or null if outside the program. */
export const programPos = (startDate: string, weeks: number, date: Date): { week: number; day: number } | null => {
  const t = new Date(date); t.setHours(0, 0, 0, 0);
  const n = Math.round((t.getTime() - fromYmd(startDate).getTime()) / 864e5);
  if (n < 0 || n >= weeks * 7) return null;
  return { week: Math.floor(n / 7) + 1, day: (n % 7) + 1 };
};

export const fmtDate = (d: Date, o?: Intl.DateTimeFormatOptions) =>
  d.toLocaleDateString("en-US", o || { weekday: "short", month: "short", day: "numeric" });

export const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
