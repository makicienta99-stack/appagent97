-- booking_rpc.test.sql
-- Proves search_cleaners, get_cleaner_availability, create_booking, transition_booking (every edge of the status
-- machine, who may take it, and the ones nobody may), expiry, submit_review and submit_cleaner_profile (0300).
-- Run with: supabase test db (pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(145);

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


-- Extra fixtures for this file ------------------------------------------------------------------------------
insert into auth.users (id, raw_user_meta_data) values ('c4000000-0000-0000-0000-000000000004', '{}');
update public.profiles set account_type_chosen_at = now() where id = 'c4000000-0000-0000-0000-000000000004';
delete from public.availability_blocks;                                        -- start without blocks
-- A Wednesday (weekday 3, k1 is open Mon-Fri) at least 7 days away, and a Saturday (k1 is closed).
create function public.t_wed() returns date language sql stable as
  $$ select current_date + ((3 - extract(dow from current_date)::int + 7) % 7) + 7 $$;
create function public.t_sat() returns date language sql stable as
  $$ select public.t_wed() + 3 $$;
-- Short wrapper so the tests stay readable. It calls the real RPC with the caller's rights.
create function public.t_book(p_cleaner uuid, p_service text, p_date date, p_window public.time_window,
                              p_zip text default '33131', p_expected integer default 15750,
                              p_contact text default 'Test One', p_size smallint default 2) returns uuid
language sql as $$
  select public.create_booking(p_cleaner, p_service, p_size, p_date, p_window, null,
           jsonb_build_object('address_line', '100 Test Street', 'city', 'Miami', 'zip', p_zip),
           false, p_contact, '3055550101', null, p_expected)
$$;
insert into public.availability_blocks values ('a1000000-0000-0000-0000-000000000001', public.t_wed() + 7);
-- Bookings for the status-machine tests, all customer c2 -> cleaner k1 (direct inserts as superuser):
--  04 requested   05 requested   06 requested   07 accepted (future)   08 accepted (future)
--  09 accepted, already started   10 accepted (future)   11, 12, 15 requested but past reply_by (stale)
--  13 requested   14 accepted, already started
insert into public.bookings (id, customer_id, cleaner_id, service_id, home_size, zip, service_date, time_window, starts_at, ends_at,
                             reply_by, status, price_cents, booking_fee_bps, booking_fee_cents, commission_bps, commission_cents,
                             total_cents, cleaner_payout_cents)
select ('b0000000-0000-0000-0000-0000000000' || lpad(v.n::text, 2, '0'))::uuid, 'c2000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'standard', 2, '33131',
       current_date + v.off, 'morning', now() + make_interval(days => v.off), now() + make_interval(days => v.off, hours => 4),
       case when v.stale then now() - interval '1 hour' when v.off < 0 then now() - interval '3 days' else now() + interval '1 day' end,
       v.st::public.booking_status, 15000, 500, 750, 1500, 2250, 15750, 12750
  from (values (4, 40, 'requested', false), (5, 41, 'requested', false), (6, 42, 'requested', false), (7, 43, 'accepted', false),
               (8, 44, 'accepted', false), (9, -3, 'accepted', false), (10, 45, 'accepted', false), (11, 46, 'requested', true),
               (12, 47, 'requested', true), (13, 48, 'requested', false), (14, -2, 'accepted', false), (15, 49, 'requested', true))
       as v(n, off, st, stale);

-- ===== grants =====
select is((has_function_privilege('anon', 'public.create_booking(uuid,text,smallint,date,public.time_window,uuid,jsonb,boolean,text,text,text,integer)', 'EXECUTE')
        or has_function_privilege('anon', 'public.transition_booking(uuid,public.booking_status,text)', 'EXECUTE')
        or has_function_privilege('anon', 'public.submit_review(uuid,integer,text)', 'EXECUTE')
        or has_function_privilege('anon', 'public.submit_cleaner_profile()', 'EXECUTE')), false, 'anon cannot execute the booking, review or submit RPCs');
select is(has_function_privilege('anon', 'public.search_cleaners(text,text,smallint,text,boolean,text,integer,integer)', 'EXECUTE')
       and has_function_privilege('anon', 'public.get_cleaner_availability(uuid,date,integer)', 'EXECUTE'), true, 'anon can search and read availability');
select is(has_function_privilege('authenticated', 'private.expire_stale_bookings()', 'EXECUTE'), false, 'clients cannot run the expiry sweep directly');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('create_booking','transition_booking','submit_review','submit_cleaner_profile','get_cleaner_availability')
              and p.prosecdef and p.proconfig @> array['search_path=""']), 5, 'security definer RPCs pin an empty search_path');
