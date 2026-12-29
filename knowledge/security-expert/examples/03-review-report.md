# Example 03: a good security review report (worked example)

**Change reviewed:** proposal #42 "Let customers reschedule bookings", using only paths the console allows: `supabase/migrations/20261208120000_reschedule.sql`, `public/js/pages/booking.js`, `supabase/tests/booking_reschedule.test.sql`. (Functions under `netlify/**` are deny-listed, so a proposal that adds one is rejected before review. Route that to the leader instead.)

## Verdict: FAIL (1 high, 1 medium, 1 low). Approve stays blocked; `role_sql_reviewed` stays false.

| Sev | Finding | Evidence | Fix |
|---|---|---|---|
| High | Any signed-in user can reschedule any booking (A01 Broken Access Control) | Migration line 6: `create function reschedule_booking(p_id uuid, p_at timestamptz) ... security definer` with no `set search_path = ''` and no check that `auth.uid()` is the booking's customer or cleaner. It runs as the owner, so it bypasses RLS; the unpinned search path also allows object hijacking (A05) | Add `set search_path = ''`, schema-qualify every object (`public.bookings`), and start the body with `if not exists (select 1 from public.bookings where id = p_id and (customer_id = (select auth.uid()) or cleaner_id = (select auth.uid()))) then raise exception 'not allowed'; end if;`. Prefer `security invoker` if RLS already allows the update. Add pgTAP: a third user calling it fails |
| Medium | Function callable by anonymous visitors (A01) | Migration line 19: `grant execute on function public.reschedule_booking(uuid, timestamptz) to anon, authenticated;`. Postgres also grants `execute` to `public` by default | `revoke execute on function ... from public, anon;` then `grant execute ... to authenticated;`. Add pgTAP: `anon` gets `permission denied` |
| Low | 24 h window enforced only in the browser (A06 Insecure Design) | `booking.js` line 88 disables the button when `start - now < 24h`; the function does not check | Inside the function: `if (select scheduled_at from public.bookings where id = p_id) - now() < interval '24 hours' then raise exception 'too late'; end if;`. Keep the browser check as UX only; add a pgTAP test for it |

## D-018 role-SQL verdict
The server flags a `.sql` file (and any delete of one) whose content matches `profiles | role | user_role | auth.users | security definer | grant | revoke | alter default privileges | policy/policies | row level security`. Every `supabase/migrations/**` file also needs an explicit security verdict (F36), flagged or not.

**Flagged lines in this change**
| File:line | Match | Why it matters |
|---|---|---|
| `20261208120000_reschedule.sql:6` | `security definer` | Runs with the owner's rights and bypasses RLS (the High finding) |
| `20261208120000_reschedule.sql:19` | `grant` | Widens who can call it (the Medium finding) |
| `20261208120000_reschedule.sql:22` | `policy` (`create policy "customer reads own"`) | Policy change; confirm `using` and `with check` both name the owner |
| `booking_reschedule.test.sql:14` | `role` (`set local role anon;`) | Test only; fine, it proves the revoke |

**When `role_sql_reviewed=true` is justified.** Only when all of these hold, written in the report:
1. I read every flagged line and every other line of every migration in the batch.
2. Each `security definer` function pins `search_path`, checks the caller with `auth.uid()`, and has `execute` revoked from `public`/`anon` unless anonymous access is intended and stated.
3. Each grant is column-scoped or function-scoped to `authenticated` (no `grant all`, nothing on `profiles.role`), and each policy has `using` plus `with check` (D-016).
4. Nothing reads or writes `profiles.role`, `auth.users` or the role-protecting tests (`supabase/tests/**/(profiles|roles)_*`, D-018).
5. A pgTAP test proves each negative case (other user, `anon`, outside the window).
Here 2 and 5 fail, so the flag stays false. Set it with `record_review` (server-side only, D-010); never state it in prose as if it were set.

## Checked and fine
- RLS stays enabled on `bookings`; no new tables; no secrets (`02-secret-scan.mjs`: 0 hits).
- `booking.js` renders with `textContent`, uses only the publishable key and the user's session, adds no third-party scripts, and `public/sw.js`, headers and lockfile are untouched.
- Migration is a prepared file only; the leader applies it to production by hand (D-013).

Handoff → orchestrator: send the High, Medium and Low fixes plus the extra pgTAP cases to supabase-integration-expert; re-review after they land.
