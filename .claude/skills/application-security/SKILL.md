---
name: application-security
description: "Threat-model and secure CleanConnect: OWASP Top 10, the console auth guard (D-016), sessions, CSRF, CSP, input validation, safe errors. Use when reviewing any Function, auth flow or console change."
---

# Application security

**Console auth (D-016/D-017):** no password gate, no `console-login`, no session cookie.
- Supabase Auth sign-in; every console Function runs the guard: verify the bearer JWT against the public JWKS, require the `super_admin` role and `aal2` (MFA).
- TOTP re-check at every Approve (D-011 as amended). Never set `SUPABASE_SECRET_KEY`.
- Platform rate-limit rules: `agent-chat` and `proposal-approve`; everything else uses Blobs counters. Sign-in brute force is limited by Supabase Auth.

**CSRF:** bearer-token auth (no ambient cookies) + an `Origin` check on every state-changing request.

**Input validation:** validate every request body against a schema; reject unknown fields; set length limits.

**Errors:** generic messages to clients; details go to logs without secrets or personal data.

**Headers:** strict CSP (`script-src 'self'`, no inline), HSTS, `frame-ancestors 'none'`, `no-store` on `/api/*`.

**Authorization:** every console function runs the guard first. Data access relies on RLS, not client checks.

**Dependencies:** keep them minimal and pinned; `npm audit`; Dependabot.

**Threat-model questions for each change:** who can call this? With what input? What do they gain? How is it logged?
