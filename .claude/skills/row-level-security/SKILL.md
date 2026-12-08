---
name: row-level-security
description: "Write and review Supabase Row Level Security policies for CleanConnect so the publishable key is safe in the browser. Use for any table, column grant, storage bucket or security-definer function."
---

# Row Level Security

- **Every table:** `alter table <t> enable row level security;`. No exceptions; a table without RLS is a blocker.
- Policy pattern:
  - always name the role: `to authenticated` (or `anon` only for public data)
  - wrap the user id: `(select auth.uid())`
  - give `update` policies both `using` and `with check`
- Index the columns policies filter by.
- Don't sub-select the same table inside its own policy (infinite recursion). For sensitive columns use column grants (e.g. `revoke update on profiles from authenticated; grant update (full_name, phone, preferred_language) …`).
- `security definer` functions go in a **non-exposed** schema, always with `set search_path = ''` and schema-qualified names.
- Storage buckets: add policies that restrict object paths to `auth.uid()` folders; booking photos are visible to the booking's participants only.
- The secret key (`sb_secret_…`) bypasses RLS: never in the browser, and avoided in Functions unless essential.
- Prove each policy with a pgTAP test (see `pgtap-database-tests`), and run the Supabase security advisor.
