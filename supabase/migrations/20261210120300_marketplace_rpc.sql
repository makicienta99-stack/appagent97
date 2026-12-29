-- 0300 marketplace RPCs: search, availability, booking requests, status machine, reviews,
-- cleaner submission and the request-expiry job.
-- Owner: supabase-integration-expert (Rafael). Applied by the leader by hand (D-013).
-- Depends on: 0000 (private.app_role), 0100 (tables), 0200 (private.compute_fees, public.marketplace_settings).
--
-- Rules for every function here:
--   * errors are `raise exception '<code>' using errcode = 'P0001'` (codes in docs/07-app-spec.md section 5);
--   * security definer functions set search_path = '' and use schema-qualified names;
--   * `revoke ... from public, anon, authenticated` first, then grant only to the roles that need it;
--   * the client never sends a price: create_booking only COMPARES p_expected_total_cents with the
--     server total from private.compute_fees and never stores the client value.

-- ---------------------------------------------------------------------------------------------
-- Private helpers (schema `private`, not exposed through the Data API)
-- ---------------------------------------------------------------------------------------------
create or replace function private.mkt_setting(p_key text, p_default integer) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.value_int from public.marketplace_settings s where s.key = p_key), p_default);
$$;

-- Window boundaries in America/New_York: morning 08:00-12:00, afternoon 12:00-16:00.
create or replace function private.mkt_window_start(p_date date, p_window public.time_window) returns timestamptz
language sql stable set search_path = '' as $$
  select timezone('America/New_York', p_date::timestamp + case p_window when 'morning' then time '08:00' else time '12:00' end);
$$;
create or replace function private.mkt_window_end(p_date date, p_window public.time_window) returns timestamptz
language sql stable set search_path = '' as $$
  select timezone('America/New_York', p_date::timestamp + case p_window when 'morning' then time '12:00' else time '16:00' end);
$$;
revoke all on function private.mkt_setting(text, integer), private.mkt_window_start(date, public.time_window),
  private.mkt_window_end(date, public.time_window) from public, anon, authenticated;

-- Expiry sweep: requested -> expired when the reply deadline has passed. Called by the pg_cron job
-- below and at the start of create_booking / transition_booking (lazy expiry, works without pg_cron).
-- skip locked: a row that another transaction is changing right now is left for the next sweep.
create or replace function private.expire_stale_bookings() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  with stale as (
    select b.id from public.bookings b
     where b.status = 'requested' and b.reply_by < now()
     order by b.reply_by limit 500
       for update skip locked
  ), upd as (
    update public.bookings b set status = 'expired' from stale where b.id = stale.id returning b.id
  ), ev as (
    insert into public.booking_events (booking_id, actor_id, from_status, to_status, reason)
    select id, null, 'requested', 'expired', 'reply_by_passed' from upd returning 1
  )
  select count(*) into v_n from ev;
  return v_n;
end $$;
revoke all on function private.expire_stale_bookings() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- search_cleaners: approved + listed cleaners that serve p_zip. SECURITY INVOKER, so the caller's
-- RLS applies (anon sees exactly what the public policies allow).
-- ---------------------------------------------------------------------------------------------
create or replace function public.search_cleaners(
  p_zip text,
  p_service_id text default null,
  p_home_size smallint default null,
  p_language text default null,
  p_bg_completed_only boolean default false,
  p_sort text default 'rating',
  p_limit integer default 20,
  p_offset integer default 0
) returns table (
  cleaner_id uuid, display_name text, languages text[], rating_avg numeric, rating_count integer,
  background_check_status public.bg_check_status, from_price_cents integer, total_count bigint
)
language plpgsql stable security invoker set search_path = ''
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if p_zip is null or p_zip !~ '^\d{5}$' then
    raise exception 'invalid_zip' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.zip_codes z where z.zip = p_zip) then
    raise exception 'area_not_served' using errcode = 'P0001';
  end if;

  return query
  with matches as (
    select c.id, c.display_name, c.languages, c.rating_avg, c.rating_count, c.background_check_status,
           (select min(cs.price_cents) from public.cleaner_services cs
             where cs.cleaner_id = c.id and cs.is_active
               and (p_service_id is null or cs.service_id = p_service_id)
               and (p_home_size is null or cs.home_size = p_home_size))::integer as from_price
      from public.cleaner_profiles c
     where c.status = 'approved' and c.is_listed
       and exists (select 1 from public.cleaner_zips cz where cz.cleaner_id = c.id and cz.zip = p_zip)
       and (p_language is null or p_language = any (c.languages))
       and (not coalesce(p_bg_completed_only, false) or c.background_check_status = 'completed')
  )
  select m.id, m.display_name, m.languages, m.rating_avg, m.rating_count, m.background_check_status,
         m.from_price, count(*) over ()
    from matches m
   where m.from_price is not null            -- a cleaner with nothing bookable for this search is not listed
   order by case when p_sort = 'price' then m.from_price end asc nulls last,
            case when p_sort is distinct from 'price' then m.rating_avg end desc nulls last,
            m.rating_count desc, m.id
   limit v_limit offset v_offset;
