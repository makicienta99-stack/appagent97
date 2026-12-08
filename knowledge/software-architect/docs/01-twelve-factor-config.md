# Twelve-Factor App: config (and the factors that matter for serverless)

Sources:
- https://12factor.net/config (read 2026-12-08)
- https://12factor.net/processes
- https://12factor.net/backing-services

## Facts (Factor III, Config)
- Config is **everything that varies between deploys**: backing-service handles, **credentials to external services**, per-deploy values like the canonical hostname.
- Storing config as constants in code violates twelve-factor: **strict separation of config from code**.
- **Litmus test:** could the codebase be **open-sourced at any moment without compromising any credentials**?
- Internal app config (routes, module wiring) is not "config" — it stays in code.
- Config files outside version control are better than constants but easy to commit by mistake and scattered.
- **Store config in environment variables** — easy to change per deploy, unlikely to be committed, language-agnostic.
- Don't group env vars into named "environments" (dev/staging/…); each var is an **independent, orthogonal control** per deploy.

## Related factors
- **VI Processes:** processes are stateless and share-nothing; persist state in backing services. → Netlify Functions keep no memory between calls; state goes to Supabase or Blobs.
- **IV Backing services:** treat databases and APIs as attached resources swappable by config. → Supabase project, Stripe account, GitHub repo are all selected by env vars (test vs live).

## CleanConnect application
Netlify env vars per deploy context; Deploy Previews point at a test Supabase project and Stripe test mode; the repo passes the litmus test (secret scan in CI).
