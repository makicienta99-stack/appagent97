-- 0400 admin RPCs: read-only lists and cleaner review for the `admin` role (D-019 item 6).
-- Owner: supabase-integration-expert (Rafael). Applied by the leader by hand (D-013).
-- Depends on: 0000 (private.assert_admin), 0100 (tables). Runs after 0300 only because of the timestamp order.
--
-- Every function: security definer, search_path = '', and its FIRST statement is private.assert_admin()
-- (raises not_allowed for any non-admin, including super_admin, and mfa_required for an aal1 admin).
-- Execute is granted to `authenticated` only; the admin check is inside. There are no admin RLS
-- policies and no admin table grants. Lists return names, roles, dates and totals only:
-- no emails, no phone numbers, no street addresses. No admin RPC changes roles, prices, fees,
-- memberships or background-check status. Every write adds an admin_audit row.

-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_overview()
returns table (
  users_total bigint, customers bigint, cleaners bigint,
  cleaners_pending_review bigint, cleaners_approved bigint, cleaners_suspended bigint,
  bookings_total bigint, bookings_requested bigint, bookings_accepted bigint, bookings_completed bigint,
  bookings_canceled bigint, bookings_declined bigint, bookings_expired bigint,
  completed_price_cents bigint, completed_booking_fee_cents bigint, completed_commission_cents bigint
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.assert_admin();
  return query
  select
    (select count(*) from public.profiles),
    (select count(*) from public.profiles p where p.role = 'customer'),
    (select count(*) from public.profiles p where p.role = 'cleaner'),
    (select count(*) from public.cleaner_profiles c where c.status = 'pending_review'),
    (select count(*) from public.cleaner_profiles c where c.status = 'approved'),
    (select count(*) from public.cleaner_profiles c where c.status = 'suspended'),
    (select count(*) from public.bookings),
    (select count(*) from public.bookings b where b.status = 'requested'),
    (select count(*) from public.bookings b where b.status = 'accepted'),
    (select count(*) from public.bookings b where b.status = 'completed'),
    (select count(*) from public.bookings b where b.status = 'canceled'),
    (select count(*) from public.bookings b where b.status = 'declined'),
    (select count(*) from public.bookings b where b.status = 'expired'),
    (select coalesce(sum(b.price_cents), 0) from public.bookings b where b.status = 'completed')::bigint,
    (select coalesce(sum(b.booking_fee_cents), 0) from public.bookings b where b.status = 'completed')::bigint,
    (select coalesce(sum(b.commission_cents), 0) from public.bookings b where b.status = 'completed')::bigint;
end $$;

-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_list_users(
  p_search text default null, p_limit integer default 25, p_offset integer default 0
) returns table (
  user_id uuid, full_name text, role public.user_role, preferred_language text,
  created_at timestamptz, total_count bigint
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(p_search), '');
begin
  perform private.assert_admin();
  return query
  select p.id, p.full_name, p.role, p.preferred_language, p.created_at, count(*) over ()
    from public.profiles p
   where v_search is null
      or p.full_name ilike '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\'
   order by p.created_at desc, p.id
   limit v_limit offset v_offset;
end $$;

-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_list_cleaners(
  p_status public.cleaner_status default null, p_limit integer default 25, p_offset integer default 0
) returns table (
  cleaner_id uuid, display_name text, bio text, years_experience smallint, languages text[],
  status public.cleaner_status, is_listed boolean, background_check_status public.bg_check_status,
  rating_avg numeric, rating_count integer, review_note text,
  services jsonb, zips text[], submitted_at timestamptz, approved_at timestamptz, total_count bigint
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  perform private.assert_admin();
  return query
  select c.id, c.display_name, c.bio, c.years_experience, c.languages, c.status, c.is_listed,
         c.background_check_status, c.rating_avg, c.rating_count, n.note,
         coalesce((select jsonb_agg(jsonb_build_object('service_id', cs.service_id, 'home_size', cs.home_size,
                                                        'price_cents', cs.price_cents, 'is_active', cs.is_active)
                                   order by cs.service_id, cs.home_size)
                     from public.cleaner_services cs where cs.cleaner_id = c.id), '[]'::jsonb),
         coalesce((select array_agg(cz.zip order by cz.zip) from public.cleaner_zips cz where cz.cleaner_id = c.id), '{}'::text[]),
         c.submitted_at, c.approved_at, count(*) over ()
    from public.cleaner_profiles c
    left join public.cleaner_review_notes n on n.cleaner_id = c.id
   where p_status is null or c.status = p_status
   order by (c.status = 'pending_review') desc, c.submitted_at asc nulls last, c.created_at desc, c.id
   limit v_limit offset v_offset;
end $$;

-- ---------------------------------------------------------------------------------------------
-- p_from / p_to filter on service_date (inclusive).
create or replace function public.admin_list_bookings(
  p_status public.booking_status default null, p_from date default null, p_to date default null,
  p_limit integer default 25, p_offset integer default 0
) returns table (
  booking_id uuid, status public.booking_status, service_id text, home_size smallint, zip text,
  service_date date, time_window public.time_window, customer_name text, cleaner_name text,
  price_cents integer, booking_fee_cents integer, commission_cents integer, total_cents integer,
  cleaner_payout_cents integer, payment_status public.payment_status, created_at timestamptz, total_count bigint
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  perform private.assert_admin();
  return query
  select b.id, b.status, b.service_id, b.home_size, b.zip, b.service_date, b.time_window,
         cp.full_name, cl.display_name,
         b.price_cents, b.booking_fee_cents, b.commission_cents, b.total_cents, b.cleaner_payout_cents,
         b.payment_status, b.created_at, count(*) over ()
    from public.bookings b
    join public.profiles cp on cp.id = b.customer_id
    join public.cleaner_profiles cl on cl.id = b.cleaner_id
   where (p_status is null or b.status = p_status)
     and (p_from is null or b.service_date >= p_from)
     and (p_to is null or b.service_date <= p_to)
   order by b.created_at desc, b.id
   limit v_limit offset v_offset;
end $$;

-- ---------------------------------------------------------------------------------------------
-- admin_set_cleaner_status: the only admin write.
--   -> approved           from pending_review or suspended
--   -> changes_requested  from pending_review or approved   (note required)
--   -> suspended          from pending_review, approved or changes_requested   (note required)
-- Any other target: not_allowed. Any other edge: invalid_transition. The note is stored in
-- cleaner_review_notes (readable only by that cleaner) and in the audit row; approving clears it.
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_set_cleaner_status(
  p_cleaner_id uuid, p_status public.cleaner_status, p_note text default null
) returns public.cleaner_status
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid;
  v_note text := nullif(btrim(p_note), '');
  c public.cleaner_profiles%rowtype;
begin
  perform private.assert_admin();
  v_admin := auth.uid();

  if p_status is null or p_status not in ('approved', 'changes_requested', 'suspended') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_status in ('changes_requested', 'suspended') and v_note is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  select * into c from public.cleaner_profiles where id = p_cleaner_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not ((p_status = 'approved' and c.status in ('pending_review', 'suspended'))
       or (p_status = 'changes_requested' and c.status in ('pending_review', 'approved'))
       or (p_status = 'suspended' and c.status in ('pending_review', 'approved', 'changes_requested'))) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;

  update public.cleaner_profiles
     set status = p_status,
         approved_at = case when p_status = 'approved' then coalesce(approved_at, now()) else approved_at end
   where id = c.id;

  if p_status = 'approved' then
    delete from public.cleaner_review_notes where cleaner_id = c.id;
  else
    insert into public.cleaner_review_notes (cleaner_id, note) values (c.id, v_note)
    on conflict (cleaner_id) do update set note = excluded.note, updated_at = now();
  end if;

  insert into public.admin_audit (actor_id, action, target_type, target_id, details)
  values (v_admin, 'cleaner_status_changed', 'cleaner_profile', c.id,
          jsonb_build_object('from', c.status, 'to', p_status, 'note', v_note));
  return p_status;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants: authenticated only; the admin + aal2 check is the first statement of each function.
-- ---------------------------------------------------------------------------------------------
revoke all on function public.admin_overview() from public, anon, authenticated;
revoke all on function public.admin_list_users(text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_list_cleaners(public.cleaner_status, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_list_bookings(public.booking_status, date, date, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_set_cleaner_status(uuid, public.cleaner_status, text) from public, anon, authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_list_users(text, integer, integer) to authenticated;
grant execute on function public.admin_list_cleaners(public.cleaner_status, integer, integer) to authenticated;
grant execute on function public.admin_list_bookings(public.booking_status, date, date, integer, integer) to authenticated;
grant execute on function public.admin_set_cleaner_status(uuid, public.cleaner_status, text) to authenticated;
