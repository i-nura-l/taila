// TAILA service worker: makes the site installable and quick to reopen.
// - Files with a hash in the name (/_astro/...) and icons: kept after the first visit.
// - Pages: always fresh from the network; the last copy is shown only when offline.
// - Shop data (Supabase) and /api/ are never stored here, so stock is always live.
const VERSION = 'taila-v1';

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

  const immutable = url.pathname.startsWith('/_astro/') || /\.(png|webp|svg|woff2)$/.test(url.pathname);
  if (immutable) {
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

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        return (await cache.match(req, { ignoreSearch: true })) || (await cache.match('/')) || Response.error();
      }
    })());
  }
});
