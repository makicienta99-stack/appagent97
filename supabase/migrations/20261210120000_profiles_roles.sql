-- 20261210120000_profiles_roles.sql
-- Owner: supabase-auth-engineer. Applied to a hosted project ONLY by the leader, by hand (D-013).
-- Decisions: D-016 (profiles, trigger, column grants), D-018 (role security is test-protected),
--            D-019 (role enum customer/cleaner/admin/super_admin, choose_account_type, private helpers).
--
-- What this migration does NOT do, on purpose:
--   * It never sets `admin` or `super_admin` for anyone. The leader does that by hand in the SQL editor:
--       update public.profiles set role = 'admin'       where id = (select id from auth.users where email = '<email>');
--       update public.profiles set role = 'super_admin' where id = (select id from auth.users where email = '<email>');
--   * It never reads raw_user_meta_data (users control it through signUp).
--   * It grants no client any way to change `role`, except the one-time choose_account_type() below.

-- ---------------------------------------------------------------------------------------------
-- 0. Private schema: not exposed through the Data API (keep it out of [api].schemas / "Exposed schemas").
-- ---------------------------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 1. Role enum and the profiles table
-- ---------------------------------------------------------------------------------------------
create type public.user_role as enum ('customer', 'cleaner', 'admin', 'super_admin');

create table public.profiles (
  id                     uuid primary key references auth.users (id) on delete cascade,
  role                   public.user_role not null default 'customer',
  full_name              text check (char_length(full_name) <= 120),
  phone                  text check (char_length(phone) <= 32),
  preferred_language     text check (preferred_language in ('en', 'es')),
  account_type_chosen_at timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
comment on table public.profiles is
  'One row per auth user. role is never writable by a client; customer/cleaner is chosen once via choose_account_type(); admin and super_admin are set by the leader by hand (D-013, D-016, D-019).';

alter table public.profiles enable row level security;

-- Start from nothing, then grant exactly what the browser needs.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone, preferred_language) on public.profiles to authenticated;  -- NOT role, id or account_type_chosen_at
-- No insert grant (the trigger creates the row) and no delete grant (the cascade removes it).

-- A user reads and updates only their own row. No policy reads `role` (RLS elsewhere uses private.app_role()).
create policy "profiles: read own row" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

create policy "profiles: update own row" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- ---------------------------------------------------------------------------------------------
-- 2. Trigger functions (private schema; execute revoked from everyone but the owner)
-- ---------------------------------------------------------------------------------------------

-- 2a. New auth user -> profile row. Inserts the id ONLY, so role is always the column default.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Users that already exist (for example the leader's account) get a default row too.
insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;

-- 2b. Defense in depth: even if a careless future migration grants UPDATE on profiles to a client role,
-- a client (anon / authenticated) still cannot change these columns. choose_account_type() runs as the
-- function owner, and the leader's SQL editor runs as postgres, so both are unaffected.
create function private.guard_profile_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') and (
       new.id is distinct from old.id
    or new.role is distinct from old.role
    or new.account_type_chosen_at is distinct from old.account_type_chosen_at
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function private.guard_profile_columns() from public, anon, authenticated;

create trigger profiles_guard_columns
  before update on public.profiles
  for each row execute function private.guard_profile_columns();

-- ---------------------------------------------------------------------------------------------
-- 3. Role helpers (D-019). security definer so they can read profiles without RLS recursion.
--    Every caller policy or RPC uses them as (select private.app_role()).
-- ---------------------------------------------------------------------------------------------

-- Role of the caller; null when there is no profile (or no caller).
create function private.app_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = (select auth.uid())
$$;

-- True only for role 'admin' with an aal2 token. super_admin is NOT an admin here (D-019 item 6):
-- it has no database privileges and is accepted only by the Agent Console.
create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.app_role() = 'admin', false)
     and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
$$;

-- First statement of every admin_* RPC. Role is checked before aal so a non-admin never learns about MFA.
create function private.assert_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.app_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then
    raise exception 'mfa_required' using errcode = 'P0001';
  end if;
end
$$;

revoke all on function private.app_role()     from public, anon, authenticated;
revoke all on function private.is_admin()     from public, anon, authenticated;
revoke all on function private.assert_admin() from public, anon, authenticated;
grant execute on function private.app_role()     to authenticated;
grant execute on function private.is_admin()     to authenticated;
grant execute on function private.assert_admin() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. choose_account_type: the ONLY client path that changes profiles.role (D-019 item 5)
--    customer or cleaner, once, while role = 'customer' and account_type_chosen_at is null.
-- ---------------------------------------------------------------------------------------------
create function public.choose_account_type(p_type public.user_role) returns public.user_role
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := (select auth.uid());
  v_role public.user_role;
begin
  if v_uid is null then
    raise exception 'sign_in_required' using errcode = 'P0001';
  end if;
  if p_type is null or p_type not in ('customer', 'cleaner') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  -- One atomic statement: two concurrent calls cannot both win.
  update public.profiles
     set role = p_type, account_type_chosen_at = now()
   where id = v_uid
     and account_type_chosen_at is null
     and role = 'customer'
  returning role into v_role;

  if not found then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  return v_role;
end
$$;
revoke all on function public.choose_account_type(public.user_role) from public, anon, authenticated;
grant execute on function public.choose_account_type(public.user_role) to authenticated;
