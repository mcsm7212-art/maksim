// NovaFides service worker: one job only. When a page cannot load because there is no signal, it shows a clear
// "No connection" page (/offline.html) instead of the browser's error. The worker keeps nothing else: no personal page,
// no photo, and every page and request goes to the network as before. (For a pro, that page lists today's visits, which
// the Today screen itself keeps in the browser and forgets on sign-out: lib/today-offline.ts.)
const CACHE = 'nf-offline-v2';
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
