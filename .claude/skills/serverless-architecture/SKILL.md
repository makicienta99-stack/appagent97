---
name: serverless-architecture
description: "Design CleanConnect features within D-001: static files + Netlify Functions + Supabase + Netlify Blobs, no other servers. Use when deciding where code or data should live."
---

# Serverless architecture (no servers)

| Need | Put it in |
|---|---|
| UI, assets, manifest, service worker | Static files in `public/` (CDN) |
| User data, auth, files, realtime | Supabase (browser uses publishable key + RLS) |
| Anything needing a secret (Claude, GitHub, Stripe) | Netlify Function |
| Work longer than ~50 s | Background function (15 min) + Blobs status + client polling |
| Job state, proposals, rate counters, audit log | Netlify Blobs |
| Scheduled work | Netlify scheduled function |

**Rules:**
- The browser never holds a secret.
- Functions are stateless and idempotent (background functions retry).
- Every design note states the limits it relies on: 60 s sync/streaming, 15 min background, 1024 MB, Free plan credits.
- Reject designs that add a server, container or VM unless a new decision supersedes D-001.
