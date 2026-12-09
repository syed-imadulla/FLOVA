// FLOVA is no longer an installable web app (get the Android app from the website instead).
// Browsers that installed the old web app fetch this file on their next visit: it deletes the old
// caches, unregisters itself and reloads open pages, so they see the current website.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.registration.unregister();
      const pages = await self.clients.matchAll({ type: "window" });
      pages.forEach((p) => p.navigate(p.url));
    })()
  );
});
