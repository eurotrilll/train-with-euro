/* The opening animation plays the first time the app is opened (or brought back) each day on a device.
   Add ?intro to the address to watch it again. Saving "never" under this key turns it off on a device. */
const KEY = "twe-opening";
export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

interface Launch { path: string; search: string; lastSeen: string | null; today: string }

/** Only on the front door: someone tapping a notification or resuming a workout goes straight there. */
export function shouldOpen({ path, search, lastSeen, today }: Launch) {
  if (new URLSearchParams(search).has("intro")) return true;
  return (path === "/" || path === "/join") && lastSeen !== today && lastSeen !== "never";
}

/** `resumed`: the app was already open in the background, so ?intro (still in the address) doesn't replay it. */
export function openingDue(resumed = false) {
  let lastSeen: string | null = null;
  try { lastSeen = localStorage.getItem(KEY); } catch { return false; /* can't remember it, so don't replay it on every open */ }
  return shouldOpen({
    path: location.pathname, search: resumed ? "" : location.search, lastSeen, today: dayKey(new Date()),
  });
}
export function openingSeen() {
  try { localStorage.setItem(KEY, dayKey(new Date())); } catch { /* private window */ }
}