select is((select prosecdef from pg_proc where proname = 'search_cleaners' and pronamespace = 'public'::regnamespace), false,
          'search_cleaners is security invoker, so RLS applies to the caller');

-- ===== search_cleaners (anon) =====
set local role anon;
set local "request.jwt.claims" = '{}';
select is((select count(*)::int from public.search_cleaners('33131')), 1, 'search 33131 finds only the approved, listed cleaner serving it');
select is((select cleaner_id::text from public.search_cleaners('33131')), 'a1000000-0000-0000-0000-000000000001', 'the result is k1');
select is((select from_price_cents from public.search_cleaners('33131', 'standard', 2::smallint)), 15000, 'from price for standard / size 2');
select is((select from_price_cents from public.search_cleaners('33131', 'deep', 2::smallint)), 24000, 'from price for deep / size 2');
select is((select from_price_cents from public.search_cleaners('33131')), 15000, 'from price with no filter is the cheapest active service');
select is((select count(*)::int from public.search_cleaners('33131', 'str')), 0, 'no cleaner offers str, so no result');
select is((select count(*)::int from public.search_cleaners('33131', null, null, 'es')), 1, 'language filter es finds k1');
select is((select count(*)::int from public.search_cleaners('33131', null, null, 'ht')), 0, 'language filter ht finds nobody');
select is((select count(*)::int from public.search_cleaners('33131', null, null, null, true)), 0, 'background-check-completed filter finds nobody (no vendor)');
select is((select count(*)::int from public.search_cleaners('33140')), 0, 'a ZIP nobody serves returns an empty list');
select is((select total_count from public.search_cleaners('33131')), 1::bigint, 'total_count is returned');
select lives_ok($$select * from public.search_cleaners('33131', null, null, null, false, 'price', 1000, -5)$$, 'sort by price and an oversized limit are clamped, not errors');
select throws_ok($$select * from public.search_cleaners('abc')$$, 'P0001', 'invalid_zip', 'a malformed ZIP gives invalid_zip');
select throws_ok($$select * from public.search_cleaners(null)$$, 'P0001', 'invalid_zip', 'a null ZIP gives invalid_zip');
select throws_ok($$select * from public.search_cleaners('00000')$$, 'P0001', 'area_not_served', 'an unknown ZIP gives area_not_served');

-- ===== get_cleaner_availability (anon) =====
select is((select available from public.get_cleaner_availability('a1000000-0000-0000-0000-000000000001', public.t_wed(), 1) where time_window = 'morning'), true,
          'k1 is open on the test Wednesday morning');
select is((select count(*)::int from public.get_cleaner_availability('a1000000-0000-0000-0000-000000000001', public.t_sat(), 1)), 0, 'k1 has no rule on Saturday, so no rows');
select is((select available from public.get_cleaner_availability('a1000000-0000-0000-0000-000000000001', public.t_wed() + 7, 1) where time_window = 'morning'), false,
          'a blocked day shows as unavailable');
select is((select count(*)::int from public.get_cleaner_availability('a2000000-0000-0000-0000-000000000002', public.t_wed(), 28)), 0, 'a draft cleaner has no public availability');
select cmp_ok((select count(*)::int from public.get_cleaner_availability('a1000000-0000-0000-0000-000000000001', current_date, 1000)), '<=', 120, 'p_days is capped at 60 days');
select is((select count(*)::int from public.get_cleaner_availability('a1000000-0000-0000-0000-000000000001', current_date - 30, 1) where available), 0, 'a past start date is clamped to today and today is too soon');

