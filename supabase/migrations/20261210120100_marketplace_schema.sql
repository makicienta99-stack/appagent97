-- 0100 marketplace schema: enums, tables, indexes, RLS, grants and reference data.
-- Owner: supabase-integration-expert (Rafael). Applied by the leader by hand (D-013).
-- Depends on 20261210120000_profiles_roles.sql (public.profiles, public.user_role, private.app_role()).
-- Money is integer cents. Prices and fees are computed server-side only (0300, with 0200's private.compute_fees).
-- Every table below has RLS enabled and its policies in this same migration. Clients never write
-- bookings, booking_addresses, booking_events, reviews, admin_audit or any reference table.

create schema if not exists private;  -- not exposed through the Data API

-- ---------------------------------------------------------------------------------------------
-- Enums (values equal the i18n key suffixes). bg_check_status is defined here because
-- cleaner_profiles needs it before 0200 creates background_checks.
-- ---------------------------------------------------------------------------------------------
create type public.cleaner_status as enum ('draft', 'pending_review', 'changes_requested', 'approved', 'suspended');
create type public.time_window    as enum ('morning', 'afternoon');   -- 08:00-12:00 and 12:00-16:00, America/New_York
create type public.booking_status as enum ('requested', 'accepted', 'declined', 'canceled', 'expired', 'completed');
create type public.payment_status as enum ('not_collected', 'pending', 'authorized', 'captured', 'refunded', 'failed');
create type public.bg_check_status as enum ('none', 'pending', 'completed');
create type public.county         as enum ('miami_dade', 'broward', 'palm_beach');

-- Shared updated_at trigger function (non-exposed schema).
create or replace function private.mkt_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke all on function private.mkt_touch_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Reference data: app_flags, services, service_price_guides, zip_codes (read-only for clients)
-- ---------------------------------------------------------------------------------------------
create table public.app_flags (
  key     text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  enabled boolean not null default false,
  note    text
);
alter table public.app_flags enable row level security;
revoke all on public.app_flags from anon, authenticated;
grant select on public.app_flags to anon, authenticated;
create policy app_flags_read on public.app_flags for select to anon, authenticated using (true);

create table public.services (
  id         text primary key check (id ~ '^[a-z]{2,30}$'),
  sort_order smallint not null,
  bookable   boolean not null default true
);
alter table public.services enable row level security;
revoke all on public.services from anon, authenticated;
grant select on public.services to anon, authenticated;
create policy services_read on public.services for select to anon, authenticated using (true);

create table public.service_price_guides (
  service_id text     not null references public.services (id),
  home_size  smallint not null check (home_size between 1 and 4),
  guide_cents integer not null check (guide_cents between 2500 and 200000),
  primary key (service_id, home_size)
);
alter table public.service_price_guides enable row level security;
revoke all on public.service_price_guides from anon, authenticated;
grant select on public.service_price_guides to anon, authenticated;
create policy service_price_guides_read on public.service_price_guides for select to anon, authenticated using (true);

create table public.zip_codes (
  zip    text primary key check (zip ~ '^\d{5}$'),
  city   text not null check (char_length(city) between 2 and 80),
  county public.county not null
);
alter table public.zip_codes enable row level security;
revoke all on public.zip_codes from anon, authenticated;
grant select on public.zip_codes to anon, authenticated;
create policy zip_codes_read on public.zip_codes for select to anon, authenticated using (true);
create index zip_codes_county_idx on public.zip_codes (county);

-- ---------------------------------------------------------------------------------------------
-- Cleaner side
-- ---------------------------------------------------------------------------------------------
create table public.cleaner_profiles (
  id                      uuid primary key references public.profiles (id) on delete cascade,
  display_name            text not null check (char_length(display_name) between 2 and 60),
  bio                     text check (char_length(bio) <= 1500),
  years_experience        smallint not null default 0 check (years_experience between 0 and 60),
  languages               text[] not null default array['en'] check (languages <@ array['en', 'es', 'ht'] and cardinality(languages) >= 1),
  status                  public.cleaner_status not null default 'draft',
  is_listed               boolean not null default false,
  background_check_status public.bg_check_status not null default 'none',
  rating_avg              numeric(3, 2) check (rating_avg between 1 and 5),
  rating_count            integer not null default 0 check (rating_count >= 0),
  submitted_at            timestamptz,
  approved_at             timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
-- Public listing filter and the admin queue.
create index cleaner_profiles_public_idx on public.cleaner_profiles (rating_avg desc nulls last, id) where status = 'approved' and is_listed;
create index cleaner_profiles_status_idx on public.cleaner_profiles (status, submitted_at);
create trigger cleaner_profiles_touch before update on public.cleaner_profiles
  for each row execute function private.mkt_touch_updated_at();

alter table public.cleaner_profiles enable row level security;
revoke all on public.cleaner_profiles from anon, authenticated;
grant select on public.cleaner_profiles to anon, authenticated;
grant insert (id, display_name, bio, years_experience, languages) on public.cleaner_profiles to authenticated;
grant update (display_name, bio, years_experience, languages, is_listed) on public.cleaner_profiles to authenticated;
-- No delete grant. status, rating_*, background_check_status, approved_at are never client-writable.

-- Admin review notes live in their own table so a note on a changes_requested or suspended
-- cleaner can never be read by customers who have a booking with that cleaner.
create table public.cleaner_review_notes (
  cleaner_id uuid primary key references public.cleaner_profiles (id) on delete cascade,
  note       text not null check (char_length(note) between 1 and 500),
  updated_at timestamptz not null default now()
);
alter table public.cleaner_review_notes enable row level security;
revoke all on public.cleaner_review_notes from anon, authenticated;
grant select on public.cleaner_review_notes to authenticated;
create policy cleaner_review_notes_own on public.cleaner_review_notes for select to authenticated
  using (cleaner_id = (select auth.uid()));

create table public.cleaner_services (
  id         uuid primary key default gen_random_uuid(),
  cleaner_id uuid not null references public.cleaner_profiles (id) on delete cascade,
  service_id text not null references public.services (id),
  home_size  smallint not null check (home_size between 1 and 4),
  price_cents integer not null check (price_cents between 2500 and 200000),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cleaner_id, service_id, home_size)
);
create index cleaner_services_service_idx on public.cleaner_services (service_id, home_size) where is_active;
create trigger cleaner_services_touch before update on public.cleaner_services
  for each row execute function private.mkt_touch_updated_at();

create table public.cleaner_zips (
  cleaner_id uuid not null references public.cleaner_profiles (id) on delete cascade,
  zip        text not null references public.zip_codes (zip),
  primary key (cleaner_id, zip)
);
create index cleaner_zips_zip_idx on public.cleaner_zips (zip);

create table public.availability_rules (
  cleaner_id  uuid not null references public.cleaner_profiles (id) on delete cascade,
  weekday     smallint not null check (weekday between 0 and 6),   -- 0 = Sunday (Postgres extract(dow))
  time_window public.time_window not null,
  primary key (cleaner_id, weekday, time_window)
);

create table public.availability_blocks (
  cleaner_id uuid not null references public.cleaner_profiles (id) on delete cascade,
  block_date date not null,
  primary key (cleaner_id, block_date)
);

-- Cleaner-owned child tables: public read only while the cleaner is publicly listed.
alter table public.cleaner_profiles    enable row level security;
alter table public.cleaner_services    enable row level security;
alter table public.cleaner_zips        enable row level security;
alter table public.availability_rules  enable row level security;
alter table public.availability_blocks enable row level security;

revoke all on public.cleaner_services, public.cleaner_zips, public.availability_rules, public.availability_blocks from anon, authenticated;
grant select on public.cleaner_services, public.cleaner_zips, public.availability_rules to anon, authenticated;
grant select, insert, delete on public.availability_blocks to authenticated;
grant insert (cleaner_id, service_id, home_size, price_cents, is_active) on public.cleaner_services to authenticated;
grant update (price_cents, is_active) on public.cleaner_services to authenticated;
grant delete on public.cleaner_services to authenticated;
grant insert, delete on public.cleaner_zips to authenticated;
grant insert, delete on public.availability_rules to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Customer side: saved addresses
-- ---------------------------------------------------------------------------------------------
create table public.properties (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.profiles (id) on delete cascade,
  label        text not null default 'Home' check (char_length(label) between 1 and 60),
  address_line text not null check (char_length(address_line) between 3 and 200),
  unit         text check (char_length(unit) <= 40),
  city         text not null check (char_length(city) between 2 and 80),
  zip          text not null references public.zip_codes (zip),
  access_notes text check (char_length(access_notes) <= 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index properties_owner_idx on public.properties (owner_id);
create index properties_zip_idx on public.properties (zip);
create trigger properties_touch before update on public.properties
  for each row execute function private.mkt_touch_updated_at();

-- ---------------------------------------------------------------------------------------------
-- Bookings: clients can only READ. All writes go through the security-definer RPCs in 0300.
-- ---------------------------------------------------------------------------------------------
create table public.bookings (
  id                   uuid primary key default gen_random_uuid(),
  customer_id          uuid not null references public.profiles (id),
  cleaner_id           uuid not null references public.cleaner_profiles (id),
  service_id           text not null references public.services (id),
  home_size            smallint not null check (home_size between 1 and 4),
  zip                  text not null references public.zip_codes (zip),
  service_date         date not null,
  time_window          public.time_window not null,
  starts_at            timestamptz not null,
  ends_at              timestamptz not null,
  reply_by             timestamptz not null,
  status               public.booking_status not null default 'requested',
  price_cents          integer not null check (price_cents > 0),
  booking_fee_bps      integer not null check (booking_fee_bps between 0 and 10000),
  booking_fee_cents    integer not null check (booking_fee_cents >= 0),
  commission_bps       integer not null check (commission_bps between 0 and 10000),
  commission_cents     integer not null check (commission_cents >= 0),
  total_cents          integer not null,
  cleaner_payout_cents integer not null,
  payment_status       public.payment_status not null default 'not_collected',
  cancel_reason        text check (char_length(cancel_reason) <= 500),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint bookings_total_ck  check (total_cents = price_cents + booking_fee_cents),
  constraint bookings_payout_ck check (cleaner_payout_cents = price_cents - commission_cents),
  constraint bookings_time_ck   check (ends_at > starts_at and reply_by <= starts_at)
);
create index bookings_customer_idx on public.bookings (customer_id, starts_at desc);
create index bookings_cleaner_idx on public.bookings (cleaner_id, starts_at desc);
create index bookings_service_idx on public.bookings (service_id);
create index bookings_zip_idx on public.bookings (zip);
create index bookings_expiry_idx on public.bookings (reply_by) where status = 'requested';
-- One live booking per cleaner window: the double-booking guard (-> slot_unavailable in create_booking).
create unique index bookings_one_per_window on public.bookings (cleaner_id, service_date, time_window)
  where status in ('requested', 'accepted', 'completed');
create trigger bookings_touch before update on public.bookings
  for each row execute function private.mkt_touch_updated_at();

-- The address snapshot (and the customer's free-text notes) is a separate table so the cleaner's policy can hide it before accept.
create table public.booking_addresses (
  booking_id    uuid primary key references public.bookings (id) on delete cascade,
  address_line  text not null check (char_length(address_line) between 3 and 200),
  unit          text check (char_length(unit) <= 40),
  city          text not null check (char_length(city) between 2 and 80),
  zip           text not null references public.zip_codes (zip),
  access_notes  text check (char_length(access_notes) <= 500),
  contact_name  text not null check (char_length(contact_name) between 2 and 80),
  contact_phone text not null check (char_length(contact_phone) between 7 and 32),
  customer_notes text check (char_length(customer_notes) <= 1000)   -- hidden from the cleaner until accept, like the address
);
create index booking_addresses_zip_idx on public.booking_addresses (zip);

create table public.booking_events (
  id          bigint generated always as identity primary key,
  booking_id  uuid not null references public.bookings (id) on delete cascade,
  actor_id    uuid references public.profiles (id) on delete set null,   -- null = system
  from_status public.booking_status,
  to_status   public.booking_status not null,
  reason      text check (char_length(reason) <= 500),
  created_at  timestamptz not null default now()
);
create index booking_events_booking_idx on public.booking_events (booking_id, id);
create index booking_events_actor_idx on public.booking_events (actor_id);

create table public.reviews (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null unique references public.bookings (id),
  customer_id uuid not null references public.profiles (id),
  cleaner_id  uuid not null references public.cleaner_profiles (id),
  rating      smallint not null check (rating between 1 and 5),
  body        text check (char_length(body) <= 2000),
  created_at  timestamptz not null default now()
);
create index reviews_cleaner_idx on public.reviews (cleaner_id, created_at desc);
create index reviews_customer_idx on public.reviews (customer_id);

create table public.admin_audit (
  id          bigint generated always as identity primary key,
  actor_id    uuid references public.profiles (id) on delete set null,
  action      text not null check (char_length(action) between 1 and 60),
  target_type text not null check (char_length(target_type) between 1 and 40),
  target_id   uuid,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index admin_audit_actor_idx on public.admin_audit (actor_id);
create index admin_audit_target_idx on public.admin_audit (target_type, target_id);
create index admin_audit_created_idx on public.admin_audit (created_at desc);

-- Keep the cleaner's rating columns in step with reviews (recomputed, so it can never drift).
create or replace function private.refresh_cleaner_rating() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.cleaner_profiles c
     set rating_count = r.n,
         rating_avg   = round(r.a, 2)
    from (select count(*)::int as n, avg(rating) as a from public.reviews where cleaner_id = new.cleaner_id) r
   where c.id = new.cleaner_id;
  return null;
end $$;
revoke all on function private.refresh_cleaner_rating() from public, anon, authenticated;
create trigger reviews_refresh_rating after insert on public.reviews
  for each row execute function private.refresh_cleaner_rating();

-- Policy helper: does the caller have a booking with this cleaner? (security definer, so the policy
-- does not recurse through the caller's bookings RLS.)
create or replace function private.is_customer_of_cleaner(p_cleaner_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.bookings b
     where b.cleaner_id = p_cleaner_id and b.customer_id = (select auth.uid())
  );
$$;
revoke all on function private.is_customer_of_cleaner(uuid) from public, anon;
grant execute on function private.is_customer_of_cleaner(uuid) to authenticated;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------------------------
-- RLS: enable on every table, then explicit grants and policies
-- ---------------------------------------------------------------------------------------------
alter table public.properties         enable row level security;
alter table public.bookings           enable row level security;
alter table public.booking_addresses  enable row level security;
alter table public.booking_events     enable row level security;
alter table public.reviews            enable row level security;
alter table public.admin_audit        enable row level security;

revoke all on public.properties, public.bookings, public.booking_addresses, public.booking_events,
              public.reviews, public.admin_audit from anon, authenticated;

-- cleaner_profiles ------------------------------------------------------------------------------
create policy cleaner_profiles_public_read on public.cleaner_profiles for select to anon, authenticated
  using (status = 'approved' and is_listed);
create policy cleaner_profiles_own_read on public.cleaner_profiles for select to authenticated
  using (id = (select auth.uid()));
create policy cleaner_profiles_party_read on public.cleaner_profiles for select to authenticated
  using ((select private.is_customer_of_cleaner(id)));
create policy cleaner_profiles_own_insert on public.cleaner_profiles for insert to authenticated
  with check (id = (select auth.uid()) and (select private.app_role()) = 'cleaner');
create policy cleaner_profiles_own_update on public.cleaner_profiles for update to authenticated
  using (id = (select auth.uid()) and status <> 'suspended')
  with check (id = (select auth.uid()) and status <> 'suspended');

-- cleaner_services ------------------------------------------------------------------------------
create policy cleaner_services_public_read on public.cleaner_services for select to anon, authenticated
  using (is_active and exists (
    select 1 from public.cleaner_profiles c where c.id = cleaner_id and c.status = 'approved' and c.is_listed));
create policy cleaner_services_own_read on public.cleaner_services for select to authenticated
  using (cleaner_id = (select auth.uid()));
create policy cleaner_services_own_insert on public.cleaner_services for insert to authenticated
  with check (cleaner_id = (select auth.uid())
              and exists (select 1 from public.services s where s.id = service_id and s.bookable));
create policy cleaner_services_own_update on public.cleaner_services for update to authenticated
  using (cleaner_id = (select auth.uid())) with check (cleaner_id = (select auth.uid()));
create policy cleaner_services_own_delete on public.cleaner_services for delete to authenticated
  using (cleaner_id = (select auth.uid()));

-- cleaner_zips ----------------------------------------------------------------------------------
create policy cleaner_zips_public_read on public.cleaner_zips for select to anon, authenticated
  using (exists (select 1 from public.cleaner_profiles c where c.id = cleaner_id and c.status = 'approved' and c.is_listed));
create policy cleaner_zips_own_read on public.cleaner_zips for select to authenticated
  using (cleaner_id = (select auth.uid()));
create policy cleaner_zips_own_insert on public.cleaner_zips for insert to authenticated
  with check (cleaner_id = (select auth.uid()));
create policy cleaner_zips_own_delete on public.cleaner_zips for delete to authenticated
  using (cleaner_id = (select auth.uid()));

-- availability_rules ----------------------------------------------------------------------------
create policy availability_rules_public_read on public.availability_rules for select to anon, authenticated
  using (exists (select 1 from public.cleaner_profiles c where c.id = cleaner_id and c.status = 'approved' and c.is_listed));
create policy availability_rules_own_read on public.availability_rules for select to authenticated
  using (cleaner_id = (select auth.uid()));
create policy availability_rules_own_insert on public.availability_rules for insert to authenticated
  with check (cleaner_id = (select auth.uid()));
create policy availability_rules_own_delete on public.availability_rules for delete to authenticated
  using (cleaner_id = (select auth.uid()));

-- availability_blocks: owner only (customers see availability through get_cleaner_availability) -
create policy availability_blocks_own_read on public.availability_blocks for select to authenticated
  using (cleaner_id = (select auth.uid()));
create policy availability_blocks_own_insert on public.availability_blocks for insert to authenticated
  with check (cleaner_id = (select auth.uid()));
create policy availability_blocks_own_delete on public.availability_blocks for delete to authenticated
  using (cleaner_id = (select auth.uid()));

-- properties: the customer's own saved addresses ------------------------------------------------
grant select, delete on public.properties to authenticated;
grant insert (owner_id, label, address_line, unit, city, zip, access_notes) on public.properties to authenticated;
grant update (label, address_line, unit, city, zip, access_notes) on public.properties to authenticated;
create policy properties_own_read on public.properties for select to authenticated
  using (owner_id = (select auth.uid()));
create policy properties_own_insert on public.properties for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.app_role()) = 'customer');
create policy properties_own_update on public.properties for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy properties_own_delete on public.properties for delete to authenticated
  using (owner_id = (select auth.uid()));

-- bookings: READ ONLY for the two participants. No insert/update/delete grant exists. -------------
grant select on public.bookings to authenticated;
create policy bookings_customer_read on public.bookings for select to authenticated
  using (customer_id = (select auth.uid()));
create policy bookings_cleaner_read on public.bookings for select to authenticated
  using (cleaner_id = (select auth.uid()));

-- booking_addresses: customer always; cleaner only once the booking is accepted or completed ------
grant select on public.booking_addresses to authenticated;
create policy booking_addresses_customer_read on public.booking_addresses for select to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_id and b.customer_id = (select auth.uid())));
create policy booking_addresses_cleaner_read on public.booking_addresses for select to authenticated
  using (exists (select 1 from public.bookings b
                  where b.id = booking_id and b.cleaner_id = (select auth.uid())
                    and b.status in ('accepted', 'completed')));

-- booking_events: participants read; only the RPCs write ----------------------------------------
grant select on public.booking_events to authenticated;
create policy booking_events_party_read on public.booking_events for select to authenticated
  using (exists (select 1 from public.bookings b
                  where b.id = booking_id and (select auth.uid()) in (b.customer_id, b.cleaner_id)));

-- reviews: public read, but the customer's id stays out of the grant (anon never sees booking_id) -
grant select (id, cleaner_id, rating, body, created_at) on public.reviews to anon;
grant select (id, booking_id, cleaner_id, rating, body, created_at) on public.reviews to authenticated;
create policy reviews_public_read on public.reviews for select to anon, authenticated using (true);

-- admin_audit: RLS on, no policy and no grant. Only the admin_* RPCs (security definer) write it.

-- ---------------------------------------------------------------------------------------------
-- Reference data (idempotent). It lives in the migration because hosted projects get no seed.sql.
-- ---------------------------------------------------------------------------------------------
insert into public.app_flags (key, enabled, note) values
  ('signup_open',               false, 'UX only. The real control is the Supabase dashboard sign-up setting (D-019 item 4).'),
  ('payments_enabled',          false, 'Copy only. The payment Functions return 501 whatever this says (D-019).'),
  ('background_checks_enabled', false, 'Copy only. No vendor is connected (D-019).'),
  ('google_signin_enabled',     true,  'Shows the Continue with Google button.')
on conflict (key) do nothing;

insert into public.services (id, sort_order, bookable) values
  ('standard', 1, true), ('deep', 2, true), ('moveout', 3, true), ('str', 4, true),
  ('postconstruction', 5, false)   -- quote only: not bookable in this build
on conflict (id) do nothing;

-- Launch price guides in cents from docs/01-business-model.md section 2 (an assumption, used only to
-- prefill the cleaner's own prices). Size 4 = "4BR+" starting price. Post-construction is a quote: no rows.
insert into public.service_price_guides (service_id, home_size, guide_cents) values
  ('standard', 1, 12000), ('standard', 2, 15000), ('standard', 3, 18500), ('standard', 4, 23000),
  ('deep',     1, 19000), ('deep',     2, 24000), ('deep',     3, 30000), ('deep',     4, 37000),
  ('moveout',  1, 21000), ('moveout',  2, 27000), ('moveout',  3, 34000), ('moveout',  4, 42000),
  ('str',      1,  9500), ('str',      2, 13000), ('str',      3, 16500), ('str',      4, 21000)
on conflict (service_id, home_size) do nothing;

-- Served ZIP codes: every "Standard" (not PO Box, not Unique) ZIP that ZipDataMaps lists for
-- Miami-Dade ("Dade County"), Broward and Palm Beach counties, 186 rows.
-- Source: https://www.zipdatamaps.com/en/us/zip-list/msa/zip-codes-in-miami-fort-lauderdale-west-palm-beach-fl
-- (third-party list of USPS data, retrieved 2026-12-10; city = USPS primary place name). Three ZIPs
-- of that MSA list that sit in Hendry, Martin and Glades counties are left out on purpose.
-- Check against USPS (https://tools.usps.com/zip-code-lookup.htm) before launch. An unknown ZIP is answered
-- honestly with area_not_served; extend this list with a new migration, never by editing this one.
insert into public.zip_codes (zip, city, county) values
  -- miami_dade
  ('33010', 'Hialeah', 'miami_dade'),
  ('33012', 'Hialeah', 'miami_dade'),
  ('33013', 'Hialeah', 'miami_dade'),
  ('33014', 'Hialeah', 'miami_dade'),
  ('33015', 'Hialeah', 'miami_dade'),
  ('33016', 'Hialeah', 'miami_dade'),
  ('33018', 'Hialeah', 'miami_dade'),
  ('33030', 'Homestead', 'miami_dade'),
  ('33031', 'Homestead', 'miami_dade'),
  ('33032', 'Homestead', 'miami_dade'),
  ('33033', 'Homestead', 'miami_dade'),
  ('33034', 'Homestead', 'miami_dade'),
  ('33035', 'Homestead', 'miami_dade'),
  ('33054', 'Opa-locka', 'miami_dade'),
  ('33055', 'Opa-locka', 'miami_dade'),
  ('33056', 'Miami Gardens', 'miami_dade'),
  ('33109', 'Miami Beach', 'miami_dade'),
  ('33122', 'Miami', 'miami_dade'),
  ('33125', 'Miami', 'miami_dade'),
  ('33126', 'Miami', 'miami_dade'),
  ('33127', 'Miami', 'miami_dade'),
  ('33128', 'Miami', 'miami_dade'),
  ('33129', 'Miami', 'miami_dade'),
  ('33130', 'Miami', 'miami_dade'),
  ('33131', 'Miami', 'miami_dade'),
  ('33132', 'Miami', 'miami_dade'),
  ('33133', 'Miami', 'miami_dade'),
  ('33134', 'Miami', 'miami_dade'),
  ('33135', 'Miami', 'miami_dade'),
  ('33136', 'Miami', 'miami_dade'),
  ('33137', 'Miami', 'miami_dade'),
  ('33138', 'Miami', 'miami_dade'),
  ('33139', 'Miami Beach', 'miami_dade'),
  ('33140', 'Miami Beach', 'miami_dade'),
  ('33141', 'Miami Beach', 'miami_dade'),
  ('33142', 'Miami', 'miami_dade'),
  ('33143', 'Miami', 'miami_dade'),
  ('33144', 'Miami', 'miami_dade'),
  ('33145', 'Miami', 'miami_dade'),
  ('33146', 'Miami', 'miami_dade'),
  ('33147', 'Miami', 'miami_dade'),
  ('33149', 'Key Biscayne', 'miami_dade'),
  ('33150', 'Miami', 'miami_dade'),
  ('33154', 'Miami Beach', 'miami_dade'),
  ('33155', 'Miami', 'miami_dade'),
  ('33156', 'Miami', 'miami_dade'),
  ('33157', 'Miami', 'miami_dade'),
  ('33158', 'Miami', 'miami_dade'),
  ('33160', 'North Miami Beach', 'miami_dade'),
  ('33161', 'Miami', 'miami_dade'),
  ('33162', 'Miami', 'miami_dade'),
  ('33165', 'Miami', 'miami_dade'),
  ('33166', 'Miami', 'miami_dade'),
  ('33167', 'Miami', 'miami_dade'),
  ('33168', 'Miami', 'miami_dade'),
  ('33169', 'Miami', 'miami_dade'),
  ('33170', 'Miami', 'miami_dade'),
  ('33172', 'Miami', 'miami_dade'),
  ('33173', 'Miami', 'miami_dade'),
  ('33174', 'Miami', 'miami_dade'),
  ('33175', 'Miami', 'miami_dade'),
  ('33176', 'Miami', 'miami_dade'),
  ('33177', 'Miami', 'miami_dade'),
  ('33178', 'Miami', 'miami_dade'),
  ('33179', 'Miami', 'miami_dade'),
  ('33180', 'Miami', 'miami_dade'),
  ('33181', 'Miami', 'miami_dade'),
  ('33182', 'Miami', 'miami_dade'),
  ('33183', 'Miami', 'miami_dade'),
  ('33184', 'Miami', 'miami_dade'),
  ('33185', 'Miami', 'miami_dade'),
  ('33186', 'Miami', 'miami_dade'),
  ('33187', 'Miami', 'miami_dade'),
  ('33189', 'Miami', 'miami_dade'),
  ('33190', 'Miami', 'miami_dade'),
  ('33193', 'Miami', 'miami_dade'),
  ('33194', 'Miami', 'miami_dade'),
  ('33195', 'Miami', 'miami_dade'),
  ('33196', 'Miami', 'miami_dade'),
  ('33198', 'Miami', 'miami_dade'),
  -- broward
  ('33004', 'Dania', 'broward'),
  ('33009', 'Hallandale', 'broward'),
  ('33019', 'Hollywood', 'broward'),
  ('33020', 'Hollywood', 'broward'),
  ('33021', 'Hollywood', 'broward'),
  ('33023', 'Hollywood', 'broward'),
  ('33024', 'Hollywood', 'broward'),
  ('33025', 'Hollywood', 'broward'),
  ('33026', 'Hollywood', 'broward'),
  ('33027', 'Hollywood', 'broward'),
  ('33028', 'Pembroke Pines', 'broward'),
  ('33029', 'Hollywood', 'broward'),
  ('33060', 'Pompano Beach', 'broward'),
  ('33062', 'Pompano Beach', 'broward'),
  ('33063', 'Pompano Beach', 'broward'),
  ('33064', 'Pompano Beach', 'broward'),
  ('33065', 'Coral Springs', 'broward'),
  ('33066', 'Pompano Beach', 'broward'),
  ('33067', 'Pompano Beach', 'broward'),
  ('33068', 'Pompano Beach', 'broward'),
  ('33069', 'Pompano Beach', 'broward'),
  ('33071', 'Coral Springs', 'broward'),
  ('33073', 'Pompano Beach', 'broward'),
  ('33076', 'Pompano Beach', 'broward'),
  ('33301', 'Fort Lauderdale', 'broward'),
  ('33304', 'Fort Lauderdale', 'broward'),
  ('33305', 'Fort Lauderdale', 'broward'),
  ('33306', 'Fort Lauderdale', 'broward'),
  ('33308', 'Fort Lauderdale', 'broward'),
  ('33309', 'Fort Lauderdale', 'broward'),
  ('33311', 'Fort Lauderdale', 'broward'),
  ('33312', 'Fort Lauderdale', 'broward'),
  ('33313', 'Fort Lauderdale', 'broward'),
  ('33314', 'Fort Lauderdale', 'broward'),
  ('33315', 'Fort Lauderdale', 'broward'),
  ('33316', 'Fort Lauderdale', 'broward'),
  ('33317', 'Fort Lauderdale', 'broward'),
  ('33319', 'Fort Lauderdale', 'broward'),
  ('33321', 'Fort Lauderdale', 'broward'),
  ('33322', 'Fort Lauderdale', 'broward'),
  ('33323', 'Fort Lauderdale', 'broward'),
  ('33324', 'Fort Lauderdale', 'broward'),
  ('33325', 'Fort Lauderdale', 'broward'),
  ('33326', 'Fort Lauderdale', 'broward'),
  ('33327', 'Fort Lauderdale', 'broward'),
  ('33328', 'Fort Lauderdale', 'broward'),
  ('33330', 'Fort Lauderdale', 'broward'),
  ('33331', 'Fort Lauderdale', 'broward'),
  ('33332', 'Fort Lauderdale', 'broward'),
  ('33334', 'Fort Lauderdale', 'broward'),
  ('33351', 'Fort Lauderdale', 'broward'),
  ('33388', 'Plantation', 'broward'),
  ('33394', 'Fort Lauderdale', 'broward'),
  ('33441', 'Deerfield Beach', 'broward'),
  ('33442', 'Deerfield Beach', 'broward'),
  -- palm_beach
  ('33401', 'West Palm Beach', 'palm_beach'),
  ('33403', 'West Palm Beach', 'palm_beach'),
  ('33404', 'West Palm Beach', 'palm_beach'),
  ('33405', 'West Palm Beach', 'palm_beach'),
  ('33406', 'West Palm Beach', 'palm_beach'),
  ('33407', 'West Palm Beach', 'palm_beach'),
  ('33408', 'North Palm Beach', 'palm_beach'),
  ('33409', 'West Palm Beach', 'palm_beach'),
  ('33410', 'Palm Beach Gardens', 'palm_beach'),
  ('33411', 'West Palm Beach', 'palm_beach'),
  ('33412', 'West Palm Beach', 'palm_beach'),
  ('33413', 'West Palm Beach', 'palm_beach'),
  ('33414', 'Wellington', 'palm_beach'),
  ('33415', 'West Palm Beach', 'palm_beach'),
  ('33417', 'West Palm Beach', 'palm_beach'),
  ('33418', 'Palm Beach Gardens', 'palm_beach'),
  ('33426', 'Boynton Beach', 'palm_beach'),
  ('33428', 'Boca Raton', 'palm_beach'),
  ('33430', 'Belle Glade', 'palm_beach'),
  ('33431', 'Boca Raton', 'palm_beach'),
  ('33432', 'Boca Raton', 'palm_beach'),
  ('33433', 'Boca Raton', 'palm_beach'),
  ('33434', 'Boca Raton', 'palm_beach'),
  ('33435', 'Boynton Beach', 'palm_beach'),
  ('33436', 'Boynton Beach', 'palm_beach'),
  ('33437', 'Boynton Beach', 'palm_beach'),
  ('33438', 'Canal Point', 'palm_beach'),
  ('33444', 'Delray Beach', 'palm_beach'),
  ('33445', 'Delray Beach', 'palm_beach'),
  ('33446', 'Delray Beach', 'palm_beach'),
  ('33449', 'Lake Worth', 'palm_beach'),
  ('33458', 'Jupiter', 'palm_beach'),
  ('33460', 'Lake Worth Beach', 'palm_beach'),
  ('33461', 'Lake Worth', 'palm_beach'),
  ('33462', 'Lake Worth', 'palm_beach'),
  ('33463', 'Lake Worth', 'palm_beach'),
  ('33467', 'Lake Worth', 'palm_beach'),
  ('33470', 'Loxahatchee', 'palm_beach'),
  ('33472', 'Boynton Beach', 'palm_beach'),
  ('33473', 'Boynton Beach', 'palm_beach'),
  ('33476', 'Pahokee', 'palm_beach'),
  ('33477', 'Jupiter', 'palm_beach'),
  ('33478', 'Jupiter', 'palm_beach'),
  ('33480', 'Palm Beach', 'palm_beach'),
  ('33483', 'Delray Beach', 'palm_beach'),
  ('33484', 'Delray Beach', 'palm_beach'),
  ('33486', 'Boca Raton', 'palm_beach'),
  ('33487', 'Boca Raton', 'palm_beach'),
  ('33493', 'South Bay', 'palm_beach'),
  ('33496', 'Boca Raton', 'palm_beach'),
  ('33498', 'Boca Raton', 'palm_beach')
on conflict (zip) do nothing;
