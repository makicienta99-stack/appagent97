# Environment variables

Sources:
- https://docs.netlify.com/build/environment-variables/overview/
- https://docs.netlify.com/build/environment-variables/get-started/
- https://docs.netlify.com/build/environment-variables/secrets-controller/

## Facts
- Set variables in the UI, CLI (`netlify env:set NAME value --scope functions --secret`) or API. **Scopes:** Builds, Functions, Runtime, Post processing. Values can differ per **deploy context** (production, deploy-preview, branch-deploy, dev).
- **Variables declared in `netlify.toml` are only available at build time** — not to Functions at runtime. Secrets never go in `netlify.toml`.
- **Secret values** ("Contains secret values"): write-only in the UI after saving; Netlify's **secrets scanning** fails the build if a secret value appears in build output or the published files.
- Read-only built-ins: `URL` (main site URL), `DEPLOY_PRIME_URL`, `CONTEXT` (`production`, `deploy-preview`, `branch-deploy`, `dev`), `COMMIT_REF`, `CACHED_COMMIT_REF`.
- Functions read with `Netlify.env.get()`; total function env size is limited (4 KB).

## CleanConnect inventory
| Name | Scope | Secret | Notes |
|---|---|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Builds, Functions | No | Browser-safe |
| `SUPABASE_SECRET_KEY` | Functions | Yes | Bypasses RLS |
| `ANTHROPIC_API_KEY` | Functions | Yes | Set a spend limit in the Claude Console |
| `GITHUB_TOKEN` | Functions | Yes | Fine-grained, one repo (D-004) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Builds + Functions | No | Console guard (D-016). `CONSOLE_PASSWORD_HASH` / session secret are never set |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Functions | Yes | Phase 2 |
Use different Supabase/Stripe keys for Deploy Previews (test project / test mode).