-- ===== create_booking: who may call =====
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning')$$, '42501', null, 'anon cannot call create_booking');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c3000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning')$$, 'P0001', 'not_allowed', 'a customer who has not chosen an account type cannot book');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a5000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning')$$, 'P0001', 'not_allowed', 'a cleaner cannot book');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"ad000000-0000-0000-0000-0000000000ad","role":"authenticated","aal":"aal2"}';
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning')$$, 'P0001', 'not_allowed', 'an admin cannot book');

-- ===== create_booking: the rules =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning', '33131', 100)$$, 'P0001', 'price_changed', 'a wrong expected total gives price_changed');
select is((select count(*)::int from public.bookings where customer_id = 'c1000000-0000-0000-0000-000000000001' and service_date = public.t_wed()), 0, 'price_changed stored nothing');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', current_date, 'morning')$$, 'P0001', 'too_soon', 'a window less than 24 hours away gives too_soon');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_sat(), 'morning')$$, 'P0001', 'slot_unavailable', 'a window the cleaner never opens gives slot_unavailable');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed() + 7, 'morning')$$, 'P0001', 'slot_unavailable', 'a blocked date gives slot_unavailable');
select throws_ok($$select public.t_book('a3000000-0000-0000-0000-000000000003', 'standard', public.t_wed(), 'morning')$$, 'P0001', 'slot_unavailable', 'an unlisted cleaner cannot be booked');
select throws_ok($$select public.t_book('a2000000-0000-0000-0000-000000000002', 'standard', public.t_wed(), 'morning')$$, 'P0001', 'slot_unavailable', 'a draft cleaner cannot be booked');
select throws_ok($$select public.t_book('a4000000-0000-0000-0000-000000000004', 'standard', public.t_wed(), 'morning')$$, 'P0001', 'slot_unavailable', 'a suspended cleaner cannot be booked');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'moveout', public.t_wed(), 'morning')$$, 'P0001', 'slot_unavailable', 'a service the cleaner does not offer gives slot_unavailable');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'postconstruction', public.t_wed(), 'morning')$$, 'P0001', 'invalid_input', 'post-construction is quote-only, not bookable');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning', '33140')$$, 'P0001', 'area_not_served', 'a ZIP the cleaner does not serve gives area_not_served');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning', '00000')$$, 'P0001', 'area_not_served', 'an unknown ZIP gives area_not_served');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning', 'abcde')$$, 'P0001', 'invalid_zip', 'a malformed ZIP gives invalid_zip');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning', '33131', 15750, 'X')$$, 'P0001', 'invalid_input', 'a one-letter contact name is rejected');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning', '33131', 15750, 'Test One', 9::smallint)$$, 'P0001', 'invalid_input', 'home size 9 is rejected');
select throws_ok($$select public.create_booking('a1000000-0000-0000-0000-000000000001', 'standard', 2::smallint, public.t_wed(), 'morning', null, null, false, 'Test One', '3055550101', null, 15750)$$,
  'P0001', 'invalid_input', 'no address at all is rejected');
select throws_ok($$select public.create_booking('a1000000-0000-0000-0000-000000000001', 'standard', 2::smallint, public.t_wed(), 'morning', 'd1000000-0000-0000-0000-000000000001', null, false, 'Test One', '3055550101', null, null)$$,
  'P0001', 'invalid_input', 'a missing expected total is rejected');
select throws_ok($$select public.create_booking('a1000000-0000-0000-0000-000000000001', 'standard', 2::smallint, public.t_wed(), 'morning', null,
  '{"address_line":"100 Test Street","city":"Miami","zip":"33131"}', false, 'Test One', '3055550101', repeat('x', 1001), 15750)$$,
  'P0001', 'invalid_input', 'notes over 1000 characters are rejected');
select lives_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning')$$, 'c1 books k1 on the test Wednesday morning');
select is((select status::text from public.bookings where customer_id = 'c1000000-0000-0000-0000-000000000001' and service_date = public.t_wed()), 'requested', 'the new booking is requested');
select is((select row(price_cents, booking_fee_cents, commission_cents, total_cents, cleaner_payout_cents, booking_fee_bps, commission_bps)::text
             from public.bookings where customer_id = 'c1000000-0000-0000-0000-000000000001' and service_date = public.t_wed()),
          '(15000,750,2250,15750,12750,500,1500)', 'price, fee, commission, total and payout all come from the server');
