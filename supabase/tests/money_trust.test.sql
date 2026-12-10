-- money_trust.test.sql: pgTAP tests for 20261210120200_money_trust.sql (Marisol, B8).
-- Proves: the $160 example, half-up rounding, the money invariant, the Plus waiver, the Pro Boost rate,
-- quote_booking / preview_cleaner_payout rules, and that no client or admin can write memberships,
-- background checks, settings, plans or fees. Run with `supabase test db` (or pg_prove).
-- Fixtures are inserted as the table owner and rolled back at the end.
begin;
select plan(96);

-- ---------------------------------------------------------------------------------------------------------
-- Fixtures (owner role; the transaction is rolled back)
--   A  customer, live Plus            B  customer, only a Host plan      C  customer, Plus past_due
--   D  customer, Plus past its end    E  customer, Plus canceled         F  customer, Plus expired
--   X  cleaner, live Pro Boost        Y  cleaner, Pro Boost canceled     Z  cleaner, suspended
--   W  cleaner, approved but not listed                                  M  admin
-- ---------------------------------------------------------------------------------------------------------
insert into auth.users (id) values
  ('a0000000-0000-0000-0000-00000000000a'), ('b0000000-0000-0000-0000-00000000000b'),
  ('c0000000-0000-0000-0000-00000000000c'), ('d0000000-0000-0000-0000-00000000000d'),
  ('e0000000-0000-0000-0000-00000000000e'), ('f0000000-0000-0000-0000-00000000000f'),
  ('10000000-0000-0000-0000-000000000001'), ('20000000-0000-0000-0000-000000000002'),
  ('30000000-0000-0000-0000-000000000003'), ('40000000-0000-0000-0000-000000000004'),
  ('90000000-0000-0000-0000-000000000009');
insert into public.profiles (id, role) values
  ('a0000000-0000-0000-0000-00000000000a', 'customer'), ('b0000000-0000-0000-0000-00000000000b', 'customer'),
  ('c0000000-0000-0000-0000-00000000000c', 'customer'), ('d0000000-0000-0000-0000-00000000000d', 'customer'),
  ('e0000000-0000-0000-0000-00000000000e', 'customer'), ('f0000000-0000-0000-0000-00000000000f', 'customer'),
  ('10000000-0000-0000-0000-000000000001', 'cleaner'), ('20000000-0000-0000-0000-000000000002', 'cleaner'),
  ('30000000-0000-0000-0000-000000000003', 'cleaner'), ('40000000-0000-0000-0000-000000000004', 'cleaner'),
  ('90000000-0000-0000-0000-000000000009', 'admin')
on conflict (id) do update set role = excluded.role;

insert into public.cleaner_profiles (id, display_name, status, is_listed) values
  ('10000000-0000-0000-0000-000000000001', 'Xena Cleaning', 'approved', true),
  ('20000000-0000-0000-0000-000000000002', 'Yara Cleaning', 'approved', true),
  ('30000000-0000-0000-0000-000000000003', 'Zoe Cleaning',  'suspended', true),
  ('40000000-0000-0000-0000-000000000004', 'Wanda Cleaning', 'approved', false);
-- postconstruction is quote-only (bookable = false) in the real seed; make sure of it here
insert into public.services (id, sort_order, bookable) values ('postconstruction', 5, false)
  on conflict (id) do update set bookable = false;
insert into public.cleaner_services (cleaner_id, service_id, home_size, price_cents, is_active) values
  ('10000000-0000-0000-0000-000000000001', 'standard',         2, 16000, true),
  ('10000000-0000-0000-0000-000000000001', 'deep',             2, 24000, true),
  ('10000000-0000-0000-0000-000000000001', 'str',              1,  9500, false),
  ('10000000-0000-0000-0000-000000000001', 'postconstruction', 2, 30000, true),
  ('20000000-0000-0000-0000-000000000002', 'standard',         2, 12345, true),
  ('30000000-0000-0000-0000-000000000003', 'standard',         2, 16000, true),
  ('40000000-0000-0000-0000-000000000004', 'standard',         2, 16000, true);

