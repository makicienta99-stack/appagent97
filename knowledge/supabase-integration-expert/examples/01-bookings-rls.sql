-- Example 01: a bookings table that is safe to query with the publishable key.
-- Shows: RLS on, role-scoped policies, (select auth.uid()), indexes, column grants, server-side price.
create table public.services (
  id smallint primary key,
  name text not null,
  base_price_cents integer not null check (base_price_cents > 0)
);
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id),
  cleaner_id uuid references auth.users(id),
  service_id smallint not null references public.services(id),
  status text not null default 'requested'
    check (status in ('requested','accepted','in_progress','done','cancelled')),
  price_cents integer not null,          -- set by trigger, never by the client
  scheduled_at timestamptz not null
);
create index on public.bookings (customer_id);
create index on public.bookings (cleaner_id);

alter table public.services enable row level security;
alter table public.bookings enable row level security;

create policy "anyone reads services" on public.services for select to anon, authenticated using (true);

create policy "customer reads own" on public.bookings for select to authenticated
  using ((select auth.uid()) = customer_id);
create policy "cleaner reads assigned" on public.bookings for select to authenticated
  using ((select auth.uid()) = cleaner_id);
create policy "customer creates own" on public.bookings for insert to authenticated
  with check ((select auth.uid()) = customer_id and cleaner_id is null and status = 'requested');
create policy "customer cancels own" on public.bookings for update to authenticated
  using ((select auth.uid()) = customer_id) with check (status = 'cancelled');

-- Column grants: the client may only send these columns.
grant select on public.services to anon, authenticated;
grant select on public.bookings to authenticated;
grant insert (customer_id, service_id, scheduled_at) on public.bookings to authenticated;
grant update (status) on public.bookings to authenticated;

-- Price is computed in the database from the catalogue (server-side, per CLAUDE.md).
create function public.set_booking_price() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select s.base_price_cents into new.price_cents from public.services s where s.id = new.service_id;
  return new;
end $$;
create trigger bookings_price before insert on public.bookings
  for each row execute function public.set_booking_price();