select is((select payment_status::text from public.bookings where customer_id = 'c1000000-0000-0000-0000-000000000001' and service_date = public.t_wed()), 'not_collected', 'payment is not collected');
select ok((select reply_by <= now() + interval '24 hours 1 minute' and reply_by <= starts_at - interval '2 hours' + interval '1 second'
             from public.bookings where customer_id = 'c1000000-0000-0000-0000-000000000001' and service_date = public.t_wed()), 'reply_by is within 24 hours and 2 hours before the start');
select is((select starts_at from public.bookings where customer_id = 'c1000000-0000-0000-0000-000000000001' and service_date = public.t_wed()),
          timezone('America/New_York', public.t_wed()::timestamp + time '08:00'), 'a morning window starts at 08:00 New York time');
select is((select address_line || '/' || contact_name from public.booking_addresses a join public.bookings b on b.id = a.booking_id
            where b.customer_id = 'c1000000-0000-0000-0000-000000000001' and b.service_date = public.t_wed()), '100 Test Street/Test One', 'the address was snapshotted');
select is((select count(*)::int from public.booking_events e join public.bookings b on b.id = e.booking_id
            where b.customer_id = 'c1000000-0000-0000-0000-000000000001' and b.service_date = public.t_wed() and e.to_status = 'requested' and e.actor_id = 'c1000000-0000-0000-0000-000000000001'), 1, 'a request event was written');
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning')$$, 'P0001', 'slot_unavailable', 'booking the same window again gives slot_unavailable');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c2000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'morning')$$, 'P0001', 'slot_unavailable', 'another customer cannot double-book the window');
select lives_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed(), 'afternoon')$$, 'the afternoon window of the same day is still free');
select throws_ok($$select public.create_booking('a1000000-0000-0000-0000-000000000001', 'standard', 2::smallint, public.t_wed() + 14, 'morning', 'd1000000-0000-0000-0000-000000000001', null, false, 'Test Two', '3055550102', null, 15750)$$,
  'P0001', 'not_allowed', 'c2 cannot use c1''s saved address');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select lives_ok($$select public.create_booking('a1000000-0000-0000-0000-000000000001', 'standard', 2::smallint, public.t_wed() + 14, 'morning', 'd1000000-0000-0000-0000-000000000001', null, false, 'Test One', '3055550101', 'Please use the side door', 15750)$$,
  'c1 books with a saved address');
select is((select address_line from public.booking_addresses a join public.bookings b on b.id = a.booking_id
            where b.customer_id = 'c1000000-0000-0000-0000-000000000001' and b.service_date = public.t_wed() + 14), '100 Test Street', 'the saved address was copied into the booking');
select lives_ok($$select public.create_booking('a1000000-0000-0000-0000-000000000001', 'standard', 2::smallint, public.t_wed() + 21, 'morning', null,
  '{"label":"Office","address_line":"5 Test Way","city":"Miami","zip":"33131"}', true, 'Test One', '3055550101', null, 15750)$$, 'c1 books and saves the address');
select is((select count(*)::int from public.properties where owner_id = 'c1000000-0000-0000-0000-000000000001'), 2, 'save_address added a saved address');
select is((select label from public.properties where owner_id = 'c1000000-0000-0000-0000-000000000001' and address_line = '5 Test Way'), 'Office', 'the saved address got the label');
-- the cleaner sees the new request but not the address
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select is((select count(*)::int from public.bookings where customer_id = 'c1000000-0000-0000-0000-000000000001' and status = 'requested'), 4, 'k1 sees c1''s requests');
select is((select count(*)::int from public.booking_addresses a join public.bookings b on b.id = a.booking_id where b.customer_id = 'c1000000-0000-0000-0000-000000000001' and b.status = 'requested'), 0,
          'k1 sees no address, contact or notes of a request before accepting');
-- the availability of the booked window drops without exposing the booking
set local role anon;
set local "request.jwt.claims" = '{}';
select is((select available from public.get_cleaner_availability('a1000000-0000-0000-0000-000000000001', public.t_wed(), 1) where time_window = 'morning'), false, 'a requested window is shown as unavailable');
select is((select available from public.get_cleaner_availability('a1000000-0000-0000-0000-000000000001', public.t_wed(), 1) where time_window = 'afternoon'), false, 'c2''s requested afternoon is unavailable too');

