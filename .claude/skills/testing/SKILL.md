---
name: testing
description: "Test CleanConnect with Vitest (unit and integration with mocked Claude/GitHub/Stripe) and Playwright (mobile end-to-end against Deploy Previews or local netlify dev). Use when writing or running tests for any change."
---

# Testing

- **Unit (Vitest), files in `tests/unit/**` and `tests/helpers/**`: the leader commits them, never propose them through the console (deny-listed). Cases:** price/fee math, `validatePath` allow-list cases, frontmatter parser and model mapping, cookie sign/verify, secret detector, SSE encoder.
- **Integration (`netlify dev` + Vitest, mocked Claude/GitHub/Stripe):**
  - 401 without a session; CSRF header required; lockout after failures
  - proposal rejected for deny-listed paths; approve reads from Blobs
  - background job idempotent on retry
- **End-to-end (Playwright, projects `iPhone 15` + `Pixel 7`):**
  - OTP sign-in (local Supabase Inbucket), book a clean, cleaner accepts, realtime update
  - offline page
  - console login → chat (mocked) → approve
  - use `--trace off` unless debugging
- **PWA assertions:** manifest members present; service worker controls the page; `/api/*` and Supabase responses absent from Cache Storage.
- Tests are deterministic: no live Claude, GitHub or Stripe calls in CI.
- Deploy Previews cost 0 Netlify credits, so run end-to-end tests there when possible; production deploys cost 15.
- A failing test blocks the proposal.
