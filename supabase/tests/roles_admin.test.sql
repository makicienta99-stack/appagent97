-- roles_admin.test.sql  (D-018: role-guarding test; agents may never change or delete this file)
-- Proves the admin RPCs of 0400: customer, cleaner, aal1 admin and super_admin are denied; an admin with aal2 is
-- allowed; every write is audited; admins cannot reach roles, prices, memberships or background checks.
-- Run with: supabase test db (pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(69);

-- Fixtures (inserted as the superuser running the test, like the SQL editor). The auth trigger creates the
-- profiles; only id and raw_user_meta_data are used so this also runs on a minimal auth stub.
--   c1, c2 customers   cn customer who has not chosen an account type   k1 approved + listed cleaner
--   k2 draft cleaner   k3 approved but unlisted   k4 suspended   k5 cleaner role, no profile row yet
--   ad admin           sa super_admin
insert into auth.users (id, raw_user_meta_data) values
  ('c1000000-0000-0000-0000-000000000001', '{}'), ('c2000000-0000-0000-0000-000000000002', '{}'), ('c3000000-0000-0000-0000-000000000003', '{}'),
  ('a1000000-0000-0000-0000-000000000001', '{}'), ('a2000000-0000-0000-0000-000000000002', '{}'), ('a3000000-0000-0000-0000-000000000003', '{}'), ('a4000000-0000-0000-0000-000000000004', '{}'), ('a5000000-0000-0000-0000-000000000005', '{}'),
  ('ad000000-0000-0000-0000-0000000000ad', '{}'), ('5a000000-0000-0000-0000-0000000005a0', '{}');
update public.profiles set account_type_chosen_at = now(), full_name = 'Test Customer'
 where id in ('c1000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000002');
update public.profiles set role = 'cleaner', account_type_chosen_at = now()
 where id in ('a1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-000000000003', 'a4000000-0000-0000-0000-000000000004', 'a5000000-0000-0000-0000-000000000005');
update public.profiles set role = 'admin' where id = 'ad000000-0000-0000-0000-0000000000ad';
update public.profiles set role = 'super_admin' where id = '5a000000-0000-0000-0000-0000000005a0';

insert into public.cleaner_profiles (id, display_name, languages) values
  ('a1000000-0000-0000-0000-000000000001', 'Test Cleaner One', '{en,es}'), ('a2000000-0000-0000-0000-000000000002', 'Test Cleaner Draft', '{en}'),
  ('a3000000-0000-0000-0000-000000000003', 'Test Cleaner Unlisted', '{en}'), ('a4000000-0000-0000-0000-000000000004', 'Test Cleaner Suspended', '{en}');
update public.cleaner_profiles set status = 'approved', is_listed = true  where id = 'a1000000-0000-0000-0000-000000000001';
update public.cleaner_profiles set status = 'approved', is_listed = false where id = 'a3000000-0000-0000-0000-000000000003';
update public.cleaner_profiles set status = 'suspended', is_listed = true where id = 'a4000000-0000-0000-0000-000000000004';
insert into public.cleaner_services (cleaner_id, service_id, home_size, price_cents) values
  ('a1000000-0000-0000-0000-000000000001', 'standard', 2, 15000), ('a1000000-0000-0000-0000-000000000001', 'deep', 2, 24000), ('a2000000-0000-0000-0000-000000000002', 'standard', 2, 9000), ('a3000000-0000-0000-0000-000000000003', 'standard', 2, 9500);
insert into public.cleaner_zips (cleaner_id, zip) values
  ('a1000000-0000-0000-0000-000000000001', '33131'), ('a1000000-0000-0000-0000-000000000001', '33139'), ('a2000000-0000-0000-0000-000000000002', '33131'), ('a3000000-0000-0000-0000-000000000003', '33131');
insert into public.availability_rules (cleaner_id, weekday, time_window)
  select 'a1000000-0000-0000-0000-000000000001', d, w from generate_series(1, 5) d, unnest(enum_range(null::public.time_window)) w;
insert into public.availability_rules values ('a2000000-0000-0000-0000-000000000002', 1, 'morning');
insert into public.availability_blocks values ('a1000000-0000-0000-0000-000000000001', current_date + 10);
insert into public.cleaner_review_notes (cleaner_id, note) values ('a2000000-0000-0000-0000-000000000002', 'Please add a longer bio'), ('a4000000-0000-0000-0000-000000000004', 'Suspended after a complaint');

-- b1 requested (c1 -> k1), b2 accepted (c2 -> k1), b3 completed (c1 -> k4, in the past)
insert into public.bookings (id, customer_id, cleaner_id, service_id, home_size, zip, service_date, time_window, starts_at, ends_at,
                             reply_by, status, price_cents, booking_fee_bps, booking_fee_cents, commission_bps, commission_cents,
                             total_cents, cleaner_payout_cents) values
  ('b1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'standard', 2, '33131', current_date + 5, 'morning',
   now() + interval '5 days', now() + interval '5 days 4 hours', now() + interval '2 days', 'requested', 15000, 500, 750, 1500, 2250, 15750, 12750),
  ('b2000000-0000-0000-0000-000000000002', 'c2000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'standard', 2, '33131', current_date + 6, 'morning',
   now() + interval '6 days', now() + interval '6 days 4 hours', now() + interval '2 days', 'accepted', 15000, 500, 750, 1500, 2250, 15750, 12750),
  ('b3000000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000004', 'standard', 2, '33131', current_date - 5, 'morning',
   now() - interval '5 days', now() - interval '5 days' + interval '4 hours', now() - interval '6 days', 'completed', 15000, 500, 750, 1500, 2250, 15750, 12750);
insert into public.booking_addresses (booking_id, address_line, city, zip, contact_name, contact_phone, customer_notes) values
  ('b1000000-0000-0000-0000-000000000001', '100 Test Street', 'Miami', '33131', 'Test One', '3055550101', 'Gate code 1234'),
  ('b2000000-0000-0000-0000-000000000002', '200 Test Avenue', 'Miami', '33131', 'Test Two', '3055550102', null),
  ('b3000000-0000-0000-0000-000000000003', '300 Test Road', 'Miami', '33131', 'Test One', '3055550101', null);
insert into public.booking_events (booking_id, actor_id, from_status, to_status) values
  ('b1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', null, 'requested'),
  ('b2000000-0000-0000-0000-000000000002', 'c2000000-0000-0000-0000-000000000002', null, 'requested');
insert into public.reviews (booking_id, customer_id, cleaner_id, rating, body) values
  ('b3000000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000004', 5, 'Great (test)');
insert into public.properties (id, owner_id, label, address_line, city, zip) values
  ('d1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Home', '100 Test Street', 'Miami', '33131');

update public.cleaner_profiles set status = 'pending_review', submitted_at = now() where id = 'a2000000-0000-0000-0000-000000000002';

-- ===== structure =====
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'), 5,
          'exactly 5 admin RPCs exist: overview, users, cleaners, bookings, set_cleaner_status (none touches roles, prices or money)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'
              and p.prosecdef and p.proconfig @> array['search_path=""']), 5, 'every admin RPC is security definer with an empty search_path');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'
              and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE'))), 0,
          'no admin RPC is executable by anon or public');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_list\_%'
              and (pg_get_function_result(p.oid) ~* '(email|phone|address|access_notes|contact)')), 0, 'admin lists expose no email, phone or address columns');
