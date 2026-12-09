# 02 — PWA Installability: iPhone, Android, and When to Use Capacitor

## 1. Baseline requirements (all platforms)

These are from MDN's *Making PWAs installable*:

1. **HTTPS.** The app must be served over `https` (or from `localhost` / `127.0.0.1` during development). Netlify provides HTTPS automatically.
2. **A web app manifest** linked from every page with `<link rel="manifest" href="/manifest.webmanifest">`. Chromium browsers require:
   - `name` or `short_name`
   - `icons`, including **192 px and 512 px** icons
   - `start_url`
   - `display` and/or `display_override` (use `"standalone"`)
   - `prefer_related_applications` set to `false` or left out
3. **A service worker.** MDN notes it is *not* strictly required for installability, but we need one for offline support, fast repeat loads and web push.

### Recommended `manifest.webmanifest`

```json
{
  "name": "CleanConnect — South Florida Cleaning",
  "short_name": "CleanConnect",
  "id": "/",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "orientation": "portrait",
  "background_color": "#ffffff",
  "theme_color": "#0E7C86",
  "lang": "en-US",
  "description": "Book trusted cleaners in Miami-Dade, Broward and Palm Beach.",
  "categories": ["lifestyle", "business"],
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ],
  "screenshots": [
    { "src": "/screens/home-narrow.png", "sizes": "1080x1920", "type": "image/png", "form_factor": "narrow" },
    { "src": "/screens/home-wide.png", "sizes": "1920x1080", "type": "image/png", "form_factor": "wide" }
  ],
  "shortcuts": [
    { "name": "Book a clean", "url": "/book?source=shortcut" },
    { "name": "My bookings", "url": "/bookings?source=shortcut" }
  ]
}
```

`screenshots` make Chrome on Android show a richer install dialog. `shortcuts` appear when the user long-presses the app icon.

### HTML `<head>` essentials

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0E7C86">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">
<meta name="apple-mobile-web-app-title" content="CleanConnect">
```

Do **not** set `maximum-scale=1` or `user-scalable=no`: blocking zoom is an accessibility failure (see doc 05).

## 2. Android (Chrome, Samsung Internet, Edge)

- When the criteria above are met, Chrome offers **Install app** in its menu and fires the `beforeinstallprompt` event. We can intercept that event and show our own "Install CleanConnect" button at a good moment, for example after a first booking is confirmed:

  ```js
  let deferred;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; showInstallButton(); });
  installButton.onclick = async () => { deferred.prompt(); await deferred.userChoice; deferred = null; };
  window.addEventListener('appinstalled', () => track('pwa_installed'));
  ```

- An installed PWA on Android gets a WebAPK: a real launcher icon, an entry in the app drawer, and push notifications that behave like native ones.
- **Google Play listing without native code:** wrap the PWA as a **Trusted Web Activity** with Bubblewrap or PWABuilder, then verify the domain with `/.well-known/assetlinks.json` on Netlify.

## 3. iPhone / iPad (iOS / iPadOS)

- **There is no `beforeinstallprompt` on iOS.** Users install from the **Share → Add to Home Screen** menu. Since iOS 16.4 this works from Safari, Chrome, Edge, Firefox and Orion (MDN). We should detect iOS and show a short illustrated hint ("Tap Share, then Add to Home Screen"), but only when the app is **not** already running standalone:

  ```js
  const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS && !isStandalone) showIOSInstallHint();
  ```

- **iOS 26 change:** every site added to the Home Screen now opens as a web app by default ("Open as Web App" is on). Before iOS 26 this required a manifest or meta tag. We still ship a full manifest so the app gets the right name, icon, scope and display mode.
- **Web push on iOS** (iOS 16.4 and later) works **only after the user has added the app to the Home Screen**, and the permission request must come from a user gesture. It never works in a Safari tab. The Badging API is also supported for Home Screen apps.
- **iOS limitations to design around:**
  - no Background Sync or Periodic Background Sync
  - service-worker storage can be evicted if the app is unused for a long time, so treat the cache as a cache and Supabase as the source of truth
  - no install prompt API
  - no Web Bluetooth or Web NFC
  - geolocation works only while the app is open (no background location)

## 4. Service worker strategy for CleanConnect

| Request type | Strategy | Why |
|---|---|---|
| App shell (HTML, CSS, JS, icons) | Precache + stale-while-revalidate | Instant loads; works offline |
| `/offline.html` fallback | Precache | Friendly page when the network is down |
| Supabase REST, Auth and Realtime calls | **Network only, never cached** | Personal data and auth tokens must not end up in caches |
| `/api/*` customer-site Netlify Functions (the Agent Console is a separate Netlify project with no service worker, so its requests never reach this one; [D-012](decisions.md#d-012--the-agent-console-is-a-separate-netlify-project-on-its-own-web-address)) | **Network only** | Dynamic, authenticated |
| Images (cleaner avatars) | Cache-first with expiry | Bandwidth |

Version the cache name (`cc-shell-v{build}`) and delete old caches in `activate`. Workbox can generate this setup, or a ~60-line hand-written service worker is enough.

## 5. When a native wrapper (Capacitor) is worth it

Start with the PWA. Plan to wrap it with **Capacitor**, which reuses the same web code inside a native iOS/Android shell, if any of these become requirements:

| Need | PWA on iOS? | Capacitor |
|---|---|---|
| Listing in the **Apple App Store** (discovery, trust for older users) | ✗ | ✓ |
| Cleaner **background location** / geofenced arrival check-in while the app is closed | ✗ | ✓ (plugins) |
| Push without asking iOS users to install to the Home Screen first | ✗ | ✓ (APNs/FCM) |
| Reliable background tasks, offline photo-upload queue | Limited | ✓ |
| Native camera with long video or document scanning, NFC lockbox, Bluetooth smart locks | Partial / ✗ | ✓ |
| Home Screen widgets, Siri shortcuts, Live Activities ("Your cleaner is on the way") | ✗ | ✓ (native code) |
| In-app purchase of digital goods | ✗ | ✓ (cleaning services are physical services, so Stripe is still allowed) |

**Watch out:** Apple App Review guideline 4.2 ("minimum functionality") rejects apps that are just a website in a shell. A Capacitor build must add real native value, such as push, camera checklists or location check-in.

**Recommendation:** MVP = installable PWA (customers + cleaners). Phase 2 = a Capacitor build of the *cleaner* app, where background location, reliable push and photo uploads matter most. Customers can stay on the PWA.

## Sources

- MDN, *Making PWAs installable* — https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- MDN, Web app manifest reference — https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
- MDN, Service Worker API — https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
- WebKit, News from WWDC25 (iOS 26 Home Screen web apps) — https://webkit.org/?p=16993 · heise, iOS 26 web app behavior — https://heise.de/-10749652
- WebKit, Web Push for Web Apps on iOS and iPadOS (16.4) — https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- iOS PWA compatibility notes (Maximiliano Firtman) — https://firt.dev/notes/pwa-ios/
- Capacitor docs — https://capacitorjs.com/docs
- Apple App Review Guidelines §4.2 — https://developer.apple.com/app-store/review/guidelines/#minimum-functionality