insert into public.memberships (user_id, plan_id, status, current_period_end, provider_ref) values
  ('a0000000-0000-0000-0000-00000000000a', 'plus',      'active',   now() + interval '30 days', 'sub_A'),
  ('b0000000-0000-0000-0000-00000000000b', 'host',      'active',   now() + interval '30 days', 'sub_B'),
  ('c0000000-0000-0000-0000-00000000000c', 'plus',      'past_due', now() + interval '30 days', 'sub_C'),
  ('d0000000-0000-0000-0000-00000000000d', 'plus',      'active',   now() - interval '1 day',   'sub_D'),
  ('e0000000-0000-0000-0000-00000000000e', 'plus',      'canceled', now() + interval '30 days', 'sub_E'),
  ('f0000000-0000-0000-0000-00000000000f', 'plus',      'expired',  now() - interval '30 days', 'sub_F'),
  ('10000000-0000-0000-0000-000000000001', 'pro_boost', 'active',   now() + interval '30 days', 'sub_X'),
  ('20000000-0000-0000-0000-000000000002', 'pro_boost', 'canceled', now() + interval '30 days', 'sub_Y');
-- a background-check row written the way a future vendor path would (owner role); the sync trigger runs
insert into public.background_checks (cleaner_id, provider, status, provider_ref)
  values ('10000000-0000-0000-0000-000000000001', 'test-vendor', 'pending', 'chk_X');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Structure
-- ---------------------------------------------------------------------------------------------------------
select has_table('public', 'marketplace_settings', 'marketplace_settings exists');
select has_table('public', 'membership_plans',     'membership_plans exists');
select has_table('public', 'memberships',          'memberships exists');
select has_table('public', 'background_checks',    'background_checks exists');
select is((select count(*) from pg_class
            where oid in ('public.marketplace_settings'::regclass, 'public.membership_plans'::regclass,
                          'public.memberships'::regclass, 'public.background_checks'::regclass)
              and relrowsecurity), 4::bigint, 'RLS is enabled on all four tables');

select results_eq(
  $$ select key, value_int from public.marketplace_settings order by key $$,
  $$ values ('booking_fee_bps', 500), ('booking_fee_plus_bps', 0), ('commission_bps', 1500),
            ('commission_pro_boost_bps', 1200), ('free_cancel_hours', 24), ('min_lead_hours', 24),
            ('reply_before_start_hours', 2), ('reply_window_hours', 24) $$,
  'marketplace_settings holds exactly the spec rows');
select results_eq(
  $$ select id, audience, price_cents, per_property from public.membership_plans order by id $$,
  $$ values ('host', 'customer', 1500, true), ('plus', 'customer', 999, false), ('pro_boost', 'cleaner', 1900, false) $$,
  'membership_plans: plus 999, host 1500 per property, pro_boost 1900');

-- ---------------------------------------------------------------------------------------------------------
-- 2. compute_fees: the $160 example, rounding, invariant
--    columns: booking_fee_bps, booking_fee_cents, commission_bps, commission_cents, total, payout, platform_fee
-- ---------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select * from private.compute_fees(16000, null, null) $$,
  $$ values (500, 800, 1500, 2400, 16800, 13600, 3200) $$,
  '$160: fee 800, commission 2400, total 16800, payout 13600, platform fee 3200');
select results_eq(
  $$ select * from private.compute_fees(16000, 'b0000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-000000000002') $$,
  $$ values (500, 800, 1500, 2400, 16800, 13600, 3200) $$,
  '$160 for a customer with only a Host plan and a cleaner whose Pro Boost is canceled: standard rates');

-- half up: .5 goes up, below .5 goes down
select results_eq($$ select * from private.compute_fees(10, null, null) $$,
  $$ values (500, 1, 1500, 2, 11, 8, 3) $$, '10 cents: 0.5 -> 1 (fee) and 1.5 -> 2 (commission)');
select results_eq($$ select * from private.compute_fees(12350, null, null) $$,
  $$ values (500, 618, 1500, 1853, 12968, 10497, 2471) $$, '12350: fee 617.5 -> 618, commission 1852.5 -> 1853');
select results_eq($$ select * from private.compute_fees(12349, null, null) $$,
  $$ values (500, 617, 1500, 1852, 12966, 10497, 2469) $$, '12349: fee 617.45 -> 617, commission 1852.35 -> 1852');
select results_eq($$ select * from private.compute_fees(12345, null, null) $$,
  $$ values (500, 617, 1500, 1852, 12962, 10493, 2469) $$, '12345: fee 617.25 -> 617, commission 1851.75 -> 1852');
