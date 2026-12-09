# Verifying the access token on the server; roles in claims vs a profiles lookup

Sources:
- https://supabase.com/docs/guides/auth/jwts
- https://supabase.com/docs/guides/auth/signing-keys
- https://supabase.com/blog/jwt-signing-keys
- https://supabase.com/changelog/29289-supabase-auth-asymmetric-keys-support-in-2025
- https://supabase.com/docs/guides/auth/jwt-fields
- https://supabase.com/docs/guides/auth/custom-claims-and-role-based-access-control-rbac
- https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook
- https://supabase.com/docs/guides/auth/users
- https://supabase.github.io/splinter/0015_rls_references_user_metadata

**How this note was read (2026-12-09):** `supabase.com` was blocked (403); facts are from search-result excerpts. **UNVERIFIED** = not seen in an excerpt.

## Verifying a token (what the docs recommend)
- The JWT guide says: to verify the signature, **do not implement the algorithms yourself; rely on `supabase.auth.getClaims()`** or a well-regarded JWT library.
- With an **asymmetric signing key**, validation is fast and does not involve the Auth server. Public keys are at `https://<project_ref>.supabase.co/auth/v1/.well-known/jwks.json`.
- With a **symmetric (legacy) secret**, `getClaims()` falls back to `getUser()` (changelog), and the JWKS endpoint returns no keys.
- `getClaims(jwt?)` takes an optional JWT string (JS reference, third-party mirror) and returns `{ data, error }` with the payload typed as required claims plus extras. Passing your own JWKS avoids the network request (changelog; the signature changed across SDKs, so check the installed version).
- `getClaims()` is only for JWTs issued by Supabase Auth.
- `getUser(jwt)` always asks the Auth server (Python reference: "always sends a request to the Auth server for each JWT"). **Inference, not stated in an excerpt:** local `getClaims` verification cannot see a session that was signed out or a user that was deleted, so the token stays valid until `exp`. Existing non-expired tokens stay valid after a key migration (blog).
- **UNVERIFIED:** the REST path `/auth/v1/user` used by `getUser`; default JWT expiry (1 hour in my memory, not read here); whether new projects default to asymmetric keys. Check Project Settings, JWT Keys.
- Only the project URL and the publishable key are needed to call either method. No secret key.

## CleanConnect guard (D-016 item 3, D-017; example `02-require-super-admin.mjs`)
- `getClaims(jwt)` first (signature, expiry; take `sub`, `aal`, `session_id`), then `getUser(jwt)` (session not signed out, user not banned) in parallel with the `profiles.role` read using the caller's own token. A locally verified token alone would be accepted until `exp`, so `getUser` is required.
- Claims must be `aud = 'authenticated'`, `role = 'authenticated'`, `iss = SUPABASE_URL + '/auth/v1'`, else 401.
- `role = 'super_admin'` and `aal = 'aal2'` are both required. aal1 gives 403 `mfa_required`; a missing profile is 403.
- Outage (status >= 500, network error, `AuthRetryableFetchError`, JWKS unreachable) is 503, not 401, so a Supabase incident does not look like a logout.
- Test note: supabase-js caches the JWKS at module level per project URL, so JWKS-outage tests must use a fresh project URL each.

## Where to keep the role
| Option | Facts | CleanConnect choice |
|---|---|---|
| `user_metadata` | Editable by the user without checks; the docs say never use it in RLS or authorization. Splinter lint 0015 is level ERROR. | Never. |
| `app_metadata` / custom claim via Custom Access Token Hook | Written by server or hook; readable with `auth.jwt() -> 'app_metadata' ->> 'role'`. Claims are stale until the token refreshes. The hook is a Postgres function URI `pg-functions://postgres/<schema>/<fn>`, execute granted to `supabase_auth_admin`, revoked from `authenticated`, `anon`; docs advise against `security definer` on it. | Not now: stale role after demotion, more moving parts. |
| `profiles` row read with the user's own token (RLS) | Always current; one extra query; works with any signing key. | **Chosen** for the super_admin gate (rare, high-value calls). |

## Role changes
- Decision D-013: only the leader sets `super_admin`, by hand (SQL in the dashboard or a migration the leader applies). No client or agent path updates `profiles.role`.
- Deleting a user does not invalidate its existing access token (secondary source, **UNVERIFIED** on the official page): revoke sessions first for sensitive removals.
