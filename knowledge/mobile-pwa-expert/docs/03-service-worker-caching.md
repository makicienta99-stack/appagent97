# Service worker lifecycle and caching strategies

Sources:
- https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers
- https://web.dev/learn/pwa/serving
- https://web.dev/learn/pwa/service-workers
- https://developer.mozilla.org/en-US/docs/Web/API/Clients/claim

## Lifecycle (MDN)
1. `navigator.serviceWorker.register('/sw.js')` — scope defaults to the script's folder; put `sw.js` at the site root to control `/`.
2. **install** — precache the app shell with `event.waitUntil(caches.open(v).then(c => c.addAll([...])))`. If any file fails, install fails.
3. **activate** — delete old cache versions; `clients.claim()` takes control of open pages immediately.
4. **fetch** — `event.respondWith(...)` decides where each response comes from.
A new worker waits until all tabs using the old one close, unless it calls `self.skipWaiting()` (then prompt the user to reload to avoid mixed versions).

## Strategies (web.dev "Serving")
| Strategy | Use in CleanConnect |
|---|---|
| Cache only | Versioned, precached app shell assets |
| Network only | `/api/*` (Netlify Functions), Supabase REST/Auth, Stripe — never cache personal or payment data |
| Cache first | Icons, fonts, hashed JS/CSS |
| Network first (fallback to cache) | HTML navigations — fresh when online, the shell offline |
| Stale-while-revalidate | Public service catalogue / price list images |

## Rules
- Only cache `GET` and same-origin `response.ok` responses.
- Bump the cache name (`cc-shell-v7`) on every deploy that changes shell files; delete others on activate.
- Serve `sw.js` with `Cache-Control: no-cache` (Netlify header) so updates are found.
- Offline fallback page for navigations that miss both network and cache.
