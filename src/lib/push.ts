/* Notifications on this phone/computer (Web Push). The server side lives in worker/index.ts. */
import { store } from "./store";

export type PushStatus = "unsupported" | "needs-install" | "off" | "on" | "blocked" | "not-set-up";

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
/** Opened from the home screen (iPhone only allows notifications there) */
export const isInstalled = () => window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

const keyBytes = (b64: string) => {
  const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
};

async function serverKey(): Promise<string | null> {
  try { const r = await fetch("/api/push/key"); if (!r.ok) return null; return ((await r.json()) as { key?: string | null }).key || null; } catch { return null; }
}

export async function pushStatus(): Promise<PushStatus> {
  if (store.mode === "demo") return "unsupported";
  // not set up on the server yet: that's the first thing to fix, whatever this device allows
  const key = await serverKey();
  if (!key) return "not-set-up";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return isIOS() && !isInstalled() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

/** Ask permission, subscribe this device, and save it for the signed-in person. */
export async function enablePush(): Promise<PushStatus> {
  const key = await serverKey();
  if (!key) return "not-set-up";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "blocked" : "off";
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await store.savePushSubscription(j.endpoint, j.keys.p256dh, j.keys.auth, Intl.DateTimeFormat().resolvedOptions().timeZone);
  return "on";
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await store.deletePushSubscription(sub.endpoint).catch(() => undefined); await sub.unsubscribe(); }
}

/**
 * Nudge someone: "coach", or a client's id (coach only). Fire-and-forget: a missed nudge never
 * blocks the action that caused it, and it's a no-op until notifications are set up.
 */
export function notify(to: string, title: string, body?: string, url = "/"): void {
  if (store.mode === "demo") return;
  void store.authHeaders?.().then(h => fetch("/api/push/notify", {
    method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ to, title, body, url }),
  })).catch(() => undefined);
}
