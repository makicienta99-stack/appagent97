# Realtime: live booking status

Source: https://supabase.com/docs/guides/realtime/postgres-changes

## Facts from the docs
- Postgres Changes streams inserts/updates/deletes. Add the table to the `supabase_realtime` publication: `alter publication supabase_realtime add table public.bookings;`.
- **RLS applies**: subscribers only receive rows their policies allow.
- Subscribe with a channel and a filter:
```js
const channel = supabase.channel('booking-' + id)
  .on('postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'bookings', filter: `id=eq.${id}` },
      (payload) => render(payload.new))
  .subscribe()
// later: supabase.removeChannel(channel)
```
- The docs note Postgres Changes is simpler but scales less well than Broadcast; for many clients per row, prefer Broadcast from the database.

## CleanConnect use
Customer's booking screen shows `requested → accepted → en_route → in_progress → done` live. Unsubscribe when the screen closes to save Free-plan connections (200 concurrent on Free).
