# Web app manifest and installability

Sources:
- https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
- https://web.dev/learn/pwa/web-app-manifest

## Requirements (MDN, Chromium browsers: Chrome, Samsung Internet, Edge)
The manifest must include:
- `name` or `short_name`
- `icons` with a **192px and a 512px** icon
- `start_url`
- `display` and/or `display_override`
- `prefer_related_applications` `false` or absent

It must be served over **HTTPS**, or from `localhost` / `127.0.0.1` in development (stricter than "secure context": `file://` does not count).

A **service worker is not required** for installability (MDN), but CleanConnect uses one for offline support.

## Linking
Every page must reference the manifest: `<link rel="manifest" href="/manifest.webmanifest">`.

## Where installing works (MDN)
- **Desktop:** Chromium installs PWAs on all desktop OSes. Safari 17+ on macOS Sonoma: *File > Add to Dock* (with or without a manifest). Firefox desktop does not install from a manifest.
- **Android:** only **Chrome (with Google Mobile Services)** and **Samsung Internet** install real **WebAPKs** (launcher, app switcher, system settings). Other browsers add a browser-badged shortcut.
- **iOS/iPadOS:** up to 16.3, only Safari can install. **16.4 and later:** install from the **Share menu** in Safari, Chrome, Edge, Firefox and Orion.

## CleanConnect manifest checklist
- `id: "/"`, `start_url: "/?source=pwa"`, `scope: "/"`, `display: "standalone"`.
- `theme_color` and `background_color` match the Liquid Glass tokens (light) and the splash.
- Icons: 192, 512, and a 512 `"purpose": "maskable"` with the logo inside the safe zone (inner 80%).
- `lang: "en"` plus a Spanish build or `dir`/`lang` per page; keep names short (≤ 12 chars for `short_name` so it isn't truncated under the icon).
- Also add `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">` — iOS uses it for the home-screen icon.
