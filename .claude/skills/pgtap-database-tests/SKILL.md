---
name: pgtap-database-tests
description: "Prove CleanConnect's RLS policies and database rules with pgTAP tests run by the Supabase CLI. Use whenever a migration adds or changes tables, policies, grants or functions."
---

# pgTAP database tests

- Tests live in `supabase/tests/*.sql`. Run them with `supabase start` then `supabase test db`.
- For every table, test each role: `anon`, customer A, customer B, pro, and admin when it exists.
- Impersonate a user:
  ```sql
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"<uuid>"}';
  ```
- Must-have cases:
  - B can't read A's bookings or properties
  - a user can't change their own `role` (expect `42501`)
  - only verified, active pros appear publicly
  - reviews only for the author's completed bookings
  - clients can't set prices
- Wrap each file in `begin; select plan(n); … select * from finish(); rollback;`.
- Run the Supabase security advisor as well; a table without RLS fails review.
