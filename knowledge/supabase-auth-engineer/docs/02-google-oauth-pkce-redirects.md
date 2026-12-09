# Supabase: Sign in with Google, PKCE, redirect URLs

Sources:
- https://supabase.com/docs/guides/auth/social-login/auth-google
- https://supabase.com/docs/guides/auth/sessions/pkce-flow
- https://supabase.com/docs/guides/auth/redirect-urls

**How this note was read (2026-12-09):** `supabase.com` was blocked (403); facts are from search-result excerpts of these official pages. **UNVERIFIED** = not seen in an excerpt.

## Google setup
- In Google Cloud, create an OAuth client ID of type **Web application**.
- Put the Supabase callback in the client's **Authorized redirect URIs**: `https://<project-ref>.supabase.co/auth/v1/callback`. One doc lists `http://127.0.0.1:54321/auth/v1/callback` for local development.
- `redirect_uri_mismatch` means the Google console URI does not exactly match what Supabase sends (scheme, trailing slash). Wildcards for preview URLs in Google Cloud are risky (third-party).
- Then enable the Google provider in the Supabase dashboard (Authentication, Sign In / Providers) with the client ID and secret. **UNVERIFIED** here: exact menu labels, "skip nonce check", consent-screen publishing status (testing mode limits users). The Google client secret goes into the Supabase dashboard only, never into the repo or Netlify.

## Flow
- `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })` redirects the browser to Google; Google returns to the Supabase callback; Supabase then redirects to your `redirectTo`.
- In the browser, supabase-js uses the **PKCE flow** (code verifier stored client-side; your app receives a `code` and exchanges it with `exchangeCodeForSession`). The official PKCE page says: if two PKCE flows start in the same browser the earlier verifier is overwritten; pass the **flow ID** to `exchangeCodeForSession` to use the correct verifier (flow ID comes from `signInWithOAuth` or the `sb_flow_id` query parameter).
- **UNVERIFIED:** whether `detectSessionInUrl` (default true in supabase-js) exchanges the code automatically on page load; check the supabase-js auth reference before writing a manual `exchangeCodeForSession` call.

## Redirect allow list
- `redirectTo` must match an entry in the dashboard's **Redirect URLs** list; Supabase Auth rejects URLs not on the list and falls back to the Site URL.
- Wildcards are supported for preview URLs (Netlify, Vercel). The docs suggest `**` only for local development and exact paths in production. Glob semantics (`*` stops at `.` and `/`, `**` matches everything) come from a third-party post: **UNVERIFIED**.
- CleanConnect: forks previews and branch deploys are off (D-014), so list only the production URL, the reset page and `http://localhost` for dev. Never `https://**`.
