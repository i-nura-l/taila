// TAILA service worker: makes the site installable and quick to reopen.
// - Files with a hash in the name (/_astro/...): kept after the first visit (they never change).
// - Logo, icons, demo pictures (no hash): shown from the phone at once, refreshed in the
//   background, so a new logo reaches people on their next visit.
// - Pages: always fresh from the network; the last copy is shown only when offline.
//   One copy per page address (not per ?id=...), so the cache does not grow without end.
// - Shop data (Supabase) and /api/ are never stored here, so stock is always live.
const VERSION = 'taila-v2';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (url.pathname.startsWith('/_astro/')) {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  if (/\.(png|webp|svg|jpg|ico)$/.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = await cache.match(req);
      const fresh = fetch(req).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      });
      if (hit) {
        event.waitUntil(fresh.catch(() => undefined));
        return hit;
      }
      return fresh;
    })());
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const key = url.origin + url.pathname; // one offline copy per page, whatever the ?query
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(key, res.clone());
        return res;
      } catch {
        return (await cache.match(key)) || (await cache.match(url.origin + '/')) || Response.error();
      }
    })());
  }
});
