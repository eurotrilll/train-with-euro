/* The opening animation plays the first time the app is opened each day on a device.
   Add ?intro to the address to watch it again. */
const KEY = "twe-opening";
export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

interface Launch { path: string; search: string; lastSeen: string | null; today: string; reducedMotion: boolean }

/** Only on the front door: someone tapping a notification or resuming a workout goes straight there. */
export function shouldOpen({ path, search, lastSeen, today, reducedMotion }: Launch) {
  if (reducedMotion) return false;
  if (new URLSearchParams(search).has("intro")) return true;
  return (path === "/" || path === "/join") && lastSeen !== today;
}

export function openingDue() {
  let lastSeen: string | null = null;
  try { lastSeen = localStorage.getItem(KEY); } catch { return false; /* can't remember it, so don't replay it on every open */ }
  return shouldOpen({
    path: location.pathname, search: location.search, lastSeen, today: dayKey(new Date()),
    reducedMotion: !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  });
}
export function openingSeen() {
  try { localStorage.setItem(KEY, dayKey(new Date())); } catch { /* private window */ }
}
