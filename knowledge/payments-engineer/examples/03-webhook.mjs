// Example 03: Netlify Function for Stripe webhooks — raw body, signature check, idempotency by event.id.
// Runnable: `node 03-webhook.mjs` (signatures are generated locally with the SDK's test helper).
import Stripe from 'stripe';

export function makeHandler({ stripe, endpointSecret, processed, markPaid }) {
  return async (req) => {
    const raw = await req.text();                                   // raw body: required for the signature
    let event;
    try { event = stripe.webhooks.constructEvent(raw, req.headers.get('stripe-signature') ?? '', endpointSecret); }
    catch { return new Response('Invalid signature', { status: 400 }); }
    if (processed.has(event.id)) return new Response('ok (duplicate)', { status: 200 });
    if (event.type === 'checkout.session.completed' && event.data.object.payment_status === 'paid') {
      await markPaid(event.data.object.metadata.booking_id, event.data.object.id);
    }
    processed.add(event.id);                                        // production: unique row in Supabase
    return new Response('ok', { status: 200 });
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const stripe = new Stripe('sk_test_' + 'x'.repeat(24));
  const secret = 'whsec_' + 'y'.repeat(32);
  const paid = [];
  const handler = makeHandler({ stripe, endpointSecret: secret, processed: new Set(), markPaid: async (id, cs) => paid.push([id, cs]) });
  const payload = JSON.stringify({ id: 'evt_1', object: 'event', type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', metadata: { booking_id: 'b_123' } } } });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret });
  const post = (body, sig) => new Request('https://x/api/stripe-webhook', { method: 'POST', body, headers: { 'stripe-signature': sig } });

  assert.equal((await handler(post(payload, header))).status, 200);
  assert.equal((await handler(post(payload, header))).status, 200, 'duplicate delivery accepted');
  assert.deepEqual(paid, [['b_123', 'cs_1']], 'processed exactly once');
  assert.equal((await handler(post(payload.replace('paid', 'unpaid'), header))).status, 400, 'tampered body rejected');
  assert.equal((await handler(post(payload, 't=1,v1=deadbeef'))).status, 400, 'bad signature rejected');
  const old = stripe.webhooks.generateTestHeaderString({ payload, secret, timestamp: Math.floor(Date.now() / 1000) - 600 });
  assert.equal((await handler(post(payload, old))).status, 400, 'older than 5-minute tolerance rejected');
  console.log('example 03: webhook signature, tolerance and idempotency — passed');
}
