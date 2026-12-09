---
name: role-based-access-supabase
description: "Roles for CleanConnect: profiles table linked to auth.users, role column the user cannot change, RLS and column grants, and verifying the Supabase access token plus the super_admin role in every Netlify Function with only the publishable key. Use for profiles, roles, gating the Agents page or any admin endpoint."
---

# Role-based access with Supabase

Tested examples: `knowledge/supabase-auth-engineer/examples/01-*` (SQL) and `02-*` (`requireSuperAdmin`). Also apply `row-level-security`, `pgtap-database-tests`, `netlify-functions`, `secrets-management`.

**Database**
- `profiles(id uuid pk references auth.users on delete cascade, role text not null default 'user' check (role in ('user','super_admin')), ...)`, RLS on.
- `revoke all` from `anon, authenticated`, then `grant select` and `grant update (<harmless columns>)`. Never grant update on `role` or `id`; no insert or delete grant.
- Policies: select and update only `(select auth.uid()) = id`, `to authenticated`.
- Create the row with a trigger on `auth.users` (`security definer`, `set search_path = ''`, in a non-exposed schema, execute revoked). It never reads a role from metadata.
- Only the leader sets `super_admin`, by hand (D-013). Never use `user_metadata` for roles.
- Every change ships with a test that proves: reads own row only, cannot change role, cannot insert another profile, anon reads nothing.

**Functions (every request, no exceptions)**
- Read `Authorization: Bearer <access_token>`; none or malformed gives 401.
- Verify with `supabase.auth.getUser(jwt)` (Auth server, catches signed-out users; default for admin gates) or `supabase.auth.getClaims(jwt)` (local, asymmetric signing keys only, valid until `exp`). Never hand-roll JWT code and never trust decoded but unverified claims.
- Then read the caller's own `profiles.role` with the user's token (RLS). `super_admin` required, else 403. DB or Auth outage gives 503 with no upstream detail. Use `requireSuperAdmin` from the example.
- Use only `SUPABASE_URL` and the publishable key. The secret/service_role key is never used or stored for auth (D-013, `secrets-management`).
- Check the role per request, never cache it in the browser or a Blob; the console password (D-011) is an additional gate, not a replacement.
- Return `Cache-Control: private, no-store` on gated responses; log the user id and outcome, never the token.
