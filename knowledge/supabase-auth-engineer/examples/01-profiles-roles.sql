-- Example 01: profiles linked to auth.users, role column the user can never change.
-- Migration shape for supabase/migrations/ (the leader applies it by hand, D-013).
create schema if not exists private;  -- not exposed through the Data API

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text check (char_length(full_name) <= 100),
  role       text not null default 'customer' check (role in ('customer', 'cleaner', 'admin', 'super_admin')),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- Start from nothing, then grant exactly what the browser needs.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;   -- NOT role, NOT id
-- no insert / delete grant: the trigger creates the row, cascade deletes it.

create policy "read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "update own profile" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Trigger function: security definer + empty search_path + qualified names.
-- It ignores raw_user_meta_data for role, so signing up with {"role":"super_admin"} gains nothing.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(new.raw_user_meta_data ->> 'full_name', 100));
  return new;
end $$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();
