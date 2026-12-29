---
name: role-based-access-supabase
description: "Roles for CleanConnect: profiles table linked to auth.users, role column the user cannot change, RLS and column grants, and verifying the Supabase access token plus the super_admin role in every Netlify Function with only the publishable key. Use for profiles, roles, gating the Agents page or any admin endpoint."
---

# Role-based access with Supabase

Tested examples: `knowledge/supabase-auth-engineer/examples/01-*` (SQL) and `02-*` (`requireSuperAdmin`). Also apply `row-level-security`, `pgtap-database-tests`, `netlify-functions`, `secrets-management`.

**Database**
- `profiles(id uuid pk references auth.users on delete cascade, role user_role not null default 'customer' (enum: customer, cleaner, admin, super_admin; D-019), ...)`, RLS on.
- `revoke all` from `anon, authenticated`, then `grant select` and `grant update (<harmless columns>)`. Never grant update on `role` or `id`; no insert or delete grant.
- Policies: select and update only `(select auth.uid()) = id`, `to authenticated`.
- Create the row with a trigger on `auth.users` (`security definer`, `set search_path = ''`, in a non-exposed schema, execute revoked). It never reads a role from metadata.
- Customer or cleaner is chosen once via RPC `choose_account_type` (only while `account_type_chosen_at` is null; never admin/super_admin). `admin` (customer site, needs aal2, `private.is_admin()`) and `super_admin` (console only, no DB privileges) are set only by the leader, by hand (D-013, D-019). Never use `user_metadata` for roles.
- Every change ships with a test that proves: reads own row only, cannot change role, cannot insert another profile, anon reads nothing.

**Functions (every request, no exceptions)**
- Read `Authorization: Bearer <access_token>`; none or malformed gives 401.
- Run `requireSuperAdmin` from the example (D-016 item 3, D-017). Order: `auth.getClaims(jwt)` (verifies signature and expiry; take `sub`, `aal`, `session_id`; needs asymmetric signing keys), then `auth.getUser(jwt)` (session still valid) in parallel with the `profiles.role` read using the caller's own token (RLS). Never hand-roll JWT code or trust unverified claims.
- Require claims `aud === 'authenticated'`, `role === 'authenticated'`, `iss === SUPABASE_URL + '/auth/v1'`, else 401.
- Require `profiles.role === 'super_admin'` (else 403) AND `aal === 'aal2'` (aal1 gives 403 `{error:'mfa_required'}`). A missing profile row is 403.
- Auth/JWKS/DB outage (status >= 500, network error, `AuthRetryableFetchError`) gives 503, never 401, with no upstream detail.
- Use only `SUPABASE_URL` and the publishable key. The secret/service_role key is never used or stored for auth (D-013, `secrets-management`).
- Check the role per request, never cache it in the browser or a Blob; Approve additionally needs a fresh TOTP code (D-017, replaces the D-011 password).
- Return `Cache-Control: private, no-store` on gated responses; log the user id and outcome, never the token.
