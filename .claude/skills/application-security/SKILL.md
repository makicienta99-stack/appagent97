---
name: application-security
description: "Threat-model and secure CleanConnect: OWASP Top 10, the console password gate, sessions, CSRF, CSP, input validation, safe errors. Use when reviewing any Function, auth flow or console change."
---

# Application security

**Console password gate:**
- Store only a `CONSOLE_PASSWORD_HASH` (scrypt with a random salt) and compare with `crypto.timingSafeEqual`.
- Session cookie: HMAC-signed with `SESSION_SECRET`, `HttpOnly; Secure; SameSite=Strict; Max-Age=28800`.
- Lockout after 10 failures for 15 min (Blobs counter), plus the platform rate-limit rule (5/min).

**CSRF:** `SameSite=Strict` + a required `X-CC-CSRF` header + an `Origin` check on every state-changing request.

**Input validation:** validate every request body against a schema; reject unknown fields; set length limits.

**Errors:** generic messages to clients; details go to logs without secrets or personal data.

**Headers:** strict CSP (`script-src 'self'`, no inline), HSTS, `frame-ancestors 'none'`, `no-store` on `/api/*`.

**Authorization:** every console function verifies the session first. Data access relies on RLS, not client checks.

**Dependencies:** keep them minimal and pinned; `npm audit`; Dependabot.

**Threat-model questions for each change:** who can call this? With what input? What do they gain? How is it logged?
