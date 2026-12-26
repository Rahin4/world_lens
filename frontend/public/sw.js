/* WorldLens service worker: stale-while-revalidate for API GETs.
   Repeat visits render instantly from cache and refresh quietly in
   the background. Static hashed assets are immutable already, so
   they are left entirely to the HTTP cache. */
const CACHE = 'worldlens-api-v2';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  const isApi = url.pathname.includes('/api/v1/');
  const isGeo = url.pathname.startsWith('/geo/');
  if (!isApi && !isGeo) return;
  // Catalogue/map/series data changes roughly yearly: serve cache
  // instantly, then update it for the next visit.
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: false });
      const network = fetch(req).then((res) => {
        if (res && res.status === 200) cache.put(req, res.clone());
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