select is(has_table_privilege('authenticated', 'public.memberships', 'INSERT') or has_table_privilege('authenticated', 'public.memberships', 'UPDATE')
       or has_table_privilege('authenticated', 'public.background_checks', 'INSERT') or has_table_privilege('authenticated', 'public.background_checks', 'UPDATE')
       or has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE'), false,
          'no client or admin can write memberships, background checks or roles');

set local role anon;
set local "request.jwt.claims" = '{}';
select throws_ok($$select * from public.admin_overview()$$, '42501', null, 'anon: admin_overview is denied');
select throws_ok($$select * from public.admin_list_users()$$, '42501', null, 'anon: admin_list_users is denied');
select throws_ok($$select * from public.admin_list_cleaners()$$, '42501', null, 'anon: admin_list_cleaners is denied');
select throws_ok($$select * from public.admin_list_bookings()$$, '42501', null, 'anon: admin_list_bookings is denied');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'approved')$$, '42501', null, 'anon: admin_set_cleaner_status is denied');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}';
select throws_ok($$select * from public.admin_overview()$$, 'P0001', 'not_allowed', 'a customer: admin_overview is denied');
select throws_ok($$select * from public.admin_list_users()$$, 'P0001', 'not_allowed', 'a customer: admin_list_users is denied');
select throws_ok($$select * from public.admin_list_cleaners()$$, 'P0001', 'not_allowed', 'a customer: admin_list_cleaners is denied');
select throws_ok($$select * from public.admin_list_bookings()$$, 'P0001', 'not_allowed', 'a customer: admin_list_bookings is denied');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'approved')$$, 'P0001', 'not_allowed', 'a customer: admin_set_cleaner_status is denied');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal2"}';
select throws_ok($$select * from public.admin_overview()$$, 'P0001', 'not_allowed', 'a cleaner: admin_overview is denied');
select throws_ok($$select * from public.admin_list_users()$$, 'P0001', 'not_allowed', 'a cleaner: admin_list_users is denied');
select throws_ok($$select * from public.admin_list_cleaners()$$, 'P0001', 'not_allowed', 'a cleaner: admin_list_cleaners is denied');
select throws_ok($$select * from public.admin_list_bookings()$$, 'P0001', 'not_allowed', 'a cleaner: admin_list_bookings is denied');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'approved')$$, 'P0001', 'not_allowed', 'a cleaner: admin_set_cleaner_status is denied');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"5a000000-0000-0000-0000-0000000005a0","role":"authenticated","aal":"aal2"}';
select throws_ok($$select * from public.admin_overview()$$, 'P0001', 'not_allowed', 'super_admin (aal2): admin_overview is denied');
select throws_ok($$select * from public.admin_list_users()$$, 'P0001', 'not_allowed', 'super_admin (aal2): admin_list_users is denied');
select throws_ok($$select * from public.admin_list_cleaners()$$, 'P0001', 'not_allowed', 'super_admin (aal2): admin_list_cleaners is denied');
select throws_ok($$select * from public.admin_list_bookings()$$, 'P0001', 'not_allowed', 'super_admin (aal2): admin_list_bookings is denied');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'approved')$$, 'P0001', 'not_allowed', 'super_admin (aal2): admin_set_cleaner_status is denied');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"ad000000-0000-0000-0000-0000000000ad","role":"authenticated","aal":"aal1"}';
select throws_ok($$select * from public.admin_overview()$$, 'P0001', 'mfa_required', 'an admin without MFA (aal1): admin_overview is denied');
select throws_ok($$select * from public.admin_list_users()$$, 'P0001', 'mfa_required', 'an admin without MFA (aal1): admin_list_users is denied');
select throws_ok($$select * from public.admin_list_cleaners()$$, 'P0001', 'mfa_required', 'an admin without MFA (aal1): admin_list_cleaners is denied');
select throws_ok($$select * from public.admin_list_bookings()$$, 'P0001', 'mfa_required', 'an admin without MFA (aal1): admin_list_bookings is denied');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'approved')$$, 'P0001', 'mfa_required', 'an admin without MFA (aal1): admin_set_cleaner_status is denied');


