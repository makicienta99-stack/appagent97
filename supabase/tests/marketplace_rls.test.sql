-- marketplace_rls.test.sql
-- Proves RLS, grants and column privileges on every marketplace table (0100): who can read, insert,
-- update and delete each row, including the wrong user trying. Run with: supabase test db (pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(121);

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


-- ===== structure: RLS on every table, no write path for clients on the protected tables =====
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
          0, 'RLS is enabled on every table in schema public');
select is((select count(*)::int from pg_class c where c.relname in ('app_flags','services','service_price_guides','zip_codes',
            'cleaner_profiles','cleaner_review_notes','cleaner_services','cleaner_zips','availability_rules','availability_blocks',
            'properties','bookings','booking_addresses','booking_events','reviews','admin_audit') and c.relnamespace = 'public'::regnamespace and c.relrowsecurity),
          16, 'all 16 marketplace tables exist with RLS on');
select is(has_table_privilege('authenticated', 'public.bookings', 'INSERT'), false, 'authenticated cannot INSERT bookings');
select is(has_table_privilege('authenticated', 'public.bookings', 'UPDATE'), false, 'authenticated cannot UPDATE bookings');
select is(has_table_privilege('authenticated', 'public.bookings', 'DELETE'), false, 'authenticated cannot DELETE bookings');
select is(has_table_privilege('anon', 'public.bookings', 'SELECT'), false, 'anon cannot SELECT bookings');
select is(has_table_privilege('authenticated', 'public.booking_addresses', 'INSERT') or has_table_privilege('authenticated', 'public.booking_addresses', 'UPDATE')
          or has_table_privilege('authenticated', 'public.booking_addresses', 'DELETE'), false, 'authenticated cannot write booking_addresses');
select is(has_table_privilege('authenticated', 'public.booking_events', 'INSERT') or has_table_privilege('authenticated', 'public.booking_events', 'UPDATE')
          or has_table_privilege('authenticated', 'public.booking_events', 'DELETE'), false, 'authenticated cannot write booking_events');
select is(has_table_privilege('authenticated', 'public.reviews', 'INSERT') or has_table_privilege('authenticated', 'public.reviews', 'UPDATE')
          or has_table_privilege('authenticated', 'public.reviews', 'DELETE'), false, 'authenticated cannot write reviews directly');
select is(has_table_privilege('authenticated', 'public.admin_audit', 'SELECT') or has_table_privilege('anon', 'public.admin_audit', 'SELECT')
          or has_table_privilege('authenticated', 'public.admin_audit', 'INSERT'), false, 'admin_audit has no client grants');
select is(has_column_privilege('authenticated', 'public.cleaner_profiles', 'status', 'UPDATE')
          or has_column_privilege('authenticated', 'public.cleaner_profiles', 'rating_avg', 'UPDATE')
          or has_column_privilege('authenticated', 'public.cleaner_profiles', 'rating_count', 'UPDATE')
          or has_column_privilege('authenticated', 'public.cleaner_profiles', 'background_check_status', 'UPDATE')
          or has_column_privilege('authenticated', 'public.cleaner_profiles', 'approved_at', 'UPDATE'),
          false, 'cleaners cannot update status, ratings, background check or approved_at');
select is(has_column_privilege('authenticated', 'public.cleaner_profiles', 'status', 'INSERT'), false, 'cleaners cannot set status on insert');
select is(has_column_privilege('authenticated', 'public.cleaner_services', 'cleaner_id', 'UPDATE'), false, 'cleaner_services.cleaner_id is not updatable');
select is(has_column_privilege('anon', 'public.reviews', 'customer_id', 'SELECT')
          or has_column_privilege('authenticated', 'public.reviews', 'customer_id', 'SELECT'), false, 'reviews.customer_id is not readable by clients');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.proname in ('is_customer_of_cleaner','refresh_cleaner_rating','mkt_setting','expire_stale_bookings')
              and p.prosecdef and p.proconfig @> array['search_path=""']), 4,
          'marketplace security definer helpers pin an empty search_path');

