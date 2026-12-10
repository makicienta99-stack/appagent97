-- seed.sql: LOCAL DEMO DATA ONLY (supabase db reset). Never applied to a hosted project (D-013, spec section 9).
-- Reference data (services, ZIPs, flags) lives in the migrations. This file adds clearly labelled demo
-- accounts so the local stack has something to search and book. All names say "(demo)", all emails end in
-- @example.test (reserved, cannot receive mail), and no real person's data is used.
-- Local demo password for every demo account: demo-password-1  (local stack only; change nothing here for production).
-- admin and super_admin accounts are NOT created here: the leader sets those by hand (D-016, D-019).

do $$
declare
  v record;
  i integer;
  v_pw text := extensions.crypt('demo-password-1', extensions.gen_salt('bf'));
begin
  for v in
    select * from (values
      ('00000000-0000-4000-8000-0000000000c1'::uuid, 'demo-customer-1@example.test', 'Demo Customer One (demo)', 'customer'),
      ('00000000-0000-4000-8000-0000000000c2'::uuid, 'demo-customer-2@example.test', 'Demo Customer Two (demo)', 'customer'),
      ('00000000-0000-4000-8000-0000000000a1'::uuid, 'demo-cleaner-1@example.test',  'Demo Cleaner One (demo)',  'cleaner'),
      ('00000000-0000-4000-8000-0000000000a2'::uuid, 'demo-cleaner-2@example.test',  'Demo Cleaner Two (demo)',  'cleaner'),
      ('00000000-0000-4000-8000-0000000000a3'::uuid, 'demo-cleaner-3@example.test',  'Demo Cleaner Three (demo)', 'cleaner')
    ) as t(id, email, name, role)
  loop
    -- GoTrue needs the token columns to be '' (not null) or sign-in fails with "Database error querying schema".
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token,
                            email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v.id, 'authenticated', 'authenticated', v.email, v_pw, now(),
            '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', v.name), '', '', '', '')
    on conflict (id) do nothing;
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at)
    values (v.id::text, v.id, jsonb_build_object('sub', v.id::text, 'email', v.email, 'email_verified', true), 'email', now())
    on conflict do nothing;
    -- the auth trigger created the profile; set the demo role the same way choose_account_type would
    update public.profiles set role = v.role::public.user_role, full_name = v.name,
           preferred_language = 'en', account_type_chosen_at = now() where id = v.id;
  end loop;

  -- Demo cleaners: approved and listed, prices near the launch guide, weekdays open, a few ZIPs each.
  for v in
    select * from (values
      ('00000000-0000-4000-8000-0000000000a1'::uuid, 'Demo Cleaner One (demo)',   array['en','es'], 8, 0,    array['33131','33133','33139']),
      ('00000000-0000-4000-8000-0000000000a2'::uuid, 'Demo Cleaner Two (demo)',   array['en'],      3, 1000, array['33131','33304','33312']),
      ('00000000-0000-4000-8000-0000000000a3'::uuid, 'Demo Cleaner Three (demo)', array['es','ht'], 5, -500, array['33401','33405','33139'])
    ) as t(id, name, langs, years, price_delta, zips)
  loop
    insert into public.cleaner_profiles (id, display_name, bio, years_experience, languages)
    values (v.id, v.name, 'Demo profile for local testing. Not a real cleaner.', v.years, v.langs)
    on conflict (id) do nothing;
    insert into public.cleaner_services (cleaner_id, service_id, home_size, price_cents)
    select v.id, g.service_id, g.home_size, g.guide_cents + v.price_delta
      from public.service_price_guides g where g.service_id in ('standard', 'deep')
    on conflict do nothing;
    insert into public.cleaner_zips (cleaner_id, zip) select v.id, z from unnest(v.zips) z on conflict do nothing;
    for i in 1..5 loop
      insert into public.availability_rules (cleaner_id, weekday, time_window)
      values (v.id, i, 'morning'), (v.id, i, 'afternoon') on conflict do nothing;
    end loop;
    update public.cleaner_profiles
       set status = 'approved', is_listed = true, submitted_at = now(), approved_at = now() where id = v.id;
  end loop;
end $$;