-- ===== admin with aal2: allowed =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"ad000000-0000-0000-0000-0000000000ad","role":"authenticated","aal":"aal2"}';
select is((select users_total from public.admin_overview()), 10::bigint, 'overview counts every user (the admin has no RLS access to profiles, the RPC does)');
select is((select cleaners_pending_review from public.admin_overview()), 1::bigint, 'overview counts the cleaner waiting for review');
select is((select bookings_total::text || '/' || bookings_completed::text || '/' || completed_price_cents::text from public.admin_overview()), '3/1/15000',
          'overview counts bookings and completed money (from the stored server numbers)');
select is((select count(*)::int from public.admin_list_users()), 10, 'admin lists all users (names, roles, dates)');
select is((select count(*)::int from public.admin_list_users('Test Customer')), 2, 'admin searches users by name');
select is((select count(*)::int from public.admin_list_users('%')), 0, 'a % in the search is literal, not a wildcard');
select lives_ok($$select * from public.admin_list_users(null, 100000, -3)$$, 'oversized limit and negative offset are clamped');
select is((select cleaner_id::text from public.admin_list_cleaners() limit 1), 'a2000000-0000-0000-0000-000000000002', 'the pending cleaner is listed first');
select is((select review_note from public.admin_list_cleaners('pending_review')), 'Please add a longer bio', 'admin sees the review note');
select is((select jsonb_array_length(services) from public.admin_list_cleaners('pending_review')), 1, 'admin sees the cleaner''s services and prices');
select is((select count(*)::int from public.admin_list_cleaners('suspended')), 1, 'admin filters cleaners by status');
select is((select count(*)::int from public.admin_list_bookings()), 3, 'admin lists bookings');
select is((select count(*)::int from public.admin_list_bookings('completed')), 1, 'admin filters bookings by status');
select is((select customer_name || '/' || cleaner_name from public.admin_list_bookings('completed')), 'Test Customer/Test Cleaner Suspended', 'bookings show names, not contact data');
select is((select count(*)::int from public.admin_list_bookings(null, current_date + 4, current_date + 6)), 2, 'admin filters bookings by date');