-- rate limit: ten open requests are the cap
reset role;
insert into public.bookings (customer_id, cleaner_id, service_id, home_size, zip, service_date, time_window, starts_at, ends_at, reply_by, status,
                             price_cents, booking_fee_bps, booking_fee_cents, commission_bps, commission_cents, total_cents, cleaner_payout_cents)
select 'c4000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000001', 'standard', 2, '33131', current_date + 100 + g, 'morning', now() + make_interval(days => 100 + g), now() + make_interval(days => 100 + g, hours => 4),
       now() + interval '1 day', 'requested', 15000, 500, 750, 1500, 2250, 15750, 12750 from generate_series(1, 10) g;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c4000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed() + 28, 'morning')$$, 'P0001', 'rate_limited', 'ten open requests is the cap (rate_limited)');

-- ===== transition_booking =====
set local role anon;
set local "request.jwt.claims" = '{}';
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000004', 'accepted')$$, '42501', null, 'anon cannot transition bookings');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000004', 'canceled')$$, 'P0001', 'not_allowed', 'a customer cannot touch another customer''s booking');
select throws_ok($$select public.transition_booking(gen_random_uuid(), 'canceled')$$, 'P0001', 'not_allowed', 'an unknown booking gets the same answer as a foreign one');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c2000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000004', 'accepted')$$, 'P0001', 'not_allowed', 'the customer cannot accept their own request');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000005', 'declined')$$, 'P0001', 'not_allowed', 'the customer cannot decline');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000009', 'completed')$$, 'P0001', 'not_allowed', 'the customer cannot complete a job');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a2000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000004', 'accepted')$$, 'P0001', 'not_allowed', 'a cleaner outside the booking cannot accept');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000006', 'canceled')$$, 'P0001', 'not_allowed', 'the cleaner cannot cancel a request (they decline)');
select is((select public.transition_booking('b0000000-0000-0000-0000-000000000004', 'accepted')), 'accepted'::public.booking_status, 'k1 accepts a request');
select is((select count(*)::int from public.booking_events where booking_id = 'b0000000-0000-0000-0000-000000000004' and from_status = 'requested'
            and to_status = 'accepted' and actor_id = 'a1000000-0000-0000-0000-000000000001'), 1, 'the acceptance was recorded as an event');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000004', 'accepted')$$, 'P0001', 'request_taken', 'accepting twice gives request_taken');
select is((select count(*)::int from public.booking_addresses where booking_id = 'b0000000-0000-0000-0000-000000000004'), 0, 'fixture: no address row, nothing to show');
select is((select public.transition_booking('b0000000-0000-0000-0000-000000000005', 'declined', 'Too far')), 'declined'::public.booking_status, 'k1 declines a request');
select is((select cancel_reason from public.bookings where id = 'b0000000-0000-0000-0000-000000000005'), 'Too far', 'the decline reason is stored');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000005', 'accepted')$$, 'P0001', 'request_taken', 'a declined request cannot be accepted');
select is((select public.transition_booking('b0000000-0000-0000-0000-000000000008', 'canceled', 'Sick')), 'canceled'::public.booking_status, 'the cleaner can cancel an accepted booking before it starts');
select is((select public.transition_booking('b0000000-0000-0000-0000-000000000009', 'completed')), 'completed'::public.booking_status, 'the cleaner completes a job that has started');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000010', 'completed')$$, 'P0001', 'invalid_transition', 'a job cannot be completed before it starts');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000013', 'completed')$$, 'P0001', 'invalid_transition', 'requested -> completed is not an edge');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000013', 'expired')$$, 'P0001', 'invalid_transition', 'a client can never set expired');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000013', 'requested')$$, 'P0001', 'invalid_transition', 'requested -> requested is not an edge');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000009', 'canceled')$$, 'P0001', 'invalid_transition', 'a completed booking cannot be canceled');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000009', 'accepted')$$, 'P0001', 'request_taken', 'a completed booking cannot be accepted');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c2000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select is((select public.transition_booking('b0000000-0000-0000-0000-000000000006', 'canceled', 'Plans changed')), 'canceled'::public.booking_status, 'the customer cancels a request');
select is((select public.transition_booking('b0000000-0000-0000-0000-000000000007', 'canceled')), 'canceled'::public.booking_status, 'the customer cancels an accepted booking before it starts');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000007', 'canceled')$$, 'P0001', 'invalid_transition', 'canceling twice is invalid_transition');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000014', 'canceled')$$, 'P0001', 'invalid_transition', 'a booking that already started cannot be canceled');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000006', 'declined')$$, 'P0001', 'invalid_transition', 'a canceled booking cannot be declined');
select is((select count(*)::int from public.booking_events where booking_id = 'b0000000-0000-0000-0000-000000000006'), 1, 'the cancellation wrote exactly one event');

