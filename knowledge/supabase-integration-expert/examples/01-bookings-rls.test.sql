-- Proves example 01. Run after 00 and 01. Any failed check raises an exception.
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c');
insert into public.services values (1, 'Standard clean', 16000);

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
insert into public.bookings (customer_id, service_id, scheduled_at) values (auth.uid(), 1, now() + interval '2 days');
do $$ begin
  if (select price_cents from public.bookings limit 1) <> 16000 then raise exception 'price not computed server-side'; end if;
end $$;

-- A customer cannot set price_cents (no column grant)
do $$ begin
  begin
    insert into public.bookings (customer_id, service_id, scheduled_at, price_cents) values (auth.uid(), 1, now(), 1);
    raise exception 'FAIL: price_cents was writable';
  exception when insufficient_privilege then null; end;
end $$;

-- A customer cannot create a booking for someone else
do $$ begin
  begin
    insert into public.bookings (customer_id, service_id, scheduled_at) values ('00000000-0000-0000-0000-00000000000b', 1, now());
    raise exception 'FAIL: inserted for another user';
  exception when insufficient_privilege then null; end;
end $$;

-- User B sees nothing
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', false);
do $$ begin
  if (select count(*) from public.bookings) <> 0 then raise exception 'FAIL: B can read A''s booking'; end if;
end $$;

-- anon sees services but no bookings
reset role; set role anon;
do $$ begin
  if (select count(*) from public.services) <> 1 then raise exception 'FAIL: anon cannot read services'; end if;
  begin
    perform 1 from public.bookings;
    raise exception 'FAIL: anon could query bookings';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'example 01: all RLS checks passed' as result;
