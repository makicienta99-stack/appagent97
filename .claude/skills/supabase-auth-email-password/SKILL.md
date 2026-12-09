---
name: supabase-auth-email-password
description: "Implement email + password auth in the CleanConnect PWA with supabase-js: sign up, log in, log out, forgot and reset password, email confirmation, redirect allow list, rate limits. Use for any login, signup or reset-password page or module."
---

# Supabase email + password auth

Notes and tested examples: `knowledge/supabase-auth-engineer/`.

- Browser client: URL + publishable key only. Calls: `signUp({ email, password, options: { emailRedirectTo } })`, `signInWithPassword`, `signOut({ scope: 'local' })` (pass the scope), `resetPasswordForEmail(email, { redirectTo })`, then `updateUser({ password })` on the reset page.
- Every `emailRedirectTo` / `redirectTo` URL must be in the dashboard Redirect URLs list: production URL and `/reset-password` only (D-014: no previews). Never `https://**`.
- Reset page: expect a recovery session from the link; if none, show "link expired" and offer a new one.
- Same message for unknown and known emails on reset and sign-up (no account enumeration). One generic error for bad credentials.
- Limits: built-in email is 2 per hour per project, 30 sign-up/sign-in requests per 5 min per IP. Plan custom SMTP before launch; show a friendly rate-limit message.
- WCAG 3.3.8: allow paste and password managers (`autocomplete="current-password"` / `"new-password"`), no cognitive tests. Copy goes through `ux-writing-bilingual` (EN + ES).
- `user_metadata` (`options.data`) is user-editable: display name only, never a role.
- Never log passwords, tokens or full emails. Never store tokens yourself; supabase-js manages the session. The service worker never caches `/auth/` calls.
- The `profiles` row comes from a trigger (skill `role-based-access-supabase`), not from client code.
