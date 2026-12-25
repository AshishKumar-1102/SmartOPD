// Never cache an authenticated response, a tracking link, or a medical record.
const cacheName = "smartopd-offline-8";
self.addEventListener("install", (e) =>
  e.waitUntil(
    (async () => {
      await (
        await caches.open(cacheName)
      ).addAll(["/offline.html", "/opd-192.png"]);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith("smartopd-offline-") && k !== cacheName)
          await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  if (
    e.request.method !== "GET" ||
    new URL(e.request.url).origin !== self.location.origin
  )
    return;
  if (e.request.mode === "navigate" && new URL(e.request.url).pathname === "/")
    e.respondWith(fetch(e.request).catch(() => caches.match("/offline.html")));
  else if (new URL(e.request.url).pathname === "/opd-192.png")
    e.respondWith(
      caches.match("/opd-192.png").then((r) => r || fetch(e.request)),
    );
});
self.addEventListener("push", (event) => {
  let m = {};
  try {
    m = event.data.json();
  } catch {}
  event.waitUntil(
    self.registration.showNotification("SmartOPD", {
      body: m.body || "Your place in the queue has changed.",
      icon: "/opd-192.png",
      badge: "/opd-192.png",
      tag: m.tag || "smartopd",
      // The OS chooses the sound, including when the browser is suspended.
      silent: false,
      renotify: true,
      ...(m.twoAhead ? { vibrate: [300, 140, 300, 140, 500] } : {}),
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      for (const client of await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      })) {
        if (
          client.url.startsWith(self.location.origin + "/") &&
          !/#(staff|admin|doctor|display)/.test(client.url)
        ) {
          await client.focus();
          client.postMessage({ action: "tokens" });
          return;
        }
      }
      await self.clients.openWindow("/#tokens");
    })(),
  );
});
