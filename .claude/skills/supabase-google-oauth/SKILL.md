---
name: supabase-google-oauth
description: "Add Continue with Google to CleanConnect with Supabase Auth: Google Cloud OAuth client, Supabase callback URI, dashboard provider setup, signInWithOAuth, PKCE code exchange, redirect allow list. Use for the Google button or any OAuth provider problem."
---

# Continue with Google (Supabase Auth)

Notes: `knowledge/supabase-auth-engineer/docs/02-google-oauth-pkce-redirects.md`.

- **Google Cloud:** OAuth client of type *Web application*. Authorized redirect URI = `https://<project-ref>.supabase.co/auth/v1/callback` (exact match, no wildcard). The leader creates the client; the client secret goes only into the Supabase dashboard provider settings, never into the repo, Netlify or replies.
- **Supabase dashboard:** enable the Google provider with the client ID and secret; add the app URLs to Redirect URLs (production only, D-014).
- **Browser:** `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + '/' } })`. supabase-js uses PKCE; finish with the library's automatic exchange or `exchangeCodeForSession` (check the installed version's reference first; pass the flow ID if two flows can run in one browser). Then read the session with `getSession` / `onAuthStateChange`.
- Google users get a `profiles` row from the same trigger as password users, with role `user`. A Google email equal to an existing password account: check the dashboard's account-linking behavior before launch (unverified in our notes).
- Roles never come from Google or `user_metadata`; only the leader sets `super_admin` (D-013).
- Test checklist (manual, leader's Google account): consent screen, cancel on Google, return with error params, sign out and back in.
