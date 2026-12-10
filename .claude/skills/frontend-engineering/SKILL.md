---
name: frontend-engineering
description: "Build the CleanConnect front end: semantic HTML, modern CSS, vanilla JS modules (optionally bundled with Vite), supabase-js in the browser. Use for any page, component or client-side logic."
---

# Front-end engineering

- Static files in `public/`. Use ES modules; an optional Vite/esbuild bundle must output into `public/`.
- Semantic HTML first (`<button>`, `<form>`, `<label>`, landmarks); add ARIA only when no native element fits.
- CSS: use the design tokens (`design-system-tokens`), mobile-first layouts with Grid/Flexbox and `clamp()`, `env(safe-area-inset-*)` for notches, and `prefers-reduced-motion` / `prefers-color-scheme`.
- JS: small modules (`js/app.js`, `js/supabase-client.js`, `js/console.js`). No inline scripts (CSP). `fetch('/api/...')` with `credentials: 'same-origin'`.
- Never put a secret in client code. Only the Supabase URL and publishable key are allowed.
- i18n: keep strings in `public/i18n/{en,es}.json` (console: `console/public/i18n/en.json`) and set `<html lang>` on language change.
- Handle loading, empty, error and offline states on every screen.
