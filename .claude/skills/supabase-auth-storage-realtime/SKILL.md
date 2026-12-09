---
name: supabase-auth-storage-realtime
description: "Implement Supabase Auth basics (email OTP / magic link), Storage (before/after photos) and Realtime (booking status) in the CleanConnect PWA with supabase-js. Use for sign-in, uploads or live updates."
---

# Supabase Auth, Storage and Realtime

- Client: `createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)`. Both values are public; RLS protects the data. Bundle supabase-js (no CDN) so CSP `script-src 'self'` holds.
- **Auth:** `signInWithOtp({ email })` for passwordless sign-in. Email + password, Google, `profiles`, roles and token checks in Functions belong to `supabase-auth-engineer` (skills `supabase-auth-email-password`, `supabase-google-oauth`, `role-based-access-supabase`). Listen with `onAuthStateChange`. The redirect URL must be the Netlify domain.
- **Storage:** bucket `booking-photos`, private, with paths `<booking_id>/<uuid>.webp`. Resize and compress in the browser before upload; serve with signed URLs.
- **Realtime:** subscribe to `bookings` changes filtered by the user's id. RLS applies to Realtime too.
- The service worker never caches Supabase requests.
- Free plan: 50,000 monthly active users, 1 GB storage. The project pauses after 1 week of inactivity, so keep the pilot active or upgrade before launch.
