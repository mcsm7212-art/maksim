-- Minimal stand-in for what Supabase provides, so the migration can be tested on plain Postgres.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', phone text, email_change text, phone_change text, banned_until timestamptz);
-- what the deletion of an account cleans on the sign-in side
create table auth.identities (user_id uuid); create table auth.one_time_tokens (user_id uuid); create table auth.refresh_tokens (user_id text); create table auth.sessions (user_id uuid);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
-- As on the live database: Supabase no longer gives new tables to the API roles (its default rights there are only
-- TRUNCATE, REFERENCES, TRIGGER and MAINTAIN), so a table has only what its migrations grant (0008 granted the tables
-- of its time, later migrations their own). A migration's revoke (0047, 0074, 0080) is then tested as it is there.
alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
