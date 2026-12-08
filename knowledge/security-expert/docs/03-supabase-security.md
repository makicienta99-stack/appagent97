# Supabase security essentials

Sources:
- https://supabase.com/docs/guides/api/api-keys
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/deployment/going-into-prod
- https://supabase.com/docs/guides/security/production-checklist
- https://supabase.com/docs/guides/auth/auth-email-passwordless

## Keys
- `sb_publishable_…` — browser-safe **only because RLS is on**. `sb_secret_…` — `service_role`, **bypasses RLS**; server-only. Treat a leaked secret key as full database compromise: rotate in the dashboard, then update the Netlify env var.

## RLS
- Tables created with SQL do not have RLS on by default — check every migration for `enable row level security`.
- No policy = no rows for `anon`/`authenticated`. Review each policy for `to <role>`, `using` vs `with check`, and update policies that forget `with check` (lets users change ownership columns).
- `security definer` functions run as their owner (bypass RLS): keep them in a non-exposed schema, `set search_path = ''`, and check `auth.uid()` inside.
- Column privileges (`grant update (col…)`) stop clients writing protected columns like `price_cents`, `role`, `status`.

## Production checklist themes (Supabase "Going into prod")
The checklist covers **RLS**, **SSL and network restrictions**, **account and organization access (MFA)**, **Auth settings**, and **threat review**. For CleanConnect:
- Enable SSL enforcement; enable MFA on every Supabase dashboard account.
- Auth: email confirmation on; custom SMTP before launch (built-in email is rate limited); OTP expiry ≤ 1 hour (default) and 60 s resend (default).
- Run the **Security Advisor** before each release and fix every RLS warning.
- Add CAPTCHA to sign-in if OTP abuse appears.
