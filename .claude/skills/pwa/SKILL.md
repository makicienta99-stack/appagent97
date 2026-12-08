---
name: pwa
description: "Make CleanConnect an installable PWA on iPhone and Android: manifest, service worker caching, install prompts, iOS Add to Home Screen hint, web push. Use for any manifest, service worker or install work."
---

# PWA

- **Manifest** (`public/manifest.webmanifest`): `name`, `short_name`, `id`, `start_url`, `scope`, `display: "standalone"`, `theme_color`, `background_color`, icons at 192/512 plus a maskable 512, `screenshots` (narrow + wide), `shortcuts`. Link it from every page; add `apple-touch-icon` at 180 px.
- **Service worker** (`public/sw.js`, served with no-cache):
  - precache the app shell and `/offline.html`
  - stale-while-revalidate for shell assets
  - cache-first with expiry for images
  - **network-only** for `/api/*` and all Supabase requests
  - version the cache name and delete old caches in `activate`
- **Android:** capture `beforeinstallprompt` and show our own Install button at a good moment (after a first booking); track `appinstalled`.
- **iOS:** there is no prompt API. Show a Share → Add to Home Screen hint only when not running standalone. iOS 26 opens Home Screen sites as web apps by default.
- **Push:** on iOS 16.4+, push works only after the app is installed and the permission request comes from a user tap. Use VAPID keys; store subscriptions in Supabase with RLS.
- Design for iOS limits: no background sync, evictable storage, no background location.
