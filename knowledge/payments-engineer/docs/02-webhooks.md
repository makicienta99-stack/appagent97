# Stripe webhooks

Sources:
- https://docs.stripe.com/webhooks
- https://docs.stripe.com/webhooks/signature

## Facts from the docs
- Verify every event with **`stripe.webhooks.constructEvent(rawBody, signatureHeader, endpointSecret)`** using the **raw** request body (any JSON re-serialisation breaks the signature) and the `Stripe-Signature` header. Endpoint secrets start `whsec_`.
- On failure return **400**. On success **return a 2xx quickly**, before slow work.
- The signature includes a timestamp; the default tolerance is **5 minutes** (replay protection).
- Events can be **delivered more than once** — make handlers idempotent (store processed `event.id`).
- **Order is not guaranteed** — re-fetch the object or check its current status instead of assuming sequence.
- Failed deliveries are **retried for up to 3 days** with exponential backoff (live mode).
- Verbatim Node shape from the docs:
```js
app.post('/webhook', express.raw({type: 'application/json'}), (request, response) => {
  const sig = request.headers['stripe-signature'];
  let event;
  try { event = stripe.webhooks.constructEvent(request.body, sig, endpointSecret); }
  catch (err) { response.status(400).send(`Webhook Error: ${err.message}`); return; }
  switch (event.type) { case 'payment_intent.succeeded': /* ... */ break; default: console.log(`Unhandled event type ${event.type}`); }
  response.send();
});
```

## Netlify Function version
In a modern Function, `await req.text()` gives the raw body. Events CleanConnect handles: `checkout.session.completed` (mark booking paid), `account.updated` (cleaner `charges_enabled`/`payouts_enabled`), `charge.refunded`, `charge.dispute.created`. Writes use the Supabase secret key (platform action) inside the Function only.
