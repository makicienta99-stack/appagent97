# Supabase in the architecture

Sources:
- https://supabase.com/docs/guides/api
- https://supabase.com/docs/guides/api/api-keys
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/realtime/postgres-changes
- https://supabase.com/pricing

## Facts
- The Data API (PostgREST) is **generated from the schema**, sits behind key auth, and enforces **RLS**. Default max **1,000 rows** per request.
- Publishable key in the browser is safe only with RLS; the secret key bypasses RLS (Functions only).
- Realtime Postgres Changes respects RLS.
- Free plan: 500 MB database, 50k monthly active users, 2 projects, **pauses after 1 week of inactivity**; Pro is $25/month.

## Architectural consequences
- Authorization lives in the database (policies + column grants), so every client — PWA, Functions acting as the user, future Capacitor app — gets the same rules.
- Prices/fees computed in SQL functions or Functions, never trusted from clients.
- Supabase Edge Functions are **not used** (D-001 keeps server code in Netlify Functions — one place for secrets and logs).
- Plan the Pro upgrade before launch (no pausing, daily backups).
