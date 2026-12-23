// Train With Euro service worker: makes the app installable, opens fast, and shows notifications.
// Pages are always fetched fresh when online; the shell is cached for offline starts.
const CACHE = "twe-shell-v10";
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(["/", "/manifest.webmanifest", "/icons/logo.png"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  const url = new URL(req.url);
  // Videos stream straight from the network (Safari needs real range requests)
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Plain pages (privacy, terms, start, pay) load from the network; they must never replace the app's cached shell
  if (/^\/(privacy|terms|start|pay)(\.html)?\/?$/.test(url.pathname)) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok && (req.mode === "navigate" || req.url.includes("/assets/"))) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req.mode === "navigate" ? "/" : req, copy));
      }
      return res;
    }).catch(() => caches.match(req.mode === "navigate" ? "/" : req).then(r => r || Response.error()))
  );
});

// Notifications from the app's server (worker/index.ts)
self.addEventListener("push", e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { title: "Train With Euro", body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(m.title || "Train With Euro", {
    body: m.body || "", icon: "/icons/icon-192.png", badge: "/icons/favicon.png", tag: m.tag, data: { url: m.url || "/" },
  }));
});
// Tap → open (or bring forward) the app on the right screen
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(self.location.origin) && "focus" in c) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
