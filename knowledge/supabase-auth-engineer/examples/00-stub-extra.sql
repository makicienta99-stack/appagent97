-- Extra stand-ins on top of ../../supabase-integration-expert/examples/00-local-supabase-stub.sql (plain Postgres 16 only; NOT for production).
alter table auth.users add column raw_user_meta_data jsonb not null default '{}';
-- Supabase grants broad default privileges on public tables to anon/authenticated; reproduce that so the test proves our revoke is needed.
alter default privileges in schema public grant all on tables to anon, authenticated;