end $$;
revoke all on function public.search_cleaners(text, text, smallint, text, boolean, text, integer, integer) from public, anon, authenticated;
grant execute on function public.search_cleaners(text, text, smallint, text, boolean, text, integer, integer) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- get_cleaner_availability: weekly rules - blocks - taken windows - windows that are too soon.
-- Definer (it must look at bookings), but returns booleans only: a taken window and a blocked day
-- look the same, so no booking data leaks. Weekday 0 = Sunday.
-- ---------------------------------------------------------------------------------------------
create or replace function public.get_cleaner_availability(
  p_cleaner_id uuid, p_from date default null, p_days integer default 28
) returns table (service_date date, time_window public.time_window, available boolean)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/New_York')::date;
  v_from date := greatest(coalesce(p_from, (now() at time zone 'America/New_York')::date), (now() at time zone 'America/New_York')::date);
  v_days integer := least(greatest(coalesce(p_days, 28), 1), 60);
  v_lead integer := private.mkt_setting('min_lead_hours', 24);
begin
  if not exists (select 1 from public.cleaner_profiles c
                  where c.id = p_cleaner_id and c.status = 'approved' and c.is_listed) then
    return;
  end if;

  return query
  select d::date, r.time_window,
         (not exists (select 1 from public.availability_blocks ab
                       where ab.cleaner_id = p_cleaner_id and ab.block_date = d::date)
          and not exists (select 1 from public.bookings b
                           where b.cleaner_id = p_cleaner_id and b.service_date = d::date and b.time_window = r.time_window
                             and (b.status in ('accepted', 'completed') or (b.status = 'requested' and b.reply_by >= now())))
          and private.mkt_window_start(d::date, r.time_window) >= now() + make_interval(hours => v_lead))
    from generate_series(v_from, v_from + (v_days - 1), interval '1 day') d
    join public.availability_rules r
      on r.cleaner_id = p_cleaner_id and r.weekday = extract(dow from d)::smallint
   order by d, r.time_window;
