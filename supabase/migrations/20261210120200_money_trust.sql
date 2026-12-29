-- 20261210120200_money_trust.sql
-- Owner: Marisol (payments-engineer). Spec: docs/07-app-spec.md §4 (tables), §5 (fees, quote_booking,
-- preview_cleaner_payout). Decision: D-019 (payments and the background-check vendor are NOT connected).
--
-- What this migration holds:
--   * marketplace_settings  fee rates and booking rules, read-only for everyone (the leader edits by hand, D-013).
--   * membership_plans      the plan catalog (prices in integer cents), read-only.
--   * memberships           who holds which plan. NO client write and NO admin write: only a future,
--                           separately decided provider integration may write it (no secret key exists today, D-016).
--   * background_checks     same rule. A cleaner reads their own rows. "completed" can only come from a future vendor path.
--   * private.compute_fees  THE ONLY fee math in the system (integer cents, half-up rounding).
--   * public.quote_booking, public.preview_cleaner_payout   read-only quotes for the UI.
--
-- Depends on (earlier migrations, by their docs/07 contracts):
--   0000 (Alma):   public.user_role, public.profiles, private.app_role()
--   0100 (Rafael): public.cleaner_profiles (status, is_listed, background_check_status), public.cleaner_services,
--                  public.services (bookable)
-- Rafael's 0300 calls private.compute_fees by the signature below.
--
-- Money rules (see knowledge/payments-engineer/examples/01-fees.mjs):
--   fee_cents        = (price_cents * bps + 5000) / 10000     integer division = round half up
--   total_cents      = price_cents + booking_fee_cents        what the customer pays
--   payout_cents     = price_cents - commission_cents         what the cleaner receives
--   platform_fee     = booking_fee_cents + commission_cents   Stripe's application_fee_amount later
--   invariant        : total_cents = cleaner_payout_cents + platform_fee_cents
--   Example $160     : fee 800, commission 2400, total 16800, payout 13600, platform fee 3200 (docs/01 §4).

create schema if not exists private;

-- Enums. 0100 normally creates bg_check_status first (cleaner_profiles uses it); guarded so either order works.
do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                  where n.nspname = 'public' and t.typname = 'bg_check_status') then
    create type public.bg_check_status as enum ('none', 'pending', 'completed');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                  where n.nspname = 'public' and t.typname = 'membership_status') then
    create type public.membership_status as enum ('active', 'past_due', 'canceled', 'expired');
  end if;
end $$;

-- Shared updated_at trigger for the two provider-written tables.
create function private.touch_updated_at_money() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke all on function private.touch_updated_at_money() from public, anon, authenticated;

-- ============================================================================================================
-- marketplace_settings: rates and rules. Everyone may read; nobody may write through the API.
-- ============================================================================================================
create table public.marketplace_settings (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]{1,63}$'),
  value_int  integer not null check (value_int >= 0),
  note       text,
  created_at timestamptz not null default now(),
  -- rates are basis points: 0..10000 (100%)
  constraint marketplace_settings_bps_range check (key not like '%\_bps' or value_int <= 10000)
);
alter table public.marketplace_settings enable row level security;
revoke all on public.marketplace_settings from anon, authenticated;
grant select on public.marketplace_settings to anon, authenticated;
create policy "settings are public" on public.marketplace_settings
  for select to anon, authenticated using (true);

insert into public.marketplace_settings (key, value_int, note) values
  ('commission_bps',           1500, 'Pro commission, 15% of the job price (docs/01 §3)'),
  ('commission_pro_boost_bps', 1200, 'Commission for cleaners with an active Pro Boost, 12%'),
  ('booking_fee_bps',           500, 'Customer booking fee, 5% of the job price'),
  ('booking_fee_plus_bps',        0, 'Booking fee for customers with an active Plus membership'),
  ('min_lead_hours',             24, 'Earliest a booking can start, in hours from now'),
  ('reply_window_hours',         24, 'How long a cleaner has to answer a request'),
  ('reply_before_start_hours',    2, 'A request must be answered at least this long before the start'),
  ('free_cancel_hours',          24, 'Free cancellation up to this many hours before the start');

-- ============================================================================================================
-- membership_plans: the catalog. Everyone may read; nobody may write through the API.
-- ============================================================================================================
create table public.membership_plans (
  id           text primary key check (id ~ '^[a-z][a-z0-9_]{1,31}$'),
  audience     text not null check (audience in ('customer', 'cleaner')),
  price_cents  integer not null check (price_cents > 0),
  per_property boolean not null default false,
  active       boolean not null default true,   -- catalog flag only. Whether anyone can BUY is app_flags.payments_enabled + the 501 stubs
  created_at   timestamptz not null default now()
);
alter table public.membership_plans enable row level security;
revoke all on public.membership_plans from anon, authenticated;
grant select on public.membership_plans to anon, authenticated;
create policy "plans are public" on public.membership_plans
  for select to anon, authenticated using (true);

