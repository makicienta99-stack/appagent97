# Stripe Connect destination charges

Source: https://docs.stripe.com/connect/destination-charges (read 2026-12-08)

## Facts from the docs
- Use destination charges when customers transact with **your platform** for services provided by **connected accounts**, and you immediately transfer funds to them.
  - The charge is created on the **platform account**.
  - You decide how much goes to the connected account.
  - **The platform balance is debited for Stripe fees, refunds and chargebacks.**
- Checkout Session with a fee and destination (verbatim shape):
```bash
curl https://api.stripe.com/v1/checkout/sessions \
  -u "sk_test_...:" \
  -d "line_items[0][price_data][currency]=usd" \
  -d "line_items[0][price_data][product_data][name]=T-shirt" \
  -d "line_items[0][price_data][unit_amount]=1000" \
  -d "line_items[0][quantity]=1" \
  -d "payment_intent_data[application_fee_amount]=123" \
  -d "payment_intent_data[transfer_data][destination]={{CONNECTED_ACCOUNT_ID}}" \
  -d mode=payment \
  --data-urlencode "success_url=https://example.com/success?session_id={CHECKOUT_SESSION_ID}"
```
- If platform and connected account are in different regions, set `on_behalf_of` (settlement merchant). CleanConnect: US platform and US cleaners — not needed.
- Refunds: `reverse_transfer=true` pulls the money back from the connected account; `refund_application_fee=true` also returns the platform fee.
```bash
curl https://api.stripe.com/v1/refunds -u "sk_test_...:" -d "charge={{CHARGE_ID}}" -d reverse_transfer=true -d refund_application_fee=true
```

## CleanConnect money model
- Customer pays **service price + 5% booking fee**.
- Platform keeps **15% commission of the price + the booking fee** = `application_fee_amount`.
- Cleaner receives the rest. Stripe's processing fee comes out of the platform's share (destination charges).
- All amounts are **integer cents computed server-side** from the booking row, never from the browser.
- Cancellation policy decides `refund_application_fee` (customer cancels > 24 h: full refund incl. fees; late cancel: keep the booking fee).
