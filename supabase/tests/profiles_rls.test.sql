-- profiles_rls.test.sql  (D-018: role-protecting test; agents may never change or delete this file)
-- Proves D-016 / D-019 role security for public.profiles, the private helpers and choose_account_type().
-- Run with: supabase test db   (pgTAP). Cases P1-P10 are from docs/05-testing-accessibility.md section 1.
begin;
create extension if not exists pgtap with schema extensions;
select plan(67);

-- Fixtures (inserted as the superuser running the test; the trigger creates the profile rows).
-- Only the id and raw_user_meta_data columns are used so this also runs on a minimal auth stub.
insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', '{"role":"super_admin","account_type":"admin"}'),  -- A: tries to promote itself through metadata
  ('00000000-0000-0000-0000-00000000000b', '{}'),                                              -- B: plain customer
  ('00000000-0000-0000-0000-00000000000c', '{}'),                                              -- C: becomes admin (by hand)
  ('00000000-0000-0000-0000-00000000000d', '{}'),                                              -- D: becomes super_admin (by hand)
  ('00000000-0000-0000-0000-00000000000e', '{}');                                              -- E: no choice made yet, used for the one-time choice
-- The leader's by-hand promotion (runs as the superuser, like the SQL editor).
update public.profiles set role = 'admin'       where id = '00000000-0000-0000-0000-00000000000c';
update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000d';

-- ===== P8: the trigger ignores user metadata ====================================================
select is((select role::text from public.profiles where id = '00000000-0000-0000-0000-00000000000a'),
           'customer', 'P8 signup metadata {"role":"super_admin"} gives role customer');
select is((select count(*)::int from public.profiles where id in (
             '00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b',
             '00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000d',
             '00000000-0000-0000-0000-00000000000e')),
          5, 'P8b the trigger created one profile per auth user');
select is((select account_type_chosen_at from public.profiles where id = '00000000-0000-0000-0000-00000000000a'),
          null, 'P8c a new profile has no account type chosen yet');

-- ===== P10 / P7: structure --------------------------------------------------------------------
select is((select relrowsecurity from pg_class where oid = 'public.profiles'::regclass),
          true, 'P10 RLS is enabled on profiles');
select policies_are('public', 'profiles',
  array['profiles: read own row', 'profiles: update own row'], 'P10b profiles has exactly the two own-row policies');
select is(has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE'), false, 'P7 authenticated has no UPDATE on role');
select is(has_column_privilege('authenticated', 'public.profiles', 'role', 'INSERT'), false, 'P7 authenticated has no INSERT on role');
select is(has_column_privilege('authenticated', 'public.profiles', 'id', 'UPDATE'), false, 'P7 authenticated has no UPDATE on id');
select is(has_column_privilege('authenticated', 'public.profiles', 'account_type_chosen_at', 'UPDATE'), false,
          'P7 authenticated has no UPDATE on account_type_chosen_at');
select is(has_table_privilege('authenticated', 'public.profiles', 'INSERT'), false, 'P6 authenticated has no INSERT on profiles');
select is(has_table_privilege('authenticated', 'public.profiles', 'DELETE'), false, 'P6 authenticated has no DELETE on profiles');
select is(has_table_privilege('anon', 'public.profiles', 'SELECT'), false, 'P1 anon has no SELECT on profiles');
select is(has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE'), true, 'authenticated can update full_name');
select is(has_column_privilege('authenticated', 'public.profiles', 'phone', 'UPDATE'), true, 'authenticated can update phone');
select is(has_column_privilege('authenticated', 'public.profiles', 'preferred_language', 'UPDATE'), true,
          'authenticated can update preferred_language');

-- Definer functions must pin an empty search_path.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where ((n.nspname = 'private' and p.proname in ('handle_new_user','guard_profile_columns','app_role','is_admin','assert_admin'))
                or (n.nspname = 'public'  and p.proname = 'choose_account_type'))
              and p.prosecdef and p.proconfig @> array['search_path=""']),
          5, 'security definer functions set search_path to empty (handle_new_user, app_role, is_admin, assert_admin, choose_account_type)');

