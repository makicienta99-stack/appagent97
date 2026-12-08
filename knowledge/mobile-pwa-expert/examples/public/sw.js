// Example 02: CleanConnect service worker. Shell is precached; navigations are network-first;
// API and Supabase calls are never cached.
const SHELL = 'cc-shell-v1';
const SHELL_FILES = ['/', '/index.html', '/offline.html', '/app.js', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== SHELL) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return; // network only

  if (req.mode === 'navigate') {            // network first, fall back to cached shell, then offline page
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh.ok) (await caches.open(SHELL)).put('/index.html', fresh.clone());
        return fresh;
      } catch {
        return (await caches.match('/index.html')) || caches.match('/offline.html');
      }
    })());
    return;
  }
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req))); // cache first for static assets
});
