# Example 03: a good security review report (worked example)

**Change reviewed:** proposal #42 "Let customers reschedule bookings" — `supabase/migrations/20261208_reschedule.sql`, `netlify/functions/reschedule.mts`, `public/js/booking.js`.

## Verdict: FAIL (1 high, 1 medium, 1 low)

| Sev | Finding | Evidence | Fix |
|---|---|---|---|
| High | Customers can move a booking to another customer (A01 Broken Access Control) | Migration adds `create policy "customer updates own" on bookings for update to authenticated using ((select auth.uid()) = customer_id);` — no `with check`, and `grant update on bookings to authenticated` grants **all** columns | Add `with check ((select auth.uid()) = customer_id)`; replace the grant with `grant update (scheduled_at, status) on bookings to authenticated`; add a pgTAP test that updating `customer_id` fails |
| Medium | Error leaks internals (A10) | `reschedule.mts` line 31 returns `e.message` from PostgREST to the browser | Return `{error:'Could not reschedule'}`; log `e.code` server-side without the JWT |
| Low | Reschedule window enforced only in the browser (A06) | `booking.js` blocks changes < 24 h before start; the Function does not | Check `scheduled_at - now() > interval '24 hours'` in the policy or Function |

## Checked and fine
- RLS stays enabled; no `security definer` functions added; no secrets (ran `02-secret-scan.mjs`: 0 hits).
- Function verifies the Supabase JWT by forwarding it (RLS applies); no use of the secret key.
- CSP unchanged; no new third-party scripts; lockfile unchanged.

Handoff → orchestrator: send the High and Medium fixes to supabase-integration-expert and agent-console-engineer; re-review after the pgTAP test is added.