-- ===== P1: anon ======================================================================================
set local role anon;
set local request.jwt.claims = '';
select throws_ok($$select * from public.profiles$$, '42501', null, 'P1 anon cannot select from profiles');
select throws_ok($$select private.app_role()$$, '42501', null, 'anon cannot use the private helpers (no schema usage)');
select throws_ok($$select public.choose_account_type('cleaner')$$, '42501', null, 'anon cannot execute choose_account_type');
reset role;

-- ===== User A (customer; tried to promote itself through metadata) ===================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","aal":"aal1"}';

select results_eq($$select id from public.profiles$$, $$values ('00000000-0000-0000-0000-00000000000a'::uuid)$$,
                  'P2 user A reads only A''s row');
select is((select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), 0, 'P2b A cannot see B');

select lives_ok($$update public.profiles set full_name = 'Ana M', phone = '305-555-0100', preferred_language = 'es'
                   where id = '00000000-0000-0000-0000-00000000000a'$$, 'P3 A updates own name, phone and language');
select is((select full_name from public.profiles), 'Ana M', 'P3b A''s name changed');

select is_empty($$update public.profiles set full_name = 'hacked' where id = '00000000-0000-0000-0000-00000000000b' returning 1$$,
                'P4 A updating B''s row changes 0 rows');
select throws_ok($$update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000a'$$,
                 '42501', null, 'P5 A cannot set own role to super_admin');
select throws_ok($$update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a'$$,
                 '42501', null, 'P5b A cannot set own role to admin');
select throws_ok($$update public.profiles set role = 'cleaner' where id = '00000000-0000-0000-0000-00000000000a'$$,
                 '42501', null, 'P5c A cannot set own role to cleaner directly (only via choose_account_type)');
select throws_ok($$update public.profiles set account_type_chosen_at = null where id = '00000000-0000-0000-0000-00000000000a'$$,
                 '42501', null, 'P5d A cannot reset account_type_chosen_at');
select throws_ok($$update public.profiles set id = gen_random_uuid() where id = '00000000-0000-0000-0000-00000000000a'$$,
                 '42501', null, 'P5e A cannot change own id');
select throws_ok($$insert into public.profiles (id) values ('00000000-0000-0000-0000-0000000000ff')$$,
                 '42501', null, 'P6 A cannot insert a profile');
select throws_ok($$delete from public.profiles where id = '00000000-0000-0000-0000-00000000000a'$$,
                 '42501', null, 'P6b A cannot delete a profile');
select throws_ok($$select private.handle_new_user()$$, '42501', null, 'P9 authenticated cannot execute private.handle_new_user()');
select throws_ok($$select private.guard_profile_columns()$$, '42501', null, 'authenticated cannot execute the column-guard trigger function');
select throws_ok($$update public.profiles set full_name = repeat('x', 121) where id = '00000000-0000-0000-0000-00000000000a'$$,
                 '23514', null, 'full_name is capped at 120 characters');
select throws_ok($$update public.profiles set preferred_language = 'fr' where id = '00000000-0000-0000-0000-00000000000a'$$,
                 '23514', null, 'preferred_language must be en or es');

-- helpers for a customer
select is(private.app_role()::text, 'customer', 'app_role() returns the caller''s role');
select is(private.is_admin(), false, 'is_admin() is false for a customer');
select throws_ok($$select private.assert_admin()$$, 'P0001', 'not_allowed', 'assert_admin() raises not_allowed for a customer');

