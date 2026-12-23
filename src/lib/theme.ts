/* Dark mode for the coach's side. Clients and the sign-in page keep their own look.
   Dark unless the coach picked light; the choice is saved on this device. The colors are in styles.css. */
export type Theme = "dark" | "light";
const KEY = "twe-theme";
const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };

export const coachTheme = (): Theme => (saved() === "light" ? "light" : "dark");
export const showTheme = (t: Theme) => { document.documentElement.dataset.theme = t; };

/** Before we know who's signed in: only a device the coach has used starts dark, so it doesn't flash white. */
export const bootTheme = () => { if (saved() === "dark") showTheme("dark"); };
export function setCoachTheme(t: Theme) {
  try { localStorage.setItem(KEY, t); } catch { /* private window: lasts until the app closes */ }
  showTheme(t);
}