-- ===== expiry =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000011', 'accepted')$$, 'P0001', 'request_taken', 'a request past its reply deadline cannot be accepted');
reset role;
-- The earlier successful booking calls already swept the stale requests (lazy expiry, no pg_cron needed).
select is((select count(*)::int from public.bookings where id in ('b0000000-0000-0000-0000-000000000011', 'b0000000-0000-0000-0000-000000000012',
            'b0000000-0000-0000-0000-000000000015') and status = 'expired'), 3, 'the three stale requests were expired lazily by earlier RPC calls');
select is((select count(*)::int from public.booking_events where booking_id = 'b0000000-0000-0000-0000-000000000011' and to_status = 'expired' and actor_id is null), 1,
          'the expiry was written as a system event (no actor)');
-- The cron path: a stale request, then the exact call the pg_cron job makes.
insert into public.bookings (id, customer_id, cleaner_id, service_id, home_size, zip, service_date, time_window, starts_at, ends_at, reply_by, status,
                             price_cents, booking_fee_bps, booking_fee_cents, commission_bps, commission_cents, total_cents, cleaner_payout_cents)
values ('b0000000-0000-0000-0000-000000000017', 'c2000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'standard', 2, '33131', current_date + 70, 'morning', now() + interval '70 days',
        now() + interval '70 days 4 hours', now() - interval '1 minute', 'requested', 15000, 500, 750, 1500, 2250, 15750, 12750);
select is(private.expire_stale_bookings(), 1, 'the sweep (what the pg_cron job runs) expires exactly the stale request');
select is((select status::text from public.bookings where id = 'b0000000-0000-0000-0000-000000000017'), 'expired', 'and it is now expired');
select is(private.expire_stale_bookings(), 0, 'a second sweep expires nothing');
select is((select count(*)::int from public.bookings where status = 'requested' and reply_by < now()), 0, 'no request is left past its deadline');
-- lazy expiry: a stale request is swept by the next booking call even without pg_cron
insert into public.bookings (id, customer_id, cleaner_id, service_id, home_size, zip, service_date, time_window, starts_at, ends_at, reply_by, status,
                             price_cents, booking_fee_bps, booking_fee_cents, commission_bps, commission_cents, total_cents, cleaner_payout_cents)
values ('b0000000-0000-0000-0000-000000000016', 'c2000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'standard', 2, '33131', current_date + 60, 'morning', now() + interval '60 days',
        now() + interval '60 days 4 hours', now() - interval '1 minute', 'requested', 15000, 500, 750, 1500, 2250, 15750, 12750);
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select lives_ok($$select public.create_booking('a1000000-0000-0000-0000-000000000001', 'standard', 2::smallint, public.t_wed() + 35, 'afternoon', null,
  '{"address_line":"100 Test Street","city":"Miami","zip":"33131"}', false, 'Test One', '3055550101', null, 15750)$$, 'c1 makes another booking');
reset role;
select is((select status::text from public.bookings where id = 'b0000000-0000-0000-0000-000000000016'), 'expired', 'the booking call expired the stale request lazily');

-- ===== F41: a cleaner who is not approved cannot accept or complete =====
reset role;
insert into public.bookings (id, customer_id, cleaner_id, service_id, home_size, zip, service_date, time_window, starts_at, ends_at, reply_by, status,
                             price_cents, booking_fee_bps, booking_fee_cents, commission_bps, commission_cents, total_cents, cleaner_payout_cents)