-- ===== choose_account_type ===========================================================================
-- E picks cleaner once; a second call and any attempt at admin / super_admin fail.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.choose_account_type('admin')$$, 'P0001', 'not_allowed', 'cannot choose admin');
select throws_ok($$select public.choose_account_type('super_admin')$$, 'P0001', 'not_allowed', 'cannot choose super_admin');
select is((select role::text from public.profiles), 'customer', 'a failed choice changed nothing');
select is(public.choose_account_type('cleaner')::text, 'cleaner', 'E chooses cleaner');
select is((select role::text from public.profiles), 'cleaner', 'E is now a cleaner');
select isnt((select account_type_chosen_at from public.profiles), null, 'account_type_chosen_at is set');
select throws_ok($$select public.choose_account_type('customer')$$, 'P0001', 'not_allowed', 'choosing a second time fails (cleaner to customer)');
select throws_ok($$select public.choose_account_type('cleaner')$$, 'P0001', 'not_allowed', 'choosing a second time fails (same value)');
select is((select role::text from public.profiles), 'cleaner', 'role still cleaner after the failed repeats');
select throws_ok($$update public.profiles set role = 'customer' where id = '00000000-0000-0000-0000-00000000000e'$$,
                 '42501', null, 'a cleaner cannot switch back by update');

-- B picks customer once.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated","aal":"aal1"}';
select is(public.choose_account_type('customer')::text, 'customer', 'B chooses customer');
select throws_ok($$select public.choose_account_type('cleaner')$$, 'P0001', 'not_allowed', 'B cannot change to cleaner afterwards');

-- admin and super_admin can never use it (role is not customer)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated","aal":"aal2"}';
select throws_ok($$select public.choose_account_type('cleaner')$$, 'P0001', 'not_allowed', 'an admin cannot use choose_account_type');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated","aal":"aal2"}';
select throws_ok($$select public.choose_account_type('customer')$$, 'P0001', 'not_allowed', 'a super_admin cannot use choose_account_type');

-- a caller without a profile row or without a user id
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated"}';
select throws_ok($$select public.choose_account_type('customer')$$, 'P0001', 'not_allowed', 'a caller without a profile row cannot choose');
select is(private.app_role()::text, null, 'app_role() is null without a profile row');
set local request.jwt.claims = '{"role":"authenticated"}';
select throws_ok($$select public.choose_account_type('customer')$$, 'P0001', 'sign_in_required', 'no user id gives sign_in_required');

-- ===== is_admin / assert_admin =========================================================================
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated","aal":"aal1"}';
select is(private.is_admin(), false, 'is_admin() is false for an admin with an aal1 token');
select throws_ok($$select private.assert_admin()$$, 'P0001', 'mfa_required', 'assert_admin() raises mfa_required for an aal1 admin');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated","aal":"aal2"}';
select is(private.is_admin(), true, 'is_admin() is true for an admin with an aal2 token');
select lives_ok($$select private.assert_admin()$$, 'assert_admin() passes for an aal2 admin');
select throws_ok($$update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000c'$$,
                 '42501', null, 'an aal2 admin still cannot change own role');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated","aal":"aal2"}';
select is(private.is_admin(), false, 'is_admin() is false for a super_admin even with aal2');
select throws_ok($$select private.assert_admin()$$, 'P0001', 'not_allowed', 'assert_admin() raises not_allowed for a super_admin');
select is((select role::text from public.profiles), 'super_admin', 'a super_admin sees own role (read only)');
reset role;

-- ===== Defense in depth: the column-guard trigger =================================================
-- Simulate a careless future migration that grants UPDATE on the whole table to authenticated.
grant update on public.profiles to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated","aal":"aal1"}';
select throws_ok($$update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000b'$$,
                 '42501', null, 'even with a table-wide UPDATE grant the guard trigger blocks a role change');
select lives_ok($$update public.profiles set full_name = 'Bea' where id = '00000000-0000-0000-0000-00000000000b'$$,
                'the guard trigger still allows harmless columns');
reset role;
revoke update on public.profiles from authenticated;

-- ===== The leader's by-hand path and the cascade ====================================================
select lives_ok($$update public.profiles set role = 'customer' where id = '00000000-0000-0000-0000-00000000000d'$$,
                'the leader (superuser) can demote by hand');
delete from auth.users where id = '00000000-0000-0000-0000-00000000000b';
select is((select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), 0,
          'deleting the auth user removes the profile');

select * from finish();
rollback;
