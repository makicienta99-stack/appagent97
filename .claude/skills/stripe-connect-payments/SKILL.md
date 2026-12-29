---
name: stripe-connect-payments
description: "Build CleanConnect payments with Stripe Connect in Netlify Functions: pro onboarding, checkout, 15% commission + 5% booking fee, payouts, refunds, webhooks. Use for any money-handling code."
---

# Stripe Connect payments (phase 2)

- **Accounts:** Express connected accounts for pros, created in a Function; onboarding through Account Links. Store `stripe_account_id` on `cleaner_profiles` (written by a Function, never by the client).
- **Charge:** Checkout Session or PaymentIntent for job price + 5% booking fee. `application_fee_amount` = 15% commission + booking fee. `transfer_data.destination` = the pro's account. Authorize at booking; capture on completion.
- **Amounts** always come from the database (cents), never from the request body.
- **Webhooks:** `/api/stripe-webhook` verifies the signature with `STRIPE_WEBHOOK_SECRET` against the raw body, and is idempotent (store processed event ids in Blobs). Handle `checkout.session.completed`, `payment_intent.succeeded`, `charge.refunded`, `account.updated`.
- **Refunds and disputes:** refunds come out of the platform fee first (follow the guarantee policy in `docs/01-business-model.md`). Use Radar for fraud screening.
- **Fees to model:** card 2.9% + 30¢; Connect payout 0.25% + 25¢; $2 per monthly active account when the platform sets pricing.
- **Secrets:** `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` live in Netlify env vars only. Use test mode until launch.
- Confirm Florida sales-tax handling with the leader's CPA before configuring Stripe Tax.