values ('b0000000-0000-0000-0000-000000000018', 'c2000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'standard', 2, '33131', current_date - 1, 'morning', now() - interval '1 day',
        now() - interval '1 day' + interval '4 hours', now() - interval '2 days', 'accepted', 15000, 500, 750, 1500, 2250, 15750, 12750);
update public.cleaner_profiles set status = 'suspended' where id = 'a1000000-0000-0000-0000-000000000001';
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000013', 'accepted')$$, 'P0001', 'not_allowed', 'a suspended cleaner cannot accept a request');
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000018', 'completed')$$, 'P0001', 'not_allowed', 'a suspended cleaner cannot complete a job');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c2000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select is((select public.transition_booking('b0000000-0000-0000-0000-000000000013', 'canceled')), 'canceled'::public.booking_status, 'the customer can still cancel while the cleaner is suspended');
reset role;
update public.cleaner_profiles set status = 'pending_review' where id = 'a1000000-0000-0000-0000-000000000001';
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.transition_booking('b0000000-0000-0000-0000-000000000018', 'completed')$$, 'P0001', 'not_allowed', 'a cleaner waiting for re-review cannot complete a job');
reset role;
update public.cleaner_profiles set status = 'approved' where id = 'a1000000-0000-0000-0000-000000000001';
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select is((select public.transition_booking('b0000000-0000-0000-0000-000000000018', 'completed')), 'completed'::public.booking_status, 'an approved cleaner completes the job');

-- ===== F42: serialised, capped creation =====
select ok(pg_get_functiondef('public.create_booking(uuid,text,smallint,date,public.time_window,uuid,jsonb,boolean,text,text,text,integer)'::regprocedure) ~ 'pg_advisory_xact_lock',
          'create_booking takes a per-customer advisory lock before counting');
reset role;
insert into auth.users (id, raw_user_meta_data) values ('c5000000-0000-0000-0000-000000000005', '{}');
update public.profiles set account_type_chosen_at = now() where id = 'c5000000-0000-0000-0000-000000000005';
insert into public.bookings (customer_id, cleaner_id, service_id, home_size, zip, service_date, time_window, starts_at, ends_at, reply_by, status,
                             price_cents, booking_fee_bps, booking_fee_cents, commission_bps, commission_cents, total_cents, cleaner_payout_cents)
select 'c5000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-000000000001', 'standard', 2, '33131', current_date + 200 + g, 'afternoon', now() + make_interval(days => 200 + g), now() + make_interval(days => 200 + g, hours => 4),
       now() + interval '1 day', 'canceled', 15000, 500, 750, 1500, 2250, 15750, 12750 from generate_series(1, 30) g;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed() + 42, 'afternoon')$$, 'P0001', 'rate_limited', '30 bookings in a day is the daily cap, even when none is open (rate_limited)');
reset role;
update public.bookings set created_at = now() - interval '2 days' where customer_id = 'c5000000-0000-0000-0000-000000000005';
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}';
select lives_ok($$select public.t_book('a1000000-0000-0000-0000-000000000001', 'standard', public.t_wed() + 42, 'afternoon')$$, 'bookings older than a day do not count toward the daily cap');

