---
name: netlify-platform
description: "Configure the Netlify platform for CleanConnect on the Free plan: netlify.toml, builds, ignore command, env vars, headers/CSP, Blobs, credits, rollbacks. Use for any build, deploy or hosting configuration."
---

# Netlify platform (Free plan, D-003)

**Credits:** 300 per month (hard limit).
- Production deploy: 15
- Deploy Preview: 0
- Web requests: 2 per 10,000
- Bandwidth: 20 per GB

That allows about 20 deploys a month at most. Batch changes.

**`netlify.toml`:**
- `publish = "public"`, `command = "node scripts/build-agents.mjs"`, functions in `netlify/functions`.
- `ignore = "git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- public/ netlify/ scripts/ .claude/agents/ netlify.toml package.json package-lock.json"` (exit 0 = skip the build).
- Headers: CSP (`default-src 'self'`; `connect-src` adds the Supabase URL and wss), HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`; `Cache-Control: no-cache` for `sw.js`.

**Env vars:** set them in the UI, scoped to Functions:
`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`, `AGENT_DAILY_TOKEN_BUDGET`; the console project also gets `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` (not secret). Never set `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET` or `SUPABASE_SECRET_KEY` (D-016).

**Blobs:** `getStore("jobs" | "proposals" | "ratelimits" | "audit")`. Use `consistency: "strong"` when reading status right after a write.

**Rollback:** Netlify instant rollback in Deploys, then `git revert`.

**Release report:** include the credits used and remaining.
