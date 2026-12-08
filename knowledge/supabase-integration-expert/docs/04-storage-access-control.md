# Storage access control (before/after photos)

Source: https://supabase.com/docs/guides/storage/security/access-control (read 2026-12-08)

## Facts from the docs
- Storage uses Postgres RLS. **By default Storage allows no uploads** until you add policies on **`storage.objects`**.
- Policies on `storage.objects` control every file operation: upload, download, list, move, copy, update, delete, and creating signed URLs — in private and public buckets alike. No policy is needed on `storage.buckets`.
- **Upload** needs only an `INSERT` policy. **Upsert (overwrite)** also needs `SELECT` and `UPDATE`. Reading own files in a private bucket needs `SELECT`.
- Helper: `storage.foldername(name)` returns the path segments as an array; `(storage.foldername(name))[1]` is the first folder.
- The docs' per-user folder policy compares the first folder with the JWT subject:
```sql
create policy "Allow authenticated uploads"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'my_bucket_id' and
  (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
);
```
- Owner-based read: `using ( (select auth.jwt()->>'sub') = owner_id )`.

## CleanConnect pattern
Private bucket `job-photos`, path `<booking_id>/<before|after>/<file>.jpg`. Only the assigned cleaner uploads; the customer and the cleaner can read. See example 02, which runs against a local stub of `storage.objects`.
