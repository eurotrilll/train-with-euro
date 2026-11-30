/* ---------- Train With Euro · crash reports ----------
   When something breaks on someone's phone, a short report goes to the coach's Problems list:
   what broke, on which page, which phone, which version of the app. No-signal errors are skipped
   (the app handles those on its own), and the same problem is only sent once per visit. */
import { store } from "./store";
import { isNetworkError } from "./offline";

const MAX_PER_VISIT = 10;
const sent = new Set<string>();

/** The deployed build (the hash in the app's script name), so a report says which version broke. */
export function appVersion(): string {
  if (typeof document === "undefined") return "dev";
  const src = [...document.querySelectorAll("script[src]")].map(s => (s as HTMLScriptElement).src).find(s => /\/assets\/index-/.test(s));
  return src?.match(/index-([A-Za-z0-9_-]+)\.js/)?.[1] || "dev";
}

/** Noise that isn't the app's fault: browser extensions, a known harmless browser warning, no signal. */
export function ignorable(message: string, stack = ""): boolean {
  if (/ResizeObserver loop|Script error\.?$|^Load failed$|AbortError|The operation was aborted/i.test(message)) return true;
  if (/chrome-extension:|moz-extension:|safari-extension:|safari-web-extension:/.test(stack)) return true;
  return isNetworkError(new Error(message));
}

export function report(err: unknown, where?: string): void {
  try {
    const e = err instanceof Error ? err : new Error(typeof err === "string" ? err : JSON.stringify(err));
    const message = (e.message || String(err)).slice(0, 500);
    if (ignorable(message, e.stack)) return;
    const key = message + "|" + (where || "");
    if (sent.has(key) || sent.size >= MAX_PER_VISIT) return;
    sent.add(key);
    void store.reportError({
      message: where ? `${where}: ${message}` : message,
      stack: e.stack?.slice(0, 4000),
      page: location.pathname + location.search,
      device: navigator.userAgent,
      version: appVersion(),
    }).catch(() => undefined);
  } catch { /* a crash report must never crash */ }
}

let installed = false;
export function installErrorReporting(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", ev => report(ev.error || ev.message));
  window.addEventListener("unhandledrejection", ev => report(ev.reason));
}

/** Test hook */
export const _resetReports = () => sent.clear();