-- ===== submit_review =====
set local role anon;
set local "request.jwt.claims" = '{}';
select throws_ok($$select public.submit_review('b0000000-0000-0000-0000-000000000009', 5)$$, '42501', null, 'anon cannot review');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.submit_review('b0000000-0000-0000-0000-000000000009', 5)$$, 'P0001', 'not_allowed', 'another customer cannot review this booking');
select throws_ok($$select public.submit_review('b3000000-0000-0000-0000-000000000003', 5)$$, 'P0001', 'already_reviewed', 'a booking already reviewed cannot be reviewed again');
select throws_ok($$select public.submit_review('b1000000-0000-0000-0000-000000000001', 5)$$, 'P0001', 'invalid_transition', 'a booking that is not completed cannot be reviewed');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.submit_review('b0000000-0000-0000-0000-000000000009', 5)$$, 'P0001', 'not_allowed', 'the cleaner cannot review their own job');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c2000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.submit_review('b0000000-0000-0000-0000-000000000009', 6)$$, 'P0001', 'invalid_rating', 'rating 6 is invalid');
select throws_ok($$select public.submit_review('b0000000-0000-0000-0000-000000000009', 0)$$, 'P0001', 'invalid_rating', 'rating 0 is invalid');
select throws_ok($$select public.submit_review('b0000000-0000-0000-0000-000000000009', null)$$, 'P0001', 'invalid_rating', 'a missing rating is invalid');
select throws_ok($$select public.submit_review('b0000000-0000-0000-0000-000000000009', 5, repeat('x', 2001))$$, 'P0001', 'invalid_input', 'a review over 2000 characters is rejected');
select lives_ok($$select public.submit_review('b0000000-0000-0000-0000-000000000009', 4, 'Good job (test)')$$, 'c2 reviews their completed booking');
select throws_ok($$select public.submit_review('b0000000-0000-0000-0000-000000000009', 5)$$, 'P0001', 'already_reviewed', 'a second review of the same booking gives already_reviewed');
reset role;
select is((select rating_count::text || '/' || rating_avg::text from public.cleaner_profiles where id = 'a1000000-0000-0000-0000-000000000001'), '1/4.00', 'the cleaner''s rating columns were updated by the trigger');
select is((select count(*)::int from public.reviews where booking_id = 'b0000000-0000-0000-0000-000000000009'), 1, 'exactly one review per booking');

-- ===== submit_cleaner_profile =====
set local role anon;
set local "request.jwt.claims" = '{}';
select throws_ok($$select public.submit_cleaner_profile()$$, '42501', null, 'anon cannot submit a profile');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.submit_cleaner_profile()$$, 'P0001', 'not_allowed', 'a customer cannot submit a cleaner profile');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a5000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.submit_cleaner_profile()$$, 'P0001', 'profile_incomplete', 'a cleaner with no profile row gets profile_incomplete');
reset role;
insert into public.cleaner_profiles (id, display_name) values ('a5000000-0000-0000-0000-000000000005', 'Test Cleaner Five');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a5000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.submit_cleaner_profile()$$, 'P0001', 'profile_incomplete', 'no services, ZIPs or hours: profile_incomplete');
select lives_ok($$insert into public.cleaner_services (cleaner_id, service_id, home_size, price_cents) values ('a5000000-0000-0000-0000-000000000005', 'standard', 1, 12000)$$, 'k5 adds a service');
select throws_ok($$select public.submit_cleaner_profile()$$, 'P0001', 'profile_incomplete', 'a service alone is not enough');
select lives_ok($$insert into public.cleaner_zips (cleaner_id, zip) values ('a5000000-0000-0000-0000-000000000005', '33131')$$, 'k5 adds a ZIP');
select throws_ok($$select public.submit_cleaner_profile()$$, 'P0001', 'profile_incomplete', 'a service and a ZIP are not enough without hours');
select lives_ok($$insert into public.availability_rules values ('a5000000-0000-0000-0000-000000000005', 2, 'morning')$$, 'k5 adds a window');
select is((select public.submit_cleaner_profile()), 'pending_review'::public.cleaner_status, 'a complete draft goes to pending_review');
select is((select is_listed from public.cleaner_profiles where id = 'a5000000-0000-0000-0000-000000000005'), true, 'submitting lists the profile (public only after approval)');
select throws_ok($$select public.submit_cleaner_profile()$$, 'P0001', 'invalid_transition', 'a pending profile cannot be submitted again');
set local role anon;
set local "request.jwt.claims" = '{}';
select is((select count(*)::int from public.cleaner_profiles where id = 'a5000000-0000-0000-0000-000000000005'), 0, 'a pending profile is not public');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.submit_cleaner_profile()$$, 'P0001', 'invalid_transition', 'an approved cleaner cannot resubmit');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.submit_cleaner_profile()$$, 'P0001', 'invalid_transition', 'a suspended cleaner cannot resubmit');
reset role;
update public.cleaner_profiles set status = 'changes_requested' where id = 'a3000000-0000-0000-0000-000000000003';
insert into public.availability_rules values ('a3000000-0000-0000-0000-000000000003', 2, 'morning');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}';
select is((select public.submit_cleaner_profile()), 'pending_review'::public.cleaner_status, 'a profile with changes requested can be resubmitted');

select * from finish();
rollback;
