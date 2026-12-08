-- Assign cleaner C to A's booking (as the platform), then test uploads.
update public.bookings set cleaner_id = '00000000-0000-0000-0000-00000000000c', status = 'accepted';
create temp table t_booking as select id::text as id from public.bookings limit 1;
grant select on t_booking to authenticated;

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c"}', false);
insert into storage.objects (bucket_id, name) select 'job-photos', id || '/before/kitchen.jpg' from t_booking;
do $$ begin
  begin
    insert into storage.objects (bucket_id, name) select 'job-photos', id || '/selfie/x.jpg' from t_booking;
    raise exception 'FAIL: wrong folder accepted';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);  -- customer
do $$ begin
  if (select count(*) from storage.objects) <> 1 then raise exception 'FAIL: customer cannot see photo'; end if;
  begin
    insert into storage.objects (bucket_id, name) select 'job-photos', id || '/after/x.jpg' from t_booking;
    raise exception 'FAIL: customer uploaded';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);  -- stranger
do $$ begin
  if (select count(*) from storage.objects) <> 0 then raise exception 'FAIL: stranger sees photo'; end if;
end $$;
reset role;
select 'example 02: all storage checks passed' as result;
