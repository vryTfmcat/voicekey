const files = /*FILES*/;
const prefix = 'talkkeys-' + self.registration.scope + '-';
const version = prefix + '/*VERSION*/';
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(version)
      .then((cache) => cache.addAll(files))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== version) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (!url.href.startsWith(self.registration.scope) || event.request.method !== 'GET') return;
  if (url.pathname.endsWith('/')) url.pathname += 'index.html';
  event.respondWith(
    caches.open(version).then(async (cache) => (await cache.match(url.href, { ignoreSearch: true })) || fetch(event.request)),
  );
});