select results_eq($$ select * from private.compute_fees(1, null, null) $$,
  $$ values (500, 0, 1500, 0, 1, 1, 0) $$, '1 cent: both fees round to 0');
select results_eq($$ select * from private.compute_fees(200000, null, null) $$,
  $$ values (500, 10000, 1500, 30000, 210000, 170000, 40000) $$, 'the top of the price range ($2,000) is exact');

-- the invariant and an independent numeric check (numeric round() is half away from zero = half up for positives)
select is((select count(*) from generate_series(1, 6000) p cross join lateral private.compute_fees(p, null, null) f
            where f.total_cents <> f.cleaner_payout_cents + f.platform_fee_cents
               or f.total_cents <> p + f.booking_fee_cents
               or f.cleaner_payout_cents <> p - f.commission_cents
               or f.platform_fee_cents <> f.booking_fee_cents + f.commission_cents), 0::bigint,
  'invariant total = payout + platform fee holds for every price 1..6000 (standard rates)');
select is((select count(*) from generate_series(1, 6000) p cross join lateral private.compute_fees(p, null, null) f
            where f.booking_fee_cents <> round(p * 0.05)::int or f.commission_cents <> round(p * 0.15)::int), 0::bigint,
  'fees match exact decimal half-up rounding for every price 1..6000 (standard rates)');
select is((select count(*) from generate_series(1, 6000) p
            cross join lateral private.compute_fees(p, 'a0000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001') f
            where f.total_cents <> f.cleaner_payout_cents + f.platform_fee_cents
               or f.booking_fee_cents <> 0 or f.commission_cents <> round(p * 0.12)::int), 0::bigint,
  'invariant and exact 12% rounding hold with Plus and Pro Boost for every price 1..6000');
select is((select count(*) from unnest(array[100, 2500, 9999, 15000, 33333, 99999, 123457, 200000, 5000000, 10000000]) p
            cross join lateral private.compute_fees(p, null, null) f
            where f.total_cents <> f.cleaner_payout_cents + f.platform_fee_cents), 0::bigint,
  'invariant holds at large prices up to the $100,000 limit');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Plus waiver, Pro Boost
-- ---------------------------------------------------------------------------------------------------------
select results_eq(
  $$ select * from private.compute_fees(16000, 'a0000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000002') $$,
  $$ values (0, 0, 1500, 2400, 16000, 13600, 2400) $$,
  'live Plus: booking fee 0, total = price; commission stays 15%');
select is((select array_agg(f.booking_fee_bps order by u.ord)
             from (values (1, 'a0000000-0000-0000-0000-00000000000a'::uuid), (2, 'b0000000-0000-0000-0000-00000000000b'::uuid),
                          (3, 'c0000000-0000-0000-0000-00000000000c'::uuid), (4, 'd0000000-0000-0000-0000-00000000000d'::uuid),
                          (5, 'e0000000-0000-0000-0000-00000000000e'::uuid), (6, 'f0000000-0000-0000-0000-00000000000f'::uuid)) u(ord, id)
             cross join lateral private.compute_fees(16000, u.id, null) f),
  array[0, 500, 500, 500, 500, 500],
  'only a live active Plus waives the fee (Host plan, past_due, ended period, canceled, expired do not)');
select results_eq(
  $$ select * from private.compute_fees(16000, null, '10000000-0000-0000-0000-000000000001') $$,
  $$ values (500, 800, 1200, 1920, 16800, 14080, 2720) $$,
  'live Pro Boost: commission 12% = 1920, payout 14080');
select results_eq(
  $$ select * from private.compute_fees(16000, 'a0000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001') $$,
  $$ values (0, 0, 1200, 1920, 16000, 14080, 1920) $$,
  'Plus and Pro Boost together: fee 0, commission 12%, invariant holds');
select results_eq(
  $$ select * from private.compute_fees(16000, '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a') $$,
  $$ values (500, 800, 1500, 2400, 16800, 13600, 3200) $$,
  'memberships are read per role: a cleaner''s Pro Boost does not waive a fee and a customer''s Plus does not cut a commission');