end $$;
revoke all on function public.get_cleaner_availability(uuid, date, integer) from public, anon, authenticated;
grant execute on function public.get_cleaner_availability(uuid, date, integer) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- create_booking
-- Deviation from the spec signature: Postgres needs every parameter after the first defaulted one to
-- have a default, so p_contact_name, p_contact_phone and p_expected_total_cents are `default null`.
-- They are still REQUIRED: null raises invalid_input.
-- ---------------------------------------------------------------------------------------------
create or replace function public.create_booking(
  p_cleaner_id uuid,
  p_service_id text,
  p_home_size smallint,
  p_service_date date,
  p_time_window public.time_window,
  p_property_id uuid default null,
  p_address jsonb default null,
  p_save_address boolean default false,
  p_contact_name text default null,
  p_contact_phone text default null,
  p_notes text default null,
  p_expected_total_cents integer default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.user_role;
  v_chosen timestamptz;
  v_line text; v_unit text; v_city text; v_zip text; v_access text;
  v_contact text := btrim(p_contact_name);
  v_phone text := btrim(p_contact_phone);
  v_notes text := nullif(btrim(p_notes), '');
  v_price integer;
  v_fees record;
  v_start timestamptz; v_end timestamptz; v_reply timestamptz;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'sign_in_required' using errcode = 'P0001';
  end if;
  select p.role, p.account_type_chosen_at into v_role, v_chosen from public.profiles p where p.id = v_uid;
  if v_role is distinct from 'customer' or v_chosen is null then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  perform private.expire_stale_bookings();

  -- shape checks (nothing is trusted from the client)
  if p_cleaner_id is null or p_service_id is null or p_service_date is null or p_time_window is null
     or p_home_size is null or p_home_size not between 1 and 4 or p_expected_total_cents is null
     or v_contact is null or char_length(v_contact) not between 2 and 80
     or v_phone is null or char_length(v_phone) not between 7 and 32
     or (v_notes is not null and char_length(v_notes) > 1000) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.services s where s.id = p_service_id and s.bookable) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  -- Caps: 10 open requests and 30 creations per rolling day per customer. The advisory lock serialises one
  -- customer's concurrent calls so the counts cannot be raced (F42); it is released at the end of the transaction.
  perform pg_advisory_xact_lock(hashtext(v_uid::text));
  if (select count(*) from public.bookings b where b.customer_id = v_uid and b.status = 'requested') >= 10
     or (select count(*) from public.bookings b where b.customer_id = v_uid and b.created_at > now() - interval '1 day') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  -- address: a saved property of the caller, or the p_address object
  if p_property_id is not null then
    select pr.address_line, pr.unit, pr.city, pr.zip, pr.access_notes
      into v_line, v_unit, v_city, v_zip, v_access
      from public.properties pr where pr.id = p_property_id and pr.owner_id = v_uid;
    if not found then
      raise exception 'not_allowed' using errcode = 'P0001';
    end if;
  else
    if p_address is null or jsonb_typeof(p_address) <> 'object' then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
    v_line := btrim(p_address ->> 'address_line');
    v_unit := nullif(btrim(p_address ->> 'unit'), '');
    v_city := btrim(p_address ->> 'city');
    v_zip := btrim(p_address ->> 'zip');
    v_access := nullif(btrim(p_address ->> 'access_notes'), '');
    if v_line is null or char_length(v_line) not between 3 and 200
       or v_city is null or char_length(v_city) not between 2 and 80
       or char_length(coalesce(v_unit, '')) > 40 or char_length(coalesce(v_access, '')) > 500 then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
  end if;
  if v_zip is null or v_zip !~ '^\d{5}$' then
    raise exception 'invalid_zip' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.zip_codes z where z.zip = v_zip) then
    raise exception 'area_not_served' using errcode = 'P0001';
  end if;

  -- the cleaner must be public and serve this ZIP
  if not exists (select 1 from public.cleaner_profiles c
                  where c.id = p_cleaner_id and c.status = 'approved' and c.is_listed) then
    raise exception 'slot_unavailable' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.cleaner_zips cz where cz.cleaner_id = p_cleaner_id and cz.zip = v_zip) then
    raise exception 'area_not_served' using errcode = 'P0001';
  end if;

  -- lead time, then the weekly rule and blocks
  v_start := private.mkt_window_start(p_service_date, p_time_window);
  v_end := private.mkt_window_end(p_service_date, p_time_window);
  if v_start < now() + make_interval(hours => private.mkt_setting('min_lead_hours', 24)) then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.availability_rules r
                  where r.cleaner_id = p_cleaner_id and r.weekday = extract(dow from p_service_date)::smallint
                    and r.time_window = p_time_window)
     or exists (select 1 from public.availability_blocks ab
                 where ab.cleaner_id = p_cleaner_id and ab.block_date = p_service_date) then
    raise exception 'slot_unavailable' using errcode = 'P0001';
  end if;

  -- price comes from the cleaner's own active price list; fees from the one fee function
  select cs.price_cents into v_price from public.cleaner_services cs
   where cs.cleaner_id = p_cleaner_id and cs.service_id = p_service_id and cs.home_size = p_home_size and cs.is_active;
  if v_price is null then
    raise exception 'slot_unavailable' using errcode = 'P0001';
  end if;
  select * into v_fees from private.compute_fees(v_price, v_uid, p_cleaner_id);
  if v_fees.total_cents is distinct from p_expected_total_cents then
    raise exception 'price_changed' using errcode = 'P0001';   -- nothing stored; the client value is only compared
  end if;

  v_reply := least(now() + make_interval(hours => private.mkt_setting('reply_window_hours', 24)),
                   v_start - make_interval(hours => private.mkt_setting('reply_before_start_hours', 2)));

  begin
    insert into public.bookings (customer_id, cleaner_id, service_id, home_size, zip, service_date, time_window,
                                 starts_at, ends_at, reply_by, price_cents, booking_fee_bps, booking_fee_cents,
                                 commission_bps, commission_cents, total_cents, cleaner_payout_cents)
    values (v_uid, p_cleaner_id, p_service_id, p_home_size, v_zip, p_service_date, p_time_window,
            v_start, v_end, v_reply, v_price, v_fees.booking_fee_bps, v_fees.booking_fee_cents,
            v_fees.commission_bps, v_fees.commission_cents, v_fees.total_cents, v_fees.cleaner_payout_cents)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'slot_unavailable' using errcode = 'P0001';
  end;

  insert into public.booking_addresses (booking_id, address_line, unit, city, zip, access_notes, contact_name, contact_phone, customer_notes)
  values (v_id, v_line, v_unit, v_city, v_zip, v_access, v_contact, v_phone, v_notes);

  if p_save_address and p_property_id is null
     and (select count(*) from public.properties pr where pr.owner_id = v_uid) < 10 then
    insert into public.properties (owner_id, label, address_line, unit, city, zip, access_notes)
    values (v_uid, coalesce(nullif(left(btrim(p_address ->> 'label'), 60), ''), 'Home'), v_line, v_unit, v_city, v_zip, v_access);
  end if;

  insert into public.booking_events (booking_id, actor_id, from_status, to_status)
  values (v_id, v_uid, null, 'requested');
  return v_id;
