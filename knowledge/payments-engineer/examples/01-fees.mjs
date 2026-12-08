// Example 01: server-side fee math in integer cents (15% commission + 5% booking fee).
// Runnable: `node 01-fees.mjs`
export const COMMISSION_BPS = 1500;   // 15.00 %
export const BOOKING_FEE_BPS = 500;   // 5.00 %

// Round half up on integer cents; inputs must be safe integers.
const pct = (cents, bps) => Math.floor((cents * bps + 5000) / 10000);

export function quote(priceCents) {
  if (!Number.isSafeInteger(priceCents) || priceCents <= 0) throw new RangeError('price must be positive integer cents');
  const bookingFee = pct(priceCents, BOOKING_FEE_BPS);
  const commission = pct(priceCents, COMMISSION_BPS);
  return {
    price_cents: priceCents,
    booking_fee_cents: bookingFee,
    total_cents: priceCents + bookingFee,              // what the customer pays
    application_fee_cents: commission + bookingFee,    // platform's share (Stripe fees come out of this)
    cleaner_payout_cents: priceCents - commission,     // transferred to the connected account
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const q = quote(16000);                       // $160 standard clean (docs/01-business-model.md)
  assert.deepEqual(q, { price_cents: 16000, booking_fee_cents: 800, total_cents: 16800, application_fee_cents: 3200, cleaner_payout_cents: 13600 });
  for (const p of [1, 99, 12345, 16000, 99999, 250050]) {
    const x = quote(p);
    assert.equal(x.total_cents, x.application_fee_cents + x.cleaner_payout_cents, `money conserved at ${p}`);
  }
  assert.equal(quote(12345).booking_fee_cents, 617);   // 617.25 -> 617
  assert.equal(quote(12350).booking_fee_cents, 618);   // 617.5 -> 618 (half up)
  assert.throws(() => quote(160.5)); assert.throws(() => quote(-1)); assert.throws(() => quote('16000'));
  console.log('example 01: integer-cent fees, money conserved — passed');
}