select throws_ok($$ select * from private.compute_fees(0, null, null) $$,        'P0001', 'invalid_price', 'price 0 is rejected');
select throws_ok($$ select * from private.compute_fees(-100, null, null) $$,     'P0001', 'invalid_price', 'a negative price is rejected');
select throws_ok($$ select * from private.compute_fees(null, null, null) $$,     'P0001', 'invalid_price', 'a null price is rejected');
select throws_ok($$ select * from private.compute_fees(10000001, null, null) $$, 'P0001', 'invalid_price', 'a price above $100,000 is rejected');
select throws_ok($$ select private.setting_int('no_such_setting') $$, 'P0001', 'settings_missing', 'a missing setting fails loudly');

-- ---------------------------------------------------------------------------------------------------------
-- 4. quote_booking
-- ---------------------------------------------------------------------------------------------------------
set local role anon;
set local "request.jwt.claims" = '{}';
select results_eq($$ select * from public.quote_booking('10000000-0000-0000-0000-000000000001', 'standard', 2::smallint) $$,
  $$ values (16000, 500, 800, 16800, false) $$, 'anon quote: $160 + $8 fee = $168, no waiver');
select results_eq($$ select * from public.quote_booking('20000000-0000-0000-0000-000000000002', 'standard', 2::smallint) $$,
  $$ values (12345, 500, 617, 12962, false) $$, 'anon quote at 12345: fee 617 (half up)');
select throws_ok($$ select * from public.quote_booking('30000000-0000-0000-0000-000000000003', 'standard', 2::smallint) $$,
  'P0001', 'service_unavailable', 'a suspended cleaner cannot be quoted');
select throws_ok($$ select * from public.quote_booking('40000000-0000-0000-0000-000000000004', 'standard', 2::smallint) $$,
  'P0001', 'service_unavailable', 'a cleaner who is not listed cannot be quoted');
select throws_ok($$ select * from public.quote_booking('99999999-9999-9999-9999-999999999999', 'standard', 2::smallint) $$,
  'P0001', 'service_unavailable', 'an unknown cleaner gives the same answer (no oracle)');
select throws_ok($$ select * from public.quote_booking('10000000-0000-0000-0000-000000000001', 'str', 1::smallint) $$,
  'P0001', 'service_unavailable', 'an inactive cleaner service cannot be quoted');
select throws_ok($$ select * from public.quote_booking('10000000-0000-0000-0000-000000000001', 'standard', 3::smallint) $$,
  'P0001', 'service_unavailable', 'a home size the cleaner does not offer cannot be quoted');
select throws_ok($$ select * from public.quote_booking('10000000-0000-0000-0000-000000000001', 'postconstruction', 2::smallint) $$,
  'P0001', 'service_unavailable', 'a service that is not bookable (post-construction is quote only) cannot be quoted');
select throws_ok($$ select * from public.quote_booking('10000000-0000-0000-0000-000000000001', 'nope', 2::smallint) $$,
  'P0001', 'service_unavailable', 'an unknown service cannot be quoted');

reset role;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a0000000-0000-0000-0000-00000000000a","role":"authenticated","aal":"aal1"}';
select results_eq($$ select * from public.quote_booking('10000000-0000-0000-0000-000000000001', 'standard', 2::smallint) $$,
  $$ values (16000, 0, 0, 16000, true) $$, 'Plus member quote: fee waived, total = price, member_fee_waived true');
set local "request.jwt.claims" = '{"sub":"b0000000-0000-0000-0000-00000000000b","role":"authenticated","aal":"aal1"}';
select results_eq($$ select * from public.quote_booking('10000000-0000-0000-0000-000000000001', 'standard', 2::smallint) $$,
  $$ values (16000, 500, 800, 16800, false) $$, 'non-member quote: standard fee, member_fee_waived false');
set local "request.jwt.claims" = '{"sub":"d0000000-0000-0000-0000-00000000000d","role":"authenticated","aal":"aal1"}';
select results_eq($$ select * from public.quote_booking('10000000-0000-0000-0000-000000000001', 'deep', 2::smallint) $$,
  $$ values (24000, 500, 1200, 25200, false) $$, 'a Plus whose period has ended gets no waiver ($240 deep clean: fee 1200)');
reset role;

select is((select array_agg(n order by o) from pg_proc p, unnest(p.proargnames, p.proargmodes) with ordinality u(n, m, o)
            where p.oid = 'public.quote_booking(uuid,text,smallint)'::regprocedure and m = 't'),
  array['price_cents', 'booking_fee_bps', 'booking_fee_cents', 'total_cents', 'member_fee_waived'],
  'quote_booking returns the spec columns and never the commission');