-- ===== anon: public data only =====
set local role anon;
set local "request.jwt.claims" = '{}';
select is((select count(*)::int from public.cleaner_profiles), 1, 'anon sees only the approved + listed cleaner');
select is((select id::text from public.cleaner_profiles), 'a1000000-0000-0000-0000-000000000001', 'the public cleaner is k1');
select is((select count(*)::int from public.cleaner_services), 2, 'anon sees only the public cleaner''s services');
select is((select count(*)::int from public.cleaner_zips), 2, 'anon sees only the public cleaner''s ZIPs');
select is((select count(*)::int from public.availability_rules), 10, 'anon sees only the public cleaner''s weekly rules');
select is((select count(*)::int from public.services), 5, 'anon reads the services catalogue');
select cmp_ok((select count(*)::int from public.zip_codes), '>', 100, 'anon reads the served ZIP list');
select is((select count(*)::int from public.app_flags), 4, 'anon reads the 4 feature flags');
select is((select count(*)::int from public.service_price_guides), 16, 'anon reads the price guides');
select is((select count(*)::int from public.reviews), 1, 'anon reads reviews');
select throws_ok($$select customer_id from public.reviews$$, '42501', null, 'anon cannot read reviews.customer_id');
select throws_ok($$select * from public.bookings$$, '42501', null, 'anon cannot read bookings');
select throws_ok($$select * from public.booking_addresses$$, '42501', null, 'anon cannot read booking addresses');
select throws_ok($$select * from public.properties$$, '42501', null, 'anon cannot read properties');
select throws_ok($$select * from public.availability_blocks$$, '42501', null, 'anon cannot read availability_blocks');
select throws_ok($$select * from public.cleaner_review_notes$$, '42501', null, 'anon cannot read review notes');
select throws_ok($$select * from public.admin_audit$$, '42501', null, 'anon cannot read admin_audit');
select throws_ok($$insert into public.cleaner_profiles (id, display_name) values (gen_random_uuid(), 'Anon Cleaner')$$, '42501', null, 'anon cannot insert cleaner profiles');
select throws_ok($$update public.app_flags set enabled = true$$, '42501', null, 'anon cannot change feature flags');

-- ===== customer c1 =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select is((select count(*)::int from public.bookings), 2, 'c1 sees only their own bookings (b1, b3)');
select is((select count(*)::int from public.bookings where id = 'b2000000-0000-0000-0000-000000000002'), 0, 'c1 cannot see c2''s booking');
select is((select count(*)::int from public.booking_addresses), 2, 'c1 sees the address snapshot of their own bookings');
select is((select customer_notes from public.booking_addresses where booking_id = 'b1000000-0000-0000-0000-000000000001'), 'Gate code 1234', 'c1 sees their own notes');
select is((select count(*)::int from public.booking_events), 1, 'c1 sees the events of their own bookings only');
select is((select count(*)::int from public.cleaner_profiles), 2, 'c1 sees the public cleaner plus the cleaner they booked (k4, suspended)');
select is((select count(*)::int from public.cleaner_profiles where id = 'a2000000-0000-0000-0000-000000000002'), 0, 'c1 cannot see a draft cleaner');
select is((select count(*)::int from public.cleaner_review_notes), 0, 'c1 cannot read admin review notes, not even of a cleaner they booked');
select is((select count(*)::int from public.properties), 1, 'c1 sees their saved address');
select throws_ok($$insert into public.bookings (customer_id, cleaner_id, service_id, home_size, zip, service_date, time_window, starts_at, ends_at, reply_by,
   price_cents, booking_fee_bps, booking_fee_cents, commission_bps, commission_cents, total_cents, cleaner_payout_cents)
   values ('c1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'standard', 2, '33131', current_date + 20, 'morning', now() + interval '20 days', now() + interval '20 days 4 hours',
           now() + interval '10 days', 1, 0, 0, 0, 0, 1, 1)$$, '42501', null, 'c1 cannot insert a booking with their own price');
