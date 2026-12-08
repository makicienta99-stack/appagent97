-- Example 02: private bucket "job-photos", path <booking_id>/<before|after>/<file>.
-- Only the assigned cleaner uploads; customer and cleaner can read.
-- (Runs after 00 and 01. The storage schema below is a local stub; Supabase provides the real one.)
create schema if not exists storage;
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null, name text not null, owner_id text
);
create or replace function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to authenticated;
grant select, insert on storage.objects to authenticated;
alter table storage.objects enable row level security;

-- Helper in a non-exposed schema, security definer, empty search_path (Supabase guidance).
create schema if not exists private;
create or replace function private.booking_role(p_booking text) returns text
language sql stable security definer set search_path = '' as $$
  select case when b.cleaner_id = (select auth.uid()) then 'cleaner'
              when b.customer_id = (select auth.uid()) then 'customer' end
  from public.bookings b where b.id::text = p_booking
$$;
grant usage on schema private to authenticated;

create policy "cleaner uploads job photos" on storage.objects for insert to authenticated
with check (
  bucket_id = 'job-photos'
  and (storage.foldername(name))[2] in ('before','after')
  and private.booking_role((storage.foldername(name))[1]) = 'cleaner'
);
create policy "parties read job photos" on storage.objects for select to authenticated
using (
  bucket_id = 'job-photos'
  and private.booking_role((storage.foldername(name))[1]) in ('cleaner','customer')
);