insert into public.membership_plans (id, audience, price_cents, per_property) values
  ('plus',      'customer',  999, false),   -- CleanConnect Plus: no booking fee
  ('host',      'customer', 1500, true),    -- Host plan: $15 per property per month
  ('pro_boost', 'cleaner',  1900, false);   -- Pro Boost: commission 15% -> 12%

-- ============================================================================================================
-- memberships: written only by a future provider path. Select own row; no insert/update/delete for anyone
-- who connects with the publishable key (customer, cleaner, admin, super_admin all use the 'authenticated' role).
-- ============================================================================================================
create table public.memberships (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles (id) on delete cascade,
  plan_id            text not null references public.membership_plans (id),
  status             public.membership_status not null,
  source             text not null default 'stripe' check (source in ('stripe')),
  current_period_end timestamptz,
  provider_ref       text check (char_length(provider_ref) <= 200),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index memberships_one_live_per_plan
  on public.memberships (user_id, plan_id) where status in ('active', 'past_due');
create index memberships_user_id_idx on public.memberships (user_id);
create index memberships_plan_id_idx on public.memberships (plan_id);
create unique index memberships_provider_ref_key
  on public.memberships (source, provider_ref) where provider_ref is not null;
create trigger memberships_touch before update on public.memberships
  for each row execute function private.touch_updated_at_money();

alter table public.memberships enable row level security;
revoke all on public.memberships from anon, authenticated;
grant select on public.memberships to authenticated;
create policy "read own memberships" on public.memberships
  for select to authenticated using ((select auth.uid()) = user_id);
-- No insert, update or delete policy and no such grant: the API cannot write this table, whatever the role.

-- ============================================================================================================
-- background_checks: written only by a future vendor path. A cleaner reads their own rows.
-- ============================================================================================================
create table public.background_checks (
  id           uuid primary key default gen_random_uuid(),
  cleaner_id   uuid not null references public.cleaner_profiles (id) on delete cascade,
  provider     text not null check (char_length(provider) between 1 and 60),
  status       public.bg_check_status not null default 'pending',
  provider_ref text check (char_length(provider_ref) <= 200),
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- "completed" and a completion time go together, and nothing else carries a completion time
  constraint background_checks_completed_pair check ((status = 'completed') = (completed_at is not null))
);
create index background_checks_cleaner_id_idx on public.background_checks (cleaner_id);
create unique index background_checks_provider_ref_key
  on public.background_checks (provider, provider_ref) where provider_ref is not null;
create trigger background_checks_touch before update on public.background_checks
  for each row execute function private.touch_updated_at_money();

alter table public.background_checks enable row level security;
revoke all on public.background_checks from anon, authenticated;
grant select on public.background_checks to authenticated;
create policy "cleaner reads own background checks" on public.background_checks
  for select to authenticated using ((select auth.uid()) = cleaner_id);
-- No admin policy on purpose: admins see only the status on the cleaner row, through admin_* RPCs, and cannot set it.

-- Keep the public badge (cleaner_profiles.background_check_status) in step with the vendor's rows.
-- Nothing runs this today: it fires only when a future vendor integration writes background_checks.
-- No client can write either table, so "completed" cannot be set by hand (D-019, ux-flows §6).
create function private.sync_background_check_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.cleaner_profiles
     set background_check_status = new.status
   where id = new.cleaner_id;
  return null;
end $$;
revoke all on function private.sync_background_check_status() from public, anon, authenticated;
create trigger background_checks_sync after insert or update of status on public.background_checks
  for each row execute function private.sync_background_check_status();

-- ============================================================================================================
-- Fee math. Everything below is the only place fees are computed.
-- ============================================================================================================

-- A setting by key. Missing row = misconfiguration: fail loudly instead of guessing a rate.
create function private.setting_int(p_key text) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  v integer;
begin
  select s.value_int into v from public.marketplace_settings s where s.key = p_key;
  if v is null then
    raise exception 'settings_missing' using errcode = 'P0001';
  end if;
  return v;
end $$;
revoke all on function private.setting_int(text) from public, anon, authenticated;

-- Does this user hold the plan right now? 'active' and not past its period end.
-- (past_due, canceled and expired never count. A null period end means the provider gave no end date.)
create function private.has_active_membership(p_user_id uuid, p_plan_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
     where m.user_id = p_user_id
       and m.plan_id = p_plan_id
       and m.status = 'active'
       and (m.current_period_end is null or m.current_period_end > now())
  )
$$;
revoke all on function private.has_active_membership(uuid, text) from public, anon, authenticated;

-- compute_fees(price, customer, cleaner): signature fixed by docs/07 §5. Rafael's create_booking calls it.
--   p_customer_id null (anonymous quote)  -> standard booking fee.
--   p_cleaner_id  null                    -> standard commission.
create function private.compute_fees(p_price_cents int, p_customer_id uuid, p_cleaner_id uuid)
returns table (booking_fee_bps int, booking_fee_cents int, commission_bps int, commission_cents int,
               total_cents int, cleaner_payout_cents int, platform_fee_cents int)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_fee_bps  int;
  v_comm_bps int;
  v_fee      int;
  v_comm     int;
begin
  -- $0.01 .. $100,000.00. Keeps every product below inside bigint and every result inside int.
  if p_price_cents is null or p_price_cents < 1 or p_price_cents > 10000000 then
    raise exception 'invalid_price' using errcode = 'P0001';
  end if;

  v_fee_bps := case
    when p_customer_id is not null and private.has_active_membership(p_customer_id, 'plus')
      then private.setting_int('booking_fee_plus_bps')
    else private.setting_int('booking_fee_bps')
  end;
  v_comm_bps := case
    when p_cleaner_id is not null and private.has_active_membership(p_cleaner_id, 'pro_boost')
      then private.setting_int('commission_pro_boost_bps')
    else private.setting_int('commission_bps')
  end;

  -- half up on integer cents; bigint products so nothing can overflow
  v_fee  := ((p_price_cents::bigint * v_fee_bps  + 5000) / 10000)::int;
  v_comm := ((p_price_cents::bigint * v_comm_bps + 5000) / 10000)::int;

  return query select
    v_fee_bps,
    v_fee,
    v_comm_bps,
    v_comm,
    p_price_cents + v_fee,           -- total_cents: what the customer pays
    p_price_cents - v_comm,          -- cleaner_payout_cents
    v_fee + v_comm;                  -- platform_fee_cents (total = payout + platform fee)
end $$;
revoke all on function private.compute_fees(int, uuid, uuid) from public, anon, authenticated;

-- quote_booking: what the customer will pay. Price comes from cleaner_services (the cleaner's own price list),
-- never from the caller. Anonymous callers get the standard fee. The commission is never returned.
-- Any reason a price cannot be quoted (unknown cleaner, not public, service off, size not offered) gives the
-- same code, so the answer reveals nothing about cleaners who are not listed.
create function public.quote_booking(p_cleaner_id uuid, p_service_id text, p_home_size smallint)
returns table (price_cents int, booking_fee_bps int, booking_fee_cents int, total_cents int, member_fee_waived boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_price int;
  v_f     record;
  v_std   int;
begin
  select cs.price_cents into v_price
    from public.cleaner_services cs
    join public.cleaner_profiles cp on cp.id = cs.cleaner_id
    join public.services s on s.id = cs.service_id
   where cs.cleaner_id = p_cleaner_id
     and cs.service_id = p_service_id
     and cs.home_size  = p_home_size
     and cs.is_active
     and s.bookable
     and cp.status = 'approved'
     and cp.is_listed;
  if v_price is null then
    raise exception 'service_unavailable' using errcode = 'P0001';
  end if;

  select * into v_f from private.compute_fees(v_price, auth.uid(), p_cleaner_id);
  v_std := private.setting_int('booking_fee_bps');

  return query select v_price, v_f.booking_fee_bps, v_f.booking_fee_cents, v_f.total_cents,
                      (v_f.booking_fee_bps < v_std);
end $$;
revoke all on function public.quote_booking(uuid, text, smallint) from public, anon, authenticated;
grant execute on function public.quote_booking(uuid, text, smallint) to anon, authenticated;

-- preview_cleaner_payout: the onboarding "You receive" line. Cleaners only; uses the caller's own commission rate.
create function public.preview_cleaner_payout(p_price_cents int)
returns table (commission_bps int, commission_cents int, payout_cents int)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_f record;
begin
  if auth.uid() is null then
    raise exception 'sign_in_required' using errcode = 'P0001';
  end if;
  if private.app_role() is distinct from 'cleaner' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  select * into v_f from private.compute_fees(p_price_cents, null, auth.uid());
  return query select v_f.commission_bps, v_f.commission_cents, v_f.cleaner_payout_cents;
end $$;
revoke all on function public.preview_cleaner_payout(int) from public, anon, authenticated;
grant execute on function public.preview_cleaner_payout(int) to authenticated;
