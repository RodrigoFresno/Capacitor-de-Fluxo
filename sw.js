/* Flux Capacitor service worker.
   ROOT CAUSE of the home-screen black screen: the old worker was
   CACHE-FIRST for everything, including index.html. A standalone
   launch was served the previous build (the v10 black tap-gate)
   from cache indefinitely - deleting/re-adding the home-screen icon
   does not clear the standalone container's storage on iOS, and the
   update check could be starved by the very page it was trapping.
   Fix: code (navigation/index, sprites-*.js, manifest) is
   NETWORK-FIRST with no-cache revalidation and cache only as an
   offline fallback; static art is cache-first; sounds bypass. */
const CACHE = 'flux-capacitor-v15';
const ASSETS = ['./', 'index.html', 'manifest.webmanifest', 'icon.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      /* Cache each asset independently: addAll is atomic, so one 404
         (e.g. an icon that moved) used to fail the whole install and
         leave the old cache-first worker in control forever. */
      .then(c => Promise.all(ASSETS.map(u => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

function isCode(url, request) {
  if (request.mode === 'navigate') return true;
  const p = url.pathname;
  return p.endsWith('/') || p.endsWith('.html') || p.endsWith('.js') ||
         p.endsWith('.webmanifest') || p.endsWith('manifest.json');
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('.mp3')) return; // sons sempre da rede, sem interceptar
  if (e.request.method !== 'GET') return;

  if (isCode(url, e.request)) {
    /* Network-first, revalidating past the HTTP cache (GitHub Pages
       sends max-age=600): a new build is picked up on the very next
       launch; the cache copy is only an offline fallback. */
    e.respondWith(
      fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(e.request, { ignoreSearch: true })
          .then(r => r || caches.match('index.html', { ignoreSearch: true })))
    );
    return;
  }

  /* Static art/icons: cache-first, fill on miss. */
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(r => r ||
      fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
        return res;
      }))
  );
});
