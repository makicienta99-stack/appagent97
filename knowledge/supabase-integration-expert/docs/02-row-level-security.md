# Row Level Security (RLS)

Sources:
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/api/api-keys
- https://supabase.com/docs/guides/database/postgres/row-level-security#rls-performance-recommendations

## Facts from the docs
- RLS must be enabled on every table in an exposed schema (`public`). Tables created in the dashboard's Table Editor get it by default; tables created with SQL do **not** — run `alter table … enable row level security`.
- With RLS on and no policy, the Data API returns **no rows** for the `anon` and `authenticated` roles.
- **Publishable key** (`sb_publishable_…`) is safe in the browser *because* RLS protects the data. **Secret key** (`sb_secret_…`) uses the `service_role`, which **bypasses RLS** — server-only (Netlify Functions env vars).
- `auth.uid()` returns the user id from the request JWT; `auth.jwt()` returns the whole claims object.
- Policies: `using (…)` filters existing rows (select, update, delete); `with check (…)` validates new/changed rows (insert, update).

## Performance recommendations (from the docs)
1. **Add indexes** on columns used in policies (e.g. `customer_id`).
2. **Wrap functions in a select:** `(select auth.uid()) = customer_id` lets Postgres cache the value per statement instead of calling it per row.
3. **Name the role** with `to authenticated` so the policy is skipped for `anon`.
4. **Add explicit filters** in queries too (`.eq('customer_id', userId)`), don't rely on the policy alone for the planner.
5. Prefer `security definer` helper functions for joins, placed in a **non-exposed schema** with `set search_path = ''`.

## CleanConnect pattern
```sql
alter table public.bookings enable row level security;
create index on public.bookings (customer_id);
create index on public.bookings (cleaner_id);

create policy "customers read own bookings" on public.bookings
  for select to authenticated using ((select auth.uid()) = customer_id);
create policy "assigned cleaner reads booking" on public.bookings
  for select to authenticated using ((select auth.uid()) = cleaner_id);
create policy "customers create own bookings" on public.bookings
  for insert to authenticated with check ((select auth.uid()) = customer_id);
```
Column-level protection (customers must not set `price_cents`) uses grants, not policies — see example 01.
