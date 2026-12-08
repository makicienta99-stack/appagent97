# Example 02: a good brief to an expert (and the handoff it returns)

## Brief → supabase-integration-expert
**Goal:** let a customer change `scheduled_at` on their own booking, only if the booking starts more than 24 hours from now and is `requested` or `confirmed`.
**Decision in force:** D-005 (architect): enforce the 24 h rule in the RLS `with check`, not only in the UI.
**You may edit only:** `supabase/migrations/20261209_reschedule.sql`, `supabase/tests/reschedule.test.sql`.
**Must:** keep RLS on; grant `update (scheduled_at)` only; pgTAP tests for: owner can move ≥ 24 h ahead; owner blocked < 24 h; other user blocked; `price_cents` and `customer_id` not updatable.
**Read first:** `knowledge/supabase-integration-expert/`, `docs/03-architecture.md` (schema).
**Return:** the diff summary, test output, and a `Handoff →` line.

## Returned handoff (what good looks like)
> Migration adds policy "customer reschedules own" (`using` owner, `with check` owner + `scheduled_at > now() + interval '24 hours'` + status in (requested, confirmed)) and `grant update (scheduled_at, status)`. pgTAP: 6 tests, all pass (output attached).
> Handoff → orchestrator: ready for security-expert review; mobile-pwa-expert should show the server error `booking_too_soon` as `booking.error.too_soon`.
