> **Superseded by D-016/D-017:** the console has no password gate, cookie or `console-login`. Auth is Supabase Auth + `super_admin` + `aal2`, TOTP at every Approve. The text below is kept only for generic session-hardening background.

# Session management for the console password gate

Source: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html (read 2026-12-08)

## Facts from OWASP
- **Secure** — cookie only over HTTPS. **HttpOnly** — no JavaScript access.
- **SameSite** — session cookies must set `Strict` (preferred) or `Lax`; never `None` without `Secure`.
- **Domain/Path** — don't set `Domain` (host-only); keep `Path` as narrow as possible.
- **`__Host-` prefix** — requires `Secure`, no `Domain`, `Path=/`; **recommended for session IDs** (blocks subdomain forgery and HTTPS downgrade).
- Session IDs need **at least 64 bits of entropy**.
- **Idle timeout:** 2–5 minutes for high-value apps, 15–30 minutes for low-risk apps. **Absolute timeout:** e.g. 4–8 hours for a full working day.
- **Renew the session ID after any privilege change**, especially at login.

## CleanConnect console decision
The console can change production code, so treat it as high value: `__Host-cc_console`, `HttpOnly; Secure; SameSite=Strict; Path=/`, idle 15 min (relaxed from 5 for usability, documented), absolute 8 h, new session id at every login, salted scrypt password hash in the env var, constant-time comparisons, login rate limited (Netlify rate-limit rule). See example 01.
