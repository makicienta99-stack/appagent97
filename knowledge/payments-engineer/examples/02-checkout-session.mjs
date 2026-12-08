// Example 02: create a Checkout Session as a destination charge with the real stripe SDK.
// Runnable offline: `node 02-checkout-session.mjs` (Stripe's HTTP is replaced by a fake fetch).
import Stripe from 'stripe';
import { quote } from './01-fees.mjs';

export async function createCheckout(stripe, booking, siteUrl) {
  const q = quote(booking.price_cents);              // price from the DB row, never from the request
  return stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [
      { quantity: 1, price_data: { currency: 'usd', unit_amount: q.price_cents, product_data: { name: booking.service_name } } },
      { quantity: 1, price_data: { currency: 'usd', unit_amount: q.booking_fee_cents, product_data: { name: 'Booking fee' } } },
    ],
    payment_intent_data: {
      application_fee_amount: q.application_fee_cents,
      transfer_data: { destination: booking.cleaner_stripe_account },
      metadata: { booking_id: booking.id },
    },
    metadata: { booking_id: booking.id },
    success_url: `${siteUrl}/bookings/${booking.id}?paid=1&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl}/bookings/${booking.id}`,
  }, { idempotencyKey: `checkout-${booking.id}-${booking.attempt}` });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  let sent;
  const fakeFetch = async (url, init) => {
    sent = { url: String(url), headers: new Headers(init.headers), body: new URLSearchParams(init.body) };
    return new Response(JSON.stringify({ id: 'cs_test_1', object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), { status: 200, headers: { 'content-type': 'application/json', 'request-id': 'req_1' } });
  };
  const stripe = new Stripe('sk_test_' + 'x'.repeat(24), { httpClient: Stripe.createFetchHttpClient(fakeFetch), maxNetworkRetries: 0 });
  const booking = { id: 'b_123', attempt: 1, price_cents: 16000, service_name: 'Standard clean', cleaner_stripe_account: 'acct_1Cleaner' };
  const session = await createCheckout(stripe, booking, 'https://cleanconnect.example');

  assert.equal(session.id, 'cs_test_1');
  assert.equal(sent.url, 'https://api.stripe.com/v1/checkout/sessions');
  const b = sent.body;
  assert.equal(b.get('mode'), 'payment');
  assert.equal(b.get('line_items[0][price_data][unit_amount]'), '16000');
  assert.equal(b.get('line_items[1][price_data][unit_amount]'), '800');
  assert.equal(b.get('payment_intent_data[application_fee_amount]'), '3200');
  assert.equal(b.get('payment_intent_data[transfer_data][destination]'), 'acct_1Cleaner');
  assert.equal(sent.headers.get('idempotency-key'), 'checkout-b_123-1');
  console.log('example 02: destination-charge Checkout Session params via stripe SDK — passed');
}
