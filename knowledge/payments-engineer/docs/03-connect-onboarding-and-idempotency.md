# Connected account onboarding, payouts and idempotency

Sources:
- https://docs.stripe.com/connect/express-accounts
- https://docs.stripe.com/api/account_links/create
- https://docs.stripe.com/api/idempotent_requests
- https://docs.stripe.com/connect/payouts-connected-accounts

## Onboarding (Express-style, Stripe-hosted)
1. Create the connected account for the cleaner (`POST /v1/accounts`) and save `acct_…` on their profile (server-side).
2. Create an **Account Link** (`POST /v1/account_links` with `account`, `refresh_url`, `return_url`, `type=account_onboarding`) and redirect the cleaner. Links are **single-use and expire** — generate a new one when `refresh_url` is hit.
3. Don't trust the return redirect: wait for `account.updated` and check `charges_enabled` / `payouts_enabled` / `requirements.currently_due`.
4. Only show a cleaner as bookable when `charges_enabled` is true.

## Payouts
Stripe pays connected accounts on their payout schedule (daily/weekly) to their bank; the platform doesn't hold cleaner funds with destination charges.

## Idempotency (from the API reference)
- Send `Idempotency-Key` on POST requests; Stripe returns the **same result for retries with the same key** (keys can be pruned after 24 hours).
- Reusing a key with **different parameters** returns an error.
- CleanConnect key: `checkout-<booking_id>-<attempt>`, `refund-<booking_id>`.