select is((select array_agg(n order by o) from pg_proc p, unnest(p.proargnames, p.proargmodes) with ordinality u(n, m, o)
            where p.oid = 'public.quote_booking(uuid,text,smallint)'::regprocedure and m = 'i'),
  array['p_cleaner_id', 'p_service_id', 'p_home_size'],
  'quote_booking takes no price from the caller');

-- ---------------------------------------------------------------------------------------------------------
-- 5. preview_cleaner_payout
-- ---------------------------------------------------------------------------------------------------------
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select results_eq($$ select * from public.preview_cleaner_payout(16000) $$, $$ values (1200, 1920, 14080) $$,
  'cleaner with Pro Boost: commission 12%, receives $140.80');
select throws_ok($$ select * from public.preview_cleaner_payout(0) $$, 'P0001', 'invalid_price', 'preview rejects price 0');
set local "request.jwt.claims" = '{"sub":"20000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select results_eq($$ select * from public.preview_cleaner_payout(16000) $$, $$ values (1500, 2400, 13600) $$,
  'cleaner without Pro Boost: commission 15%, receives $136.00');
select results_eq($$ select * from public.preview_cleaner_payout(12345) $$, $$ values (1500, 1852, 10493) $$,
  'preview at 12345 rounds half up like the booking does');
set local "request.jwt.claims" = '{"sub":"b0000000-0000-0000-0000-00000000000b","role":"authenticated","aal":"aal1"}';
select throws_ok($$ select * from public.preview_cleaner_payout(16000) $$, 'P0001', 'not_allowed', 'a customer cannot preview payouts');
set local "request.jwt.claims" = '{"sub":"90000000-0000-0000-0000-000000000009","role":"authenticated","aal":"aal2"}';
select throws_ok($$ select * from public.preview_cleaner_payout(16000) $$, 'P0001', 'not_allowed', 'an admin (aal2) is not a cleaner either');
reset role;
set local role anon;
set local "request.jwt.claims" = '{}';
select throws_ok($$ select * from public.preview_cleaner_payout(16000) $$, '42501', null, 'anon cannot execute preview_cleaner_payout');
select throws_ok($$ select * from private.compute_fees(16000, null, null) $$, '42501', null, 'anon cannot reach private.compute_fees');
reset role;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a0000000-0000-0000-0000-00000000000a","role":"authenticated","aal":"aal1"}';
select throws_ok($$ select * from private.compute_fees(16000, null, null) $$, '42501', null, 'authenticated cannot call private.compute_fees directly');
select throws_ok($$ select private.has_active_membership('a0000000-0000-0000-0000-00000000000a', 'plus') $$, '42501', null,
  'authenticated cannot probe other users'' memberships through the helper');
reset role;

-- function privileges and hardening
select is((select count(*) from pg_proc p, (values ('anon'), ('authenticated')) r(role)
            where p.pronamespace = 'private'::regnamespace
              and p.proname in ('compute_fees', 'setting_int', 'has_active_membership', 'sync_background_check_status', 'touch_updated_at_money')
              and has_function_privilege(r.role, p.oid, 'execute')), 0::bigint,
  'no private money function is executable by anon or authenticated');
select ok(has_function_privilege('anon', 'public.quote_booking(uuid,text,smallint)', 'execute')
      and has_function_privilege('authenticated', 'public.quote_booking(uuid,text,smallint)', 'execute'),
  'quote_booking is callable by anon and authenticated');
select ok(has_function_privilege('authenticated', 'public.preview_cleaner_payout(int)', 'execute')
      and not has_function_privilege('anon', 'public.preview_cleaner_payout(int)', 'execute'),
  'preview_cleaner_payout is callable by authenticated only');
select is((select count(*) from pg_proc p
            where p.proname in ('compute_fees', 'setting_int', 'has_active_membership', 'sync_background_check_status',
                                'quote_booking', 'preview_cleaner_payout')
              and p.pronamespace in ('private'::regnamespace, 'public'::regnamespace)
              and p.prosecdef and p.proconfig @> array['search_path=""']), 6::bigint,
  'every money function is security definer with an empty search_path');

