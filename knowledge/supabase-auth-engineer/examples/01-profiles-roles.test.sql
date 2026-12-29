-- Proves example 01 with plain asserts (any failure raises). Run after 00 stub, 00-stub-extra and 01.
insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', '{"full_name":"Ana","role":"super_admin"}'),
  ('00000000-0000-0000-0000-00000000000b', '{}');

-- trigger made both rows, and the metadata role was ignored
do $$ begin
  if (select count(*) from public.profiles) <> 2 then raise exception 'FAIL: trigger did not create profiles'; end if;
  if (select role from public.profiles where id = '00000000-0000-0000-0000-00000000000a') <> 'customer'
    then raise exception 'FAIL: signup metadata set the role'; end if;
end $$;

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);

-- A reads only their own row
do $$ begin
  if (select count(*) from public.profiles) <> 1 then raise exception 'FAIL: A sees other profiles'; end if;
  if (select id from public.profiles) <> auth.uid() then raise exception 'FAIL: A sees a foreign row'; end if;
end $$;

-- A can update their name
update public.profiles set full_name = 'Ana M' where id = auth.uid();
do $$ begin
  if (select full_name from public.profiles) <> 'Ana M' then raise exception 'FAIL: own name not updated'; end if;
end $$;

-- A cannot change their role (column grant), nor their id
do $$ begin
  begin update public.profiles set role = 'super_admin' where id = auth.uid();
    raise exception 'FAIL: role was updatable';
  exception when insufficient_privilege then null; end;
  begin update public.profiles set id = gen_random_uuid() where id = auth.uid();
    raise exception 'FAIL: id was updatable';
  exception when insufficient_privilege then null; end;
end $$;

-- A cannot insert (own or someone else's) or delete a profile
do $$ begin
  begin insert into public.profiles (id) values ('00000000-0000-0000-0000-00000000000c');
    raise exception 'FAIL: inserted a profile';
  exception when insufficient_privilege then null; end;
  begin delete from public.profiles where id = auth.uid();
    raise exception 'FAIL: deleted a profile';
  exception when insufficient_privilege then null; end;
end $$;

-- A updating B's row changes nothing (RLS filters it out)
do $$ declare n int; begin
  update public.profiles set full_name = 'hacked' where id = '00000000-0000-0000-0000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: A updated B'; end if;
end $$;

-- the trigger function is not callable by users
do $$ begin
  begin perform private.handle_new_user();
    raise exception 'FAIL: user could call the trigger function';
  exception when insufficient_privilege then null; end;
end $$;

-- anon reads nothing
reset role; set role anon;
select set_config('request.jwt.claims', '', false);
do $$ begin
  begin perform 1 from public.profiles;
    raise exception 'FAIL: anon could query profiles';
  exception when insufficient_privilege then null; end;
end $$;

-- the leader promotes A by hand (superuser); A sees the new role but still cannot change it
reset role;
update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
do $$ begin
  if (select role from public.profiles) <> 'super_admin' then raise exception 'FAIL: promotion not visible'; end if;
  begin update public.profiles set role = 'customer' where id = auth.uid();
    raise exception 'FAIL: super_admin could edit own role';
  exception when insufficient_privilege then null; end;
end $$;

-- deleting the auth user cascades
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  if exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000000b') then raise exception 'FAIL: no cascade'; end if;
end $$;
select 'example 01: profiles + role protection checks passed' as result;
