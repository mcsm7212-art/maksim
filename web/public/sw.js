// NovaFides service worker: one job only. When a page cannot load because there is no signal, it shows a clear
// "No connection" page (/offline.html) instead of the browser's error. It keeps nothing else: no personal page, no
// photo, no data is stored on the phone, and every page and request goes to the network as before.
const CACHE = 'nf-offline-v1';
const OFFLINE = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(OFFLINE, { cache: 'reload' }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('nf-offline-') && k !== CACHE) await caches.delete(k);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // only opening a page (not the app's own data requests, photos or form posts)
  if (req.mode !== 'navigate' || req.method !== 'GET') return;
  event.respondWith((async () => {
    try {
      const early = await event.preloadResponse;
      if (early) return early;
      return await fetch(req);
    } catch {
      const page = await (await caches.open(CACHE)).match(OFFLINE);
      return page || Response.error();
    }
  })());
});
