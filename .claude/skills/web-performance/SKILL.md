---
name: web-performance
description: "Keep CleanConnect fast on mid-range phones: Core Web Vitals budgets, bundle size, images, caching. Use when adding assets or dependencies, or when pages feel slow."
---

# Web performance

- **Budgets:** LCP < 2.5 s, INP < 200 ms, CLS < 0.1 on simulated mid-range mobile; JS < 150 KB gzip; first-load CSS < 50 KB.
- **Images:** WebP/AVIF, explicit `width`/`height`, `loading="lazy"` below the fold, responsive `srcset`. Resize uploads in the browser.
- **Fonts:** prefer the system font stack (`-apple-system, BlinkMacSystemFont, "SF Pro", system-ui`), so no web-font download is needed.
- **Liquid Glass effects:** `backdrop-filter` is expensive. Limit it to a few fixed layers, avoid animating it, and provide a solid fallback (`@supports not (backdrop-filter: blur(1px))`).
- Precache the shell in the service worker and use long-cache hashed assets.
- Less bandwidth saves Netlify credits too (20 per GB).
- Check with Lighthouse CI on every proposal; reject regressions over budget.