-- ===== admin_set_cleaner_status =====
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'draft', 'x')$$, 'P0001', 'not_allowed', 'an admin cannot set draft');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'pending_review', 'x')$$, 'P0001', 'not_allowed', 'an admin cannot set pending_review');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', null, 'x')$$, 'P0001', 'not_allowed', 'a null status is not allowed');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'changes_requested')$$, 'P0001', 'invalid_input', 'changes_requested needs a note');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'suspended', '   ')$$, 'P0001', 'invalid_input', 'suspended needs a note');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'changes_requested', repeat('x', 501))$$, 'P0001', 'invalid_input', 'a note over 500 characters is rejected');
select throws_ok($$select public.admin_set_cleaner_status(gen_random_uuid(), 'approved')$$, 'P0001', 'not_found', 'an unknown cleaner is not_found');
select throws_ok($$select public.admin_set_cleaner_status('a1000000-0000-0000-0000-000000000001', 'approved')$$, 'P0001', 'invalid_transition', 'approved -> approved is not an edge');
select is((select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'approved', 'Looks good')), 'approved'::public.cleaner_status, 'admin approves a pending cleaner');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'approved')$$, 'P0001', 'invalid_transition', 'approving an approved cleaner is invalid_transition');
select is((select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'changes_requested', 'Update your bio')), 'changes_requested'::public.cleaner_status, 'admin requests changes on an approved cleaner');
select throws_ok($$select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'approved')$$, 'P0001', 'invalid_transition', 'changes_requested -> approved is not an edge (the cleaner must resubmit)');
select is((select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'suspended', 'Complaint under review')), 'suspended'::public.cleaner_status, 'admin suspends');
select is((select public.admin_set_cleaner_status('a2000000-0000-0000-0000-000000000002', 'approved')), 'approved'::public.cleaner_status, 'admin reinstates a suspended cleaner');
reset role;
insert into public.cleaner_profiles (id, display_name) values ('a5000000-0000-0000-0000-000000000005', 'Test Cleaner Five');   -- stays a draft
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"ad000000-0000-0000-0000-0000000000ad","role":"authenticated","aal":"aal2"}';
select throws_ok($$select public.admin_set_cleaner_status('a5000000-0000-0000-0000-000000000005', 'approved')$$, 'P0001', 'invalid_transition', 'a draft cannot be approved');
select throws_ok($$select public.admin_set_cleaner_status('a5000000-0000-0000-0000-000000000005', 'suspended', 'x')$$, 'P0001', 'invalid_transition', 'a draft cannot be suspended');
select throws_ok($$select * from public.admin_audit$$, '42501', null, 'the admin still cannot read the audit table directly');
reset role;
select is((select count(*)::int from public.admin_audit), 4, 'exactly the 4 successful writes were audited, failed attempts left no rows');
select is((select count(*)::int from public.admin_audit where actor_id = 'ad000000-0000-0000-0000-0000000000ad' and action = 'cleaner_status_changed' and target_type = 'cleaner_profile' and target_id = 'a2000000-0000-0000-0000-000000000002'), 4,
          'every audit row names the admin, the action and the target');
select is((select details ->> 'from' || '>' || (details ->> 'to') from public.admin_audit order by id limit 1), 'pending_review>approved', 'the audit row records the change');
select is((select approved_at is not null from public.cleaner_profiles where id = 'a2000000-0000-0000-0000-000000000002'), true, 'approval stamped approved_at');
select is((select count(*)::int from public.cleaner_review_notes where cleaner_id = 'a2000000-0000-0000-0000-000000000002'), 0, 'approving cleared the review note');
select is((select count(*)::int from public.profiles where role = 'admin'), 1, 'nothing changed any role');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a2000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select is((select count(*)::int from public.cleaner_review_notes), 0, 'the cleaner sees no stale note after reinstatement');
reset role;

select * from finish();
rollback;
