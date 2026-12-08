# Netlify as the only server (D-001): architectural facts

Sources:
- https://docs.netlify.com/build/functions/overview/
- https://docs.netlify.com/build/functions/background-functions/
- https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- https://docs.netlify.com/manage/routing/headers/

## Facts that shape designs
- Sync and streaming functions: **60 s**; streaming body ≤ 20 MB. Background functions: **15 min**, 202 immediately, retried at +1 and +2 minutes → handlers must be idempotent.
- Functions are stateless; use **Blobs** (key-value, eventual consistency by default, updates propagate within 60 s, `strong` available) or Supabase for state.
- **Custom headers from `netlify.toml` don't apply to function responses** — functions set their own security headers.
- Code-defined rate limits; **Free plan: 2 rules**, 300 credits/month, 15 credits per production deploy (D-003).
- Env vars from `netlify.toml` are build-time only; function secrets are set in the UI/CLI.

## Placement rules
| Need | Place |
|---|---|
| Public pages, assets | Static files in `public/` (CDN) |
| Anything needing a secret (Claude, GitHub, Stripe, Supabase secret key) | Netlify Function |
| User data with per-user access | Supabase table + RLS, called from the browser with the publishable key |
| Work > 60 s | Background function + Blobs job record + polling |
| Small server-side state (jobs, counters, audit) | Netlify Blobs |
| Files (photos) | Supabase Storage with RLS |
