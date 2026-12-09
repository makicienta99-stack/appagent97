# Supabase Auth: email + password

Sources:
- https://supabase.com/docs/guides/auth/passwords
- https://supabase.com/docs/guides/auth/auth-password-reset (listed by the search tool under the same title; not opened)
- https://supabase.com/docs/guides/auth/rate-limits

**How this note was read (2026-12-09):** `supabase.com` is blocked in the agent session (HTTP 403 from the proxy), so these facts come from search-result excerpts of the official pages, not from the full pages. Items marked **UNVERIFIED** were not in any excerpt; re-check them on the source page when the host is allowed.

## Facts
- Sign up: `supabase.auth.signUp({ email, password, options: { emailRedirectTo } })`. The official example passes `options.emailRedirectTo` for the confirmation step.
- Sign in: `supabase.auth.signInWithPassword({ email, password })`.
- Forgot password: `supabase.auth.resetPasswordForEmail(email, { redirectTo })` sends the reset email; `redirectTo` is where the user lands.
- On the reset page the user is signed in by the recovery link; then `supabase.auth.updateUser({ password: newPassword })` sets the new password.
- `updateUser({ email })` changes the email and needs a signed-in user (source: a third-party mirror, **UNVERIFIED** on the official page).
- Confirmation and reset emails need an SMTP server to be configured (excerpt of the password guide). The built-in email provider is limited to **2 emails per hour on every plan** (rate-limits page excerpt). Custom SMTP lifts that.
- Sign-ups, sign-ins and the `signup`, `recover`, `resend`, `magiclink`, `otp`, `user` endpoints share a default of **30 requests per 5 minutes per IP** (rate-limits page excerpt). A GitHub issue claims the limit may not block exactly at the threshold; treat as unconfirmed.
- **UNVERIFIED:** whether "Confirm email" is on by default for new projects; whether `signUp` for an already-registered confirmed email returns an obfuscated user (anti-enumeration) rather than an error; the default minimum password length and the leaked-password-protection setting (Pro plan?). Check the dashboard's Auth settings.

## CleanConnect notes
- WCAG 2.2 SC 3.3.8 (accessible authentication): allow paste and password managers (`autocomplete="current-password"` / `"new-password"`), no cognitive tests.
- Never log passwords or tokens; show one generic error for bad credentials.
- The reset flow needs a dedicated page (e.g. `/reset-password`) whose URL is in the redirect allow list (see note 02).
