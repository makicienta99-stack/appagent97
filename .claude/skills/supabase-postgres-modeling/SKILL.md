---
name: supabase-postgres-modeling
description: "Design CleanConnect's Supabase Postgres schema and migrations: tables, enums, keys, indexes, server-side price computation. Use when adding or changing tables or columns."
---

# Supabase Postgres modeling

- Migrations live in `supabase/migrations/<timestamp>_<name>.sql`. Never edit an applied migration; add a new one.
- Core tables (`docs/03-architecture.md` §5): `profiles`, `cleaner_profiles`, `properties`, `services`, `bookings`, `reviews`. Enums: `user_role`, `booking_status`.
- Use `uuid` primary keys (`gen_random_uuid()`), `timestamptz` timestamps and money in integer **cents**.
- Index every foreign key and every column RLS policies filter by (`customer_id`, `cleaner_id`, `owner_id`).
- **Never trust the client with money:** compute `price_cents`, `fee_cents` and `commission_cents` in a trigger or RPC from `services` + property size (15% commission, 5% fee).
- Status changes go through an RPC function that checks allowed transitions (requested → accepted → in_progress → completed / cancelled / disputed).
- Every `create table` is followed by `enable row level security` and its policies **in the same migration**.
- Free plan: 500 MB database. Store photos in Storage, not in table rows.
