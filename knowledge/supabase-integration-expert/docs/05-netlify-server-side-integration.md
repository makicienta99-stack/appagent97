# Calling Supabase from Netlify Functions (server side)

Sources:
- https://docs.netlify.com/extend/install-and-use/setup-guides/supabase-integration/
- https://docs.netlify.com/build/functions/get-started/
- https://supabase.com/docs/guides/api/api-keys

## Facts from the docs
- The Netlify **Supabase integration** connects a Supabase project to a Netlify site and **creates site environment variables** for the values you provide (visible under *Project configuration > Environment variables*). `netlify dev` injects them locally.
- Frameworks need the **prefixed public** variables for browser code; anything without the prefix stays server-side.
- Functions read variables at runtime with `Netlify.env.get("NAME")` (or `process.env.NAME`).
- The secret key (`sb_secret_…`) bypasses RLS: only in Functions, never in `public/`.

## Two server-side patterns
1. **Act as the user (preferred).** Forward the user's access token so RLS still applies:
   `createClient(url, publishableKey, { global: { headers: { Authorization: 'Bearer ' + userJwt } } })`.
2. **Act as the platform (only when needed)** — e.g. a Stripe webhook marking a booking paid. Use the secret key, scope the query tightly, and never return raw rows to the caller.

## Rules
- Validate input before any write; compute prices server-side (`price_cents` never comes from the browser).
- Return generic error messages; log details without tokens.
- See example 03 (runnable): a Function that forwards the user JWT and never touches the secret key.