select throws_ok($$update public.bookings set status = 'accepted' where id = 'b1000000-0000-0000-0000-000000000001'$$, '42501', null, 'c1 cannot update bookings');
select throws_ok($$update public.bookings set price_cents = 1 where id = 'b1000000-0000-0000-0000-000000000001'$$, '42501', null, 'c1 cannot change a price');
select throws_ok($$delete from public.bookings where id = 'b1000000-0000-0000-0000-000000000001'$$, '42501', null, 'c1 cannot delete a booking');
select throws_ok($$insert into public.reviews (booking_id, customer_id, cleaner_id, rating) values ('b1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 5)$$,
  '42501', null, 'c1 cannot insert a review directly (submit_review only)');
select throws_ok($$update public.reviews set rating = 1$$, '42501', null, 'c1 cannot edit reviews');
select throws_ok($$insert into public.cleaner_profiles (id, display_name) values ('c1000000-0000-0000-0000-000000000001', 'Customer Cleaner')$$, '42501', null, 'a customer cannot create a cleaner profile');
select throws_ok($$insert into public.booking_events (booking_id, to_status) values ('b1000000-0000-0000-0000-000000000001', 'accepted')$$, '42501', null, 'c1 cannot forge booking events');
select lives_ok($$insert into public.properties (owner_id, label, address_line, city, zip) values ('c1000000-0000-0000-0000-000000000001', 'Office', '5 Test Way', 'Miami', '33131')$$, 'c1 can save an address for themselves');
select throws_ok($$insert into public.properties (owner_id, label, address_line, city, zip) values ('c2000000-0000-0000-0000-000000000002', 'Planted', '5 Test Way', 'Miami', '33131')$$,
  '42501', null, 'c1 cannot save an address under c2');
select throws_ok($$insert into public.properties (owner_id, label, address_line, city, zip) values ('c1000000-0000-0000-0000-000000000001', 'Bad', '5 Test Way', 'Miami', '00000')$$,
  '23503', null, 'a saved address needs a known ZIP');
select throws_ok($$update public.properties set owner_id = 'c2000000-0000-0000-0000-000000000002' where id = 'd1000000-0000-0000-0000-000000000001'$$, '42501', null, 'c1 cannot hand an address to someone else');

-- ===== customer c2: the wrong user =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c2000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select is((select count(*)::int from public.bookings), 1, 'c2 sees only their own booking');
select is((select count(*)::int from public.properties), 0, 'c2 cannot see c1''s saved addresses');
select is((select count(*)::int from public.booking_addresses where booking_id = 'b1000000-0000-0000-0000-000000000001'), 0, 'c2 cannot read c1''s booking address');
select is((select count(*)::int from public.reviews), 1, 'reviews are public, so c2 can read them');
select lives_ok($$delete from public.properties where id = 'd1000000-0000-0000-0000-000000000001'$$, 'c2 deleting c1''s address does not error');
select lives_ok($$update public.properties set label = 'hacked' where id = 'd1000000-0000-0000-0000-000000000001'$$, 'c2 updating c1''s address does not error');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select is((select label from public.properties where id = 'd1000000-0000-0000-0000-000000000001'), 'Home', 'c2 changed nothing: c1''s address is intact');

-- ===== cleaner k1 (approved, listed): sees requests, address only after accept =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select is((select count(*)::int from public.bookings), 2, 'k1 sees the 2 bookings made with them');
select is((select count(*)::int from public.booking_addresses), 1, 'k1 sees only the address of the accepted booking');
select is((select count(*)::int from public.booking_addresses where booking_id = 'b1000000-0000-0000-0000-000000000001'), 0, 'k1 cannot see the address or notes of the requested booking (b1)');
select is((select count(*)::int from public.booking_addresses where booking_id = 'b2000000-0000-0000-0000-000000000002'), 1, 'k1 sees the address of the accepted booking (b2)');
select is((select count(*)::int from public.booking_events), 2, 'k1 sees the events of their bookings');
select is((select count(*)::int from public.properties), 0, 'k1 has no saved addresses');
select throws_ok($$insert into public.cleaner_services (cleaner_id, service_id, home_size, price_cents) values ('a2000000-0000-0000-0000-000000000002', 'deep', 1, 20000)$$,
  '42501', null, 'k1 cannot add services to k2');
select throws_ok($$insert into public.cleaner_services (cleaner_id, service_id, home_size, price_cents) values ('a1000000-0000-0000-0000-000000000001', 'postconstruction', 1, 20000)$$,
  '42501', null, 'k1 cannot offer a service that is not bookable');
select throws_ok($$insert into public.cleaner_services (cleaner_id, service_id, home_size, price_cents) values ('a1000000-0000-0000-0000-000000000001', 'deep', 1, 100)$$,
  '23514', null, 'a price below $25 is rejected');
select lives_ok($$insert into public.cleaner_services (cleaner_id, service_id, home_size, price_cents) values ('a1000000-0000-0000-0000-000000000001', 'deep', 1, 19000)$$, 'k1 can add their own service price');
select lives_ok($$update public.cleaner_services set price_cents = 16000 where cleaner_id = 'a1000000-0000-0000-0000-000000000001' and service_id = 'standard'$$, 'k1 can change their own price');
select throws_ok($$update public.cleaner_services set cleaner_id = 'a2000000-0000-0000-0000-000000000002' where cleaner_id = 'a1000000-0000-0000-0000-000000000001'$$, '42501', null, 'k1 cannot move a service to another cleaner');
select lives_ok($$insert into public.cleaner_zips (cleaner_id, zip) values ('a1000000-0000-0000-0000-000000000001', '33140')$$, 'k1 can add a ZIP they serve');
select throws_ok($$insert into public.cleaner_zips (cleaner_id, zip) values ('a2000000-0000-0000-0000-000000000002', '33140')$$, '42501', null, 'k1 cannot add a ZIP to k2');
select throws_ok($$insert into public.cleaner_zips (cleaner_id, zip) values ('a1000000-0000-0000-0000-000000000001', '99999')$$, '23503', null, 'a cleaner cannot serve an unknown ZIP');
select lives_ok($$insert into public.availability_rules values ('a1000000-0000-0000-0000-000000000001', 6, 'morning')$$, 'k1 can open a window');
select throws_ok($$insert into public.availability_rules values ('a2000000-0000-0000-0000-000000000002', 2, 'morning')$$, '42501', null, 'k1 cannot open windows for k2');
select lives_ok($$insert into public.availability_blocks values ('a1000000-0000-0000-0000-000000000001', current_date + 11)$$, 'k1 can block a day');
select is((select count(*)::int from public.availability_blocks), 2, 'k1 reads their own blocks');
select lives_ok($$update public.cleaner_profiles set years_experience = 9 where id = 'a1000000-0000-0000-0000-000000000001'$$, 'k1 can edit non-public fields without re-review');
select is((select status::text from public.cleaner_profiles where id = 'a1000000-0000-0000-0000-000000000001'), 'approved', 'editing years_experience keeps the cleaner approved');
select lives_ok($$update public.cleaner_profiles set is_listed = false where id = 'a1000000-0000-0000-0000-000000000001'$$, 'k1 can unlist themselves');
select lives_ok($$update public.cleaner_profiles set is_listed = true where id = 'a1000000-0000-0000-0000-000000000001'$$, 'k1 can list themselves again');
select throws_ok($$update public.cleaner_profiles set status = 'approved' where id = 'a1000000-0000-0000-0000-000000000001'$$, '42501', null, 'k1 cannot change status');
select throws_ok($$update public.cleaner_profiles set rating_avg = 5 where id = 'a1000000-0000-0000-0000-000000000001'$$, '42501', null, 'k1 cannot change their rating');
select throws_ok($$update public.cleaner_profiles set background_check_status = 'completed' where id = 'a1000000-0000-0000-0000-000000000001'$$, '42501', null, 'k1 cannot fake a background check');
select throws_ok($$delete from public.cleaner_profiles where id = 'a1000000-0000-0000-0000-000000000001'$$, '42501', null, 'k1 cannot delete their profile');
select is((select count(*)::int from public.cleaner_review_notes), 0, 'k1 has no review note');

-- ===== cleaner k2 (draft): sees their own draft and note, nobody else's =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a2000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select is((select count(*)::int from public.cleaner_profiles), 2, 'k2 sees the public cleaner and their own draft');
select is((select note from public.cleaner_review_notes), 'Please add a longer bio', 'k2 reads their own review note');
select is((select count(*)::int from public.cleaner_services where cleaner_id = 'a2000000-0000-0000-0000-000000000002'), 1, 'k2 reads their own inactive-profile services');
select is((select count(*)::int from public.bookings), 0, 'k2 has no bookings');
select lives_ok($$update public.cleaner_profiles set bio = 'Draft bio' where id = 'a2000000-0000-0000-0000-000000000002'$$, 'k2 can edit their draft');

-- ===== cleaner k4 (suspended): cannot edit =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}';
select is((select count(*)::int from public.cleaner_profiles where id = 'a4000000-0000-0000-0000-000000000004'), 1, 'k4 reads their own suspended profile');
select is((select note from public.cleaner_review_notes), 'Suspended after a complaint', 'k4 reads their own note');
select lives_ok($$update public.cleaner_profiles set bio = 'x' where id = 'a4000000-0000-0000-0000-000000000004'$$, 'a suspended cleaner''s edit is filtered out without error');
select is((select bio from public.cleaner_profiles where id = 'a4000000-0000-0000-0000-000000000004'), null, 'a suspended cleaner cannot edit their profile (bio unchanged)');

