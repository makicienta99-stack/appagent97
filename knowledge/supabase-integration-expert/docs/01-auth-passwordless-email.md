# Supabase Auth: passwordless email (magic link and OTP)

Source: https://supabase.com/docs/guides/auth/auth-email-passwordless (read 2026-12-08)

CleanConnect signs homeowners, hosts and cleaners in with email OTP or magic link (no passwords to store or leak).

## Facts from the docs
- One call sends either a magic link or an OTP: `supabase.auth.signInWithOtp({ email, options })`. It sends a **magic link by default**.
- `options.shouldCreateUser` – the call **signs a new user up by default**. Set `false` to allow only existing users.
- `options.emailRedirectTo` – where the magic link lands, e.g. `https://example.com/welcome`.
- **Redirect allow list:** only the Site URL and the additional redirect URLs set on the dashboard's *URL Configuration* page are allowed destinations. Add every Netlify Deploy Preview pattern you need there, or the link will fall back to the Site URL.
- **To send a 6-digit code instead of a link,** edit the email template to include `{{ .Token }}`. If the template still contains a link, users can still click it.
- New or unconfirmed emails (with confirmations on) get the **Confirm sign up** template; confirmed users get the **Magic link or OTP** template — edit both.
- **Limits:** by default a user can request a link/OTP **once every 60 seconds**, and each link/OTP **expires after 1 hour**.

## Code (verbatim shapes from the docs)
```js
// Step 1: send
const { data, error } = await supabase.auth.signInWithOtp({
  email: 'valid.email@supabase.io',
  options: { shouldCreateUser: false, emailRedirectTo: 'https://example.com/welcome' },
})

// Step 2a: verify a 6-digit code
const { data: { session }, error } = await supabase.auth.verifyOtp({
  email: 'email@example.com', token: '123456', type: 'email',
})

// Step 2b: verify a token hash (from a custom link)
const { error } = await supabase.auth.verifyOtp({ token_hash: 'hash', type: 'email' })
```

## CleanConnect rules
- Use OTP codes in the installed PWA: on iOS a magic link opens Safari, not the home-screen app, so the session lands in the wrong storage. Codes keep the user inside the app.
- Show a 60-second resend countdown that matches the server limit.
- Never call Auth admin APIs from the browser; they need the secret key.
