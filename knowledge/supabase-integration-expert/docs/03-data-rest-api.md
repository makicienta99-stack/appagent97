# Data REST API (PostgREST) and supabase-js queries

Sources:
- https://supabase.com/docs/guides/api
- https://supabase.com/docs/reference/javascript/select

## Facts from the docs
- Supabase exposes a REST API built with **PostgREST** at `https://<project_ref>.supabase.co/rest/v1/`. It is **generated from the schema**: new tables and columns are available immediately.
- It sits behind an API gateway with **key auth**, and works with Postgres **RLS**. Send the key in the `apikey` header; a signed-in user's JWT goes in `Authorization: Bearer <jwt>` and is what `auth.uid()` reads.
- `select(columns?, options?)` — columns are comma separated, can be renamed with `customName:columnName`, and can include related tables, e.g. `select('id, status, services(name)')`.
- **Default maximum of 1,000 rows** per request (project API settings). Keep it low; paginate with `.range(from, to)`.
- `select()` combines with **filters** (`.eq`, `.in`, `.gte`, …) and **modifiers** (`.order`, `.limit`, `.range`, `.single`).
- Avoid a column named `apikey` (reserved on the platform).
- Every call returns `{ data, error }` — it does not throw. Always check `error`.

## Raw HTTP shape (what supabase-js sends)
```bash
curl 'https://<ref>.supabase.co/rest/v1/bookings?select=id,status&status=eq.requested&order=scheduled_at.asc' \
  -H "apikey: $SUPABASE_PUBLISHABLE_KEY" \
  -H "Authorization: Bearer $USER_ACCESS_TOKEN"
```

## supabase-js in the PWA
```js
const { data, error } = await supabase
  .from('bookings')
  .select('id, status, scheduled_at, services(name)')
  .eq('customer_id', user.id)          // explicit filter helps the planner (RLS still enforces it)
  .order('scheduled_at', { ascending: true })
  .range(0, 19)
if (error) throw error
```