-- ===== cleaner k5: no profile row yet; role cleaner may create exactly their own =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a5000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}';
select throws_ok($$insert into public.cleaner_profiles (id, display_name) values ('a1000000-0000-0000-0000-000000000001', 'Impostor')$$, '42501', null, 'k5 cannot create a profile for another id');
select lives_ok($$insert into public.cleaner_profiles (id, display_name, languages) values ('a5000000-0000-0000-0000-000000000005', 'Test Cleaner Five', '{en,ht}')$$, 'k5 can create their own profile');
select is((select status::text from public.cleaner_profiles where id = 'a5000000-0000-0000-0000-000000000005'), 'draft', 'a new profile starts as draft');
select throws_ok($$insert into public.cleaner_profiles (id, display_name, status) values ('a5000000-0000-0000-0000-000000000005', 'Again', 'approved')$$, '42501', null, 'k5 cannot insert status');

-- ===== customer who has not chosen / admin / super_admin: no special table rights =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"ad000000-0000-0000-0000-0000000000ad","role":"authenticated","aal":"aal2"}';
select is((select count(*)::int from public.bookings), 0, 'an admin has no direct bookings access (admin_* RPCs only)');
select is((select count(*)::int from public.booking_addresses), 0, 'an admin cannot read addresses');
select throws_ok($$select * from public.admin_audit$$, '42501', null, 'an admin cannot read admin_audit directly');
select throws_ok($$update public.cleaner_profiles set status = 'approved' where id = 'a2000000-0000-0000-0000-000000000002'$$, '42501', null, 'an admin cannot update cleaner_profiles directly');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"5a000000-0000-0000-0000-0000000005a0","role":"authenticated","aal":"aal2"}';
select is((select count(*)::int from public.bookings), 0, 'super_admin has no database privileges on bookings');
select throws_ok($$select * from public.admin_audit$$, '42501', null, 'super_admin cannot read admin_audit');

