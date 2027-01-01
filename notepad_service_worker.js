// NOTEPAD_SERVICE_WORKER.JS: retired. The app no longer stores its own copy of any file, so
// it always loads what is fresh online. This file stays only so phones that still have the
// old worker download it, delete every stored copy, and remove the worker.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => self.registration.unregister())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((cs) => cs.forEach((c) => c.navigate(c.url)))
  );
});
