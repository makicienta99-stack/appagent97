// CleanConnect service worker. Shell is precached; /api/*, every cross-origin request (Supabase) and /auth/* are NEVER cached.
try { importScripts('/sw-manifest.js'); } catch (e) { /* generated at build; dev fallback below */ }
const BUILD = self.CC_BUILD || 'dev';
const PRECACHE = self.CC_PRECACHE || ['/', '/offline', '/css/tokens.css', '/css/app.css', '/i18n/en.json', '/i18n/es.json'];
const SHELL = `cc-shell-${BUILD}`;
const IMAGES = 'cc-img-v1';
const MAX_IMAGES = 60;
const NETWORK_ONLY = [/^\/api\//, /^\/auth\//, /^\/\.netlify\//];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.add('/offline');                                   // required: the offline fallback
    await Promise.all(PRECACHE.filter((u) => u !== '/offline').map((u) => cache.add(u).catch(() => {}))); // the rest is best effort
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('cc-') && k !== SHELL && k !== IMAGES) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => { if (event.data === 'SKIP_WAITING') self.skipWaiting(); });

const cacheable = (res) => res && res.ok && res.status === 200 && res.type !== 'opaque' && !res.redirected;

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;                 // Supabase and other origins: network only
  if (NETWORK_ONLY.some((re) => re.test(url.pathname))) return;    // API, auth callback: network only

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await Promise.race([fetch(req), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 10000))]);
        if (cacheable(res) && PRECACHE.includes(url.pathname)) (await caches.open(SHELL)).put(url.pathname, res.clone());
        return res;
      } catch {
        return (await caches.match(url.pathname)) || (await caches.match('/offline'));
      }
    })());
    return;
  }

  if (req.destination === 'image') {                               // cache first, bounded
    event.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (cacheable(res)) {
        const c = await caches.open(IMAGES); await c.put(req, res.clone());
        const keys = await c.keys(); if (keys.length > MAX_IMAGES) await c.delete(keys[0]);
      }
      return res;
    })());
    return;
  }

  // Shell assets (css, js, json i18n, icons): stale-while-revalidate
  event.respondWith((async () => {
    const hit = await caches.match(req);
    const refresh = fetch(req).then(async (res) => { if (cacheable(res)) (await caches.open(SHELL)).put(req, res.clone()); return res; });
    if (hit) { refresh.catch(() => {}); return hit; }
    return refresh;
  })());
});