-- ---------------------------------------------------------------------------------------------------------
-- 6. No client and no admin writes (table privileges)
-- ---------------------------------------------------------------------------------------------------------
select is((select count(*) from (values ('anon'), ('authenticated')) r(role)
            cross join (values ('public.marketplace_settings'), ('public.membership_plans'),
                               ('public.memberships'), ('public.background_checks')) t(tbl)
            cross join (values ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p(priv)
            where has_table_privilege(r.role, t.tbl, p.priv)), 0::bigint,
  'anon and authenticated hold no write, truncate, references or trigger privilege on the four tables');
select is((select count(*) from (values ('anon'), ('authenticated')) r(role)
            cross join (values ('public.marketplace_settings'), ('public.membership_plans'),
                               ('public.memberships'), ('public.background_checks')) t(tbl)
            where has_any_column_privilege(r.role, t.tbl, 'insert, update')), 0::bigint,
  'no column-level insert or update grant exists either');
select ok(not has_table_privilege('anon', 'public.memberships', 'select')
      and not has_table_privilege('anon', 'public.background_checks', 'select'),
  'anon cannot read memberships or background checks');
select ok(has_table_privilege('anon', 'public.marketplace_settings', 'select')
      and has_table_privilege('anon', 'public.membership_plans', 'select'),
  'anon can read the public rates and plan catalog');

-- real attempts, as a customer (B), a cleaner (X) and an admin with MFA (M)
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"b0000000-0000-0000-0000-00000000000b","role":"authenticated","aal":"aal1"}';
select throws_ok($$ insert into public.memberships (user_id, plan_id, status) values ('b0000000-0000-0000-0000-00000000000b', 'plus', 'active') $$,
  '42501', null, 'a customer cannot give themselves a membership');
select throws_ok($$ update public.memberships set status = 'active', current_period_end = now() + interval '1 year' where user_id = 'c0000000-0000-0000-0000-00000000000c' $$,
  '42501', null, 'a customer cannot update a membership');
select throws_ok($$ delete from public.memberships $$, '42501', null, 'a customer cannot delete a membership');
select throws_ok($$ update public.marketplace_settings set value_int = 0 where key = 'booking_fee_bps' $$,
  '42501', null, 'a customer cannot change a fee rate');
select throws_ok($$ update public.membership_plans set price_cents = 1 $$, '42501', null, 'a customer cannot change a plan price');
set local "request.jwt.claims" = '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$ insert into public.background_checks (cleaner_id, provider, status, completed_at) values ('10000000-0000-0000-0000-000000000001', 'me', 'completed', now()) $$,
  '42501', null, 'a cleaner cannot write a completed background check');
select throws_ok($$ update public.background_checks set status = 'completed', completed_at = now() $$,
  '42501', null, 'a cleaner cannot complete their own background check');
select throws_ok($$ update public.cleaner_profiles set background_check_status = 'completed' where id = '10000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'a cleaner cannot set the badge to completed on their profile');
set local "request.jwt.claims" = '{"sub":"90000000-0000-0000-0000-000000000009","role":"authenticated","aal":"aal2"}';
select throws_ok($$ insert into public.memberships (user_id, plan_id, status) values ('b0000000-0000-0000-0000-00000000000b', 'plus', 'active') $$,
  '42501', null, 'an admin with MFA cannot write memberships');
select throws_ok($$ update public.marketplace_settings set value_int = 0 $$, '42501', null, 'an admin with MFA cannot change fee rates');
select throws_ok($$ update public.cleaner_profiles set background_check_status = 'completed' $$,
  '42501', null, 'an admin with MFA cannot set a background check to completed');
reset role;

-- Defense in depth: even if a grant were added by mistake, RLS has no write policy, so writes still fail.
grant insert, update, delete on public.memberships, public.background_checks to authenticated;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a0000000-0000-0000-0000-00000000000a","role":"authenticated","aal":"aal1"}';
select throws_ok($$ insert into public.memberships (user_id, plan_id, status) values ('a0000000-0000-0000-0000-00000000000a', 'host', 'active') $$,
  '42501', null, 'with a stray grant, RLS still blocks inserting a membership');
select is_empty($$ update public.memberships set status = 'expired' where user_id = 'a0000000-0000-0000-0000-00000000000a' returning id $$,
  'with a stray grant, RLS still hides the row from UPDATE (0 rows)');
select is_empty($$ delete from public.memberships where user_id = 'a0000000-0000-0000-0000-00000000000a' returning id $$,
  'with a stray grant, RLS still hides the row from DELETE (0 rows)');
set local "request.jwt.claims" = '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select throws_ok($$ insert into public.background_checks (cleaner_id, provider, status, completed_at) values ('10000000-0000-0000-0000-000000000001', 'me', 'completed', now()) $$,
  '42501', null, 'with a stray grant, RLS still blocks inserting a background check');
