# Example 01: a good decision record

## ADR-EX-1 (illustrative; real decisions are numbered in docs/decisions.md) — Enforce the 24-hour reschedule rule in the database

**Status:** Proposed (architect), awaiting leader acceptance
**Date:** 2026-12-09

**Context.** Customers may reschedule a booking only if it starts more than 24 hours from now. The PWA calls Supabase directly with the publishable key (D-001), so any rule enforced only in the browser can be bypassed with a crafted request. A Netlify Function could enforce it, but then the table must deny direct updates, adding a Function (and a 60 s-limited hop) for a one-line rule.

**Decision.** Enforce the rule in the RLS policy's `with check` on `bookings` (`scheduled_at > now() + interval '24 hours'` and status in `requested`, `confirmed`), with `grant update (scheduled_at, status)` only. The UI shows the same rule for guidance.

**Consequences.**
- + One source of truth that every client obeys; no new Function, no extra deploy.
- + Covered by pgTAP tests (owner ok ≥ 24 h, blocked < 24 h, stranger blocked).
- − Error surfaces as a generic RLS violation; the PWA maps it to `booking.error.too_soon`.
- − If the policy later needs pricing (late fees), move to a Function and supersede this record.
