/* Lets the scoreboard open and work without internet after the first visit. */
const CACHE = 'rpl-offline';
const FILES = ['./', 'index.html', 'style.css', 'engine.js', 'app.js', 'sync.js', 'backup.js', 'manifest.webmanifest',
  'assets/web/group.webp', 'assets/web/poster.webp', 'assets/web/kings.webp', 'assets/web/royals.webp',
  'assets/web/strikers.webp', 'assets/web/super.webp', 'assets/web/legends.webp', 'assets/web/elite.webp', 'assets/web/icon-192.png',
  'assets/web/thumb-kings.webp', 'assets/web/thumb-royals.webp', 'assets/web/thumb-strikers.webp', 'assets/web/thumb-super.webp',
  'assets/web/thumb-legends.webp', 'assets/web/thumb-elite.webp'];

/* One saved copy per file, whatever its ?v= number, so an old version can never be mixed in. */
const keyFor = url => { const u = new URL(url); return u.origin + u.pathname; };

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => Promise.all(FILES.map(f =>
      fetch(f, { cache: 'reload' }).then(res => res.ok && cache.put(keyFor(new URL(f, self.registration.scope)), res)).catch(() => {})
    ))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

/* Online: always the newest file (and keep a copy). Offline or slow: the saved copy. */
function networkFirst(request) {
  const key = keyFor(request.url);
  const online = fetch(request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); }
    return res;
  });
  const timeout = new Promise((_, reject) => setTimeout(reject, 4000));
  return Promise.race([online, timeout]).catch(() =>
    caches.match(key).then(hit => hit || caches.match(keyFor(new URL('index.html', self.registration.scope))).then(page => (request.mode === 'navigate' && page) || online))
  );
}

/* Fonts: show the saved copy straight away and refresh it in the background. */
function staleWhileRevalidate(request) {
  return caches.open(CACHE).then(cache => cache.match(request).then(hit => {
    const fresh = fetch(request).then(res => { if (res.ok || res.type === 'opaque') cache.put(request, res.clone()); return res; });
    return hit || fresh;
  }));
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return; /* the Google Sheet calls are POST and are left alone */
  const url = new URL(request.url);
  if (url.origin === location.origin) event.respondWith(networkFirst(request));
  else if (/(^|\.)(googleapis|gstatic)\.com$/.test(url.hostname)) event.respondWith(staleWhileRevalidate(request));
});
