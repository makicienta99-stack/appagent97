---
name: secrets-management
description: "Keep CleanConnect secrets out of the browser, the repo and the logs: Netlify env vars, rotation, secret scanning, leak response. Use whenever a key, token or password is involved."
---

# Secrets management

- **Secrets** live only in Netlify env vars scoped to Functions: `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` (fine-grained, D-004), `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.
- **Public by design:** the Supabase URL and the publishable key (`sb_publishable_…`). The secret key (`sb_secret_…`) never reaches the browser.
- **Never:** commit `.env*`; log `process.env`; put a secret in an error message, a client bundle, `agents.json` or a console proposal.
- **Scanning:**
  - gitleaks in CI
  - grep the built `public/` for `sk-ant-`, `github_pat_`, `sb_secret_`, `sk_live_`, `-----BEGIN`
  - console proposals containing these patterns are rejected
- **Rotation:** GitHub token every 90 days; Anthropic key and session secret on any suspicion of a leak.
- **Leak response:** revoke → rotate → redeploy → check the audit log → record what happened in `docs/decisions.md` if a process changes.
- Set a monthly spend limit on the Anthropic workspace.