-- ===== F39: an approved cleaner who edits name, bio or languages goes back to review =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select lives_ok($$update public.cleaner_profiles set is_listed = true where id = 'a1000000-0000-0000-0000-000000000001'$$, 'toggling the listing does not trigger re-review');
select is((select status::text from public.cleaner_profiles where id = 'a1000000-0000-0000-0000-000000000001'), 'approved', 'k1 is still approved after a listing toggle');
select lives_ok($$update public.cleaner_profiles set bio = 'A new public bio' where id = 'a1000000-0000-0000-0000-000000000001'$$, 'k1 edits their public bio');
select is((select status::text from public.cleaner_profiles where id = 'a1000000-0000-0000-0000-000000000001'), 'pending_review', 'a bio edit sends an approved cleaner back to pending_review');
select is((select is_listed from public.cleaner_profiles where id = 'a1000000-0000-0000-0000-000000000001'), true, 'is_listed is unchanged');
set local role anon;
set local "request.jwt.claims" = '{}';
select is((select count(*)::int from public.cleaner_profiles where id = 'a1000000-0000-0000-0000-000000000001'), 0, 'the edited profile drops off public view until re-approved');
select is((select count(*)::int from public.search_cleaners('33131')), 0, 'and off public search');
reset role;
update public.cleaner_profiles set status = 'approved' where id = 'a1000000-0000-0000-0000-000000000001';        -- the admin approves again (superuser here)
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select lives_ok($$update public.cleaner_profiles set display_name = 'Test Cleaner One Renamed' where id = 'a1000000-0000-0000-0000-000000000001'$$, 'k1 renames themselves');
select is((select status::text from public.cleaner_profiles where id = 'a1000000-0000-0000-0000-000000000001'), 'pending_review', 'a name change also needs re-review');
reset role;
update public.cleaner_profiles set status = 'approved' where id = 'a1000000-0000-0000-0000-000000000001';
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select lives_ok($$update public.cleaner_profiles set languages = '{en}' where id = 'a1000000-0000-0000-0000-000000000001'$$, 'k1 changes languages');
select is((select status::text from public.cleaner_profiles where id = 'a1000000-0000-0000-0000-000000000001'), 'pending_review', 'a language change also needs re-review');
reset role;
update public.cleaner_profiles set display_name = 'Edited by the leader' where id = 'a3000000-0000-0000-0000-000000000003';
select is((select status::text from public.cleaner_profiles where id = 'a3000000-0000-0000-0000-000000000003'), 'approved', 'the leader''s SQL editor (superuser) edits do not trigger re-review');

select * from finish();
rollback;