select is_empty($$ update public.background_checks set status = 'completed', completed_at = now() where cleaner_id = '10000000-0000-0000-0000-000000000001' returning id $$,
  'with a stray grant, RLS still hides background checks from UPDATE (0 rows)');
reset role;
select is((select status::text from public.memberships where user_id = 'a0000000-0000-0000-0000-00000000000a'), 'active',
  'the membership row is unchanged after the attempts');
select is((select status::text from public.background_checks where provider_ref = 'chk_X'), 'pending',
  'the background check row is unchanged after the attempts');
revoke insert, update, delete on public.memberships, public.background_checks from authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- 7. Who can read what
-- ---------------------------------------------------------------------------------------------------------
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a0000000-0000-0000-0000-00000000000a","role":"authenticated","aal":"aal1"}';
select is((select array_agg(user_id::text) from public.memberships), array['a0000000-0000-0000-0000-00000000000a'],
  'a user reads only their own membership');
select is((select count(*) from public.background_checks), 0::bigint, 'a customer reads no background checks');
set local "request.jwt.claims" = '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}';
select is((select array_agg(provider_ref) from public.background_checks), array['chk_X'], 'a cleaner reads their own background check');
set local "request.jwt.claims" = '{"sub":"20000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}';
select is((select count(*) from public.background_checks), 0::bigint, 'another cleaner reads none');
set local "request.jwt.claims" = '{"sub":"90000000-0000-0000-0000-000000000009","role":"authenticated","aal":"aal2"}';
select is((select count(*) from public.memberships) + (select count(*) from public.background_checks), 0::bigint,
  'an admin with MFA reads no membership or background-check rows (no admin policy)');
select is((select count(*) from public.marketplace_settings), 8::bigint, 'everyone signed in reads the 8 settings');
reset role;
set local role anon;
set local "request.jwt.claims" = '{}';
select is((select count(*) from public.marketplace_settings), 8::bigint, 'anon reads the 8 settings');
select throws_ok($$ select count(*) from public.memberships $$, '42501', null, 'anon is denied memberships');
reset role;

-- ---------------------------------------------------------------------------------------------------------
-- 8. Constraints and the badge sync
-- ---------------------------------------------------------------------------------------------------------
select throws_ok($$ insert into public.memberships (user_id, plan_id, status) values ('a0000000-0000-0000-0000-00000000000a', 'plus', 'past_due') $$,
  '23505', null, 'one live (active or past_due) membership per user and plan');
select lives_ok($$ insert into public.memberships (user_id, plan_id, status, provider_ref) values ('a0000000-0000-0000-0000-00000000000a', 'plus', 'canceled', 'sub_A_old') $$,
  'old canceled rows may sit next to a live one');
select throws_ok($$ insert into public.background_checks (cleaner_id, provider, status) values ('20000000-0000-0000-0000-000000000002', 'v', 'completed') $$,
  '23514', null, 'a completed check needs a completion time');
select throws_ok($$ insert into public.background_checks (cleaner_id, provider, status, completed_at) values ('20000000-0000-0000-0000-000000000002', 'v', 'pending', now()) $$,
  '23514', null, 'a pending check cannot carry a completion time');
select throws_ok($$ insert into public.marketplace_settings (key, value_int) values ('x_bps', 10001) $$, '23514', null, 'a rate above 100% is rejected');
select throws_ok($$ insert into public.marketplace_settings (key, value_int) values ('negative', -1) $$, '23514', null, 'a negative setting is rejected');

select is((select background_check_status::text from public.cleaner_profiles where id = '10000000-0000-0000-0000-000000000001'), 'pending',
  'a vendor row moves the cleaner badge to pending');
update public.background_checks set status = 'completed', completed_at = now() where provider_ref = 'chk_X';
select is((select background_check_status::text from public.cleaner_profiles where id = '10000000-0000-0000-0000-000000000001'), 'completed',
  'only a vendor row (owner path) can move the badge to completed');
select is((select background_check_status::text from public.cleaner_profiles where id = '20000000-0000-0000-0000-000000000002'), 'none',
  'cleaners without a vendor row stay at none');

select * from finish();
rollback;