end $$;
revoke all on function public.create_booking(uuid, text, smallint, date, public.time_window, uuid, jsonb, boolean, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.create_booking(uuid, text, smallint, date, public.time_window, uuid, jsonb, boolean, text, text, text, integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- transition_booking: the only way a booking's status changes.
--   requested -> accepted   cleaner (before reply_by)      requested -> declined  cleaner
--   requested -> canceled   customer                       accepted  -> completed cleaner (now >= starts_at)
--   accepted  -> canceled   customer or cleaner (now < starts_at)
--   requested -> expired    system only (never a client)
-- An actor who is not allowed an edge gets not_allowed; a pair that is not an edge gets invalid_transition;
-- accepting something that is no longer `requested` gets request_taken.
-- ---------------------------------------------------------------------------------------------
create or replace function public.transition_booking(
  p_booking_id uuid, p_to public.booking_status, p_reason text default null
) returns public.booking_status
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  b public.bookings%rowtype;
  v_is_customer boolean;
  v_is_cleaner boolean;
  v_reason text := left(nullif(btrim(p_reason), ''), 500);
begin
  if v_uid is null then
    raise exception 'sign_in_required' using errcode = 'P0001';
  end if;
  perform private.expire_stale_bookings();

  select * into b from public.bookings where id = p_booking_id for update;
  if not found or v_uid not in (b.customer_id, b.cleaner_id) then
    raise exception 'not_allowed' using errcode = 'P0001';   -- same answer for "missing" and "not yours"
  end if;
  v_is_customer := (v_uid = b.customer_id);
  v_is_cleaner := (v_uid = b.cleaner_id);

  if p_to is null or p_to = 'expired' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;

  -- A cleaner who is not approved (suspended, pending re-review) cannot accept or complete work (F41).
  if p_to in ('accepted', 'completed') and v_is_cleaner
     and not exists (select 1 from public.cleaner_profiles c where c.id = b.cleaner_id and c.status = 'approved') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if p_to = 'accepted' then
    if not v_is_cleaner then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    if b.status <> 'requested' or now() >= b.reply_by then
      raise exception 'request_taken' using errcode = 'P0001';
    end if;
  elsif b.status = 'requested' and p_to = 'declined' then
    if not v_is_cleaner then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  elsif b.status = 'requested' and p_to = 'canceled' then
    if not v_is_customer then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  elsif b.status = 'accepted' and p_to = 'completed' then
    if not v_is_cleaner then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    if now() < b.starts_at then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  elsif b.status = 'accepted' and p_to = 'canceled' then
    if now() >= b.starts_at then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  else
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;

  update public.bookings
     set status = p_to,
         cancel_reason = case when p_to in ('declined', 'canceled') then v_reason else cancel_reason end
   where id = b.id;
  insert into public.booking_events (booking_id, actor_id, from_status, to_status, reason)
  values (b.id, v_uid, b.status, p_to, v_reason);
  return p_to;
end $$;
revoke all on function public.transition_booking(uuid, public.booking_status, text) from public, anon, authenticated;
grant execute on function public.transition_booking(uuid, public.booking_status, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- submit_review: the booking's customer, completed bookings only, once.
-- ---------------------------------------------------------------------------------------------
create or replace function public.submit_review(p_booking_id uuid, p_rating integer, p_body text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  b public.bookings%rowtype;
  v_body text := nullif(btrim(p_body), '');
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'sign_in_required' using errcode = 'P0001';
  end if;
  select * into b from public.bookings where id = p_booking_id for update;
  if not found or b.customer_id <> v_uid then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'invalid_rating' using errcode = 'P0001';
  end if;
  if v_body is not null and char_length(v_body) > 2000 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if b.status <> 'completed' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.reviews r where r.booking_id = b.id) then
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;
  begin
    insert into public.reviews (booking_id, customer_id, cleaner_id, rating, body)
    values (b.id, v_uid, b.cleaner_id, p_rating, v_body) returning id into v_id;
  exception when unique_violation then
    raise exception 'already_reviewed' using errcode = 'P0001';
  end;
  return v_id;
end $$;
revoke all on function public.submit_review(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.submit_review(uuid, integer, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- submit_cleaner_profile: draft or changes_requested -> pending_review, once the profile is complete.
-- Submitting also lists the profile (is_listed = true): it only becomes public once an admin approves,
-- and the cleaner can switch the listing off afterwards.
-- ---------------------------------------------------------------------------------------------
create or replace function public.submit_cleaner_profile() returns public.cleaner_status
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  c public.cleaner_profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'sign_in_required' using errcode = 'P0001';
  end if;
  if private.app_role() is distinct from 'cleaner' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  select * into c from public.cleaner_profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_incomplete' using errcode = 'P0001';
  end if;
  if c.status not in ('draft', 'changes_requested') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.cleaner_services cs where cs.cleaner_id = v_uid and cs.is_active)
     or not exists (select 1 from public.cleaner_zips cz where cz.cleaner_id = v_uid)
     or not exists (select 1 from public.availability_rules r where r.cleaner_id = v_uid) then
    raise exception 'profile_incomplete' using errcode = 'P0001';
  end if;
  update public.cleaner_profiles set status = 'pending_review', submitted_at = now(), is_listed = true where id = v_uid;
  return 'pending_review';
end $$;
revoke all on function public.submit_cleaner_profile() from public, anon, authenticated;
grant execute on function public.submit_cleaner_profile() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- F39: an approved cleaner who edits their public name, bio or languages goes back to review.
-- Runs as the caller (not security definer), so it only fires for client edits; the admin RPCs and the
-- leader's SQL editor run as other roles and are not affected. The profile drops off public search
-- (the public policy needs status = 'approved') until an admin approves it again.
-- ---------------------------------------------------------------------------------------------
create or replace function private.cleaner_profile_rereview() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') and old.status = 'approved'
     and (new.display_name is distinct from old.display_name
          or new.bio is distinct from old.bio
          or new.languages is distinct from old.languages) then
    new.status := 'pending_review';
    new.submitted_at := now();
  end if;
  return new;
end $$;
revoke all on function private.cleaner_profile_rereview() from public, anon, authenticated;
create trigger cleaner_profiles_rereview before update on public.cleaner_profiles
  for each row execute function private.cleaner_profile_rereview();

-- ---------------------------------------------------------------------------------------------
-- Expiry job. pg_cron may not be enabled yet (Free plan: the leader enables it in the dashboard).
-- If it is missing, or scheduling fails for any reason, this migration still succeeds: the RPCs above
-- expire stale requests lazily on every booking call.
-- ---------------------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.schedule('expire-bookings', '*/10 * * * *', 'select private.expire_stale_bookings()');
    exception when others then
      raise notice 'expire-bookings job not scheduled (%): lazy expiry in the RPCs still applies', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not available: lazy expiry in the RPCs still applies';
  end if;
end $$;
