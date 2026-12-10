# Managing user data (profiles trigger) and signing out

Sources:
- https://supabase.com/docs/guides/auth/managing-user-data
- https://supabase.com/docs/guides/observability/advisors (shows the trigger pattern)
- https://supabase.com/docs/guides/troubleshooting/dashboard-errors-when-managing-users-N1ls4A
- https://supabase.com/docs/guides/auth/signout
- https://supabase.com/docs/guides/database/postgres/row-level-security (see also ../supabase-integration-expert/docs/02-row-level-security.md)

**How this note was read (2026-12-09):** `supabase.com` was blocked (403); facts are from search-result excerpts. **UNVERIFIED** = not seen in an excerpt.

## Profiles + trigger
- Official pattern: a `public.profiles` table referencing `auth.users`, and a trigger on `auth.users` that inserts a profile row whenever a user is inserted (`handle_new_user`, `security definer`).
- The Managing User Data page and the Advisors page use `set search_path = public`; the troubleshooting article uses `set search_path = ''` with schema-qualified names (`public.profiles`). CleanConnect uses the stricter `''`.
- Without `security definer` the trigger runs as `supabase_auth_admin`, which cannot write to `public` (community explanation).
- Trigger is `after insert on auth.users for each row`.
- CleanConnect rule: the trigger never copies a role from user-supplied metadata; `role` always takes the column default `'customer'` (D-019: customer, cleaner, admin, super_admin).
- **UNVERIFIED:** whether a failing trigger blocks sign-up (it does in my experience: the sign-up errors with "Database error saving new user"); keep the trigger trivial.

## Sign out
- `supabase.auth.signOut({ scope })`: `local` (this session), `others` (all other sessions), `global` (all). The JS reference mirror says plain `signOut()` signs out the current session; the current signout guide says global is the JS default and Dart/Kotlin default to local. The excerpts conflict: pass `scope` explicitly.

## Auth rate limits
See note 01: 2 built-in emails per hour per project; 30 requests per 5 minutes per IP for sign-up/sign-in endpoints. Change them at the dashboard (https://supabase.com/docs/guides/auth/rate-limits/change). Plan for custom SMTP before launch.
