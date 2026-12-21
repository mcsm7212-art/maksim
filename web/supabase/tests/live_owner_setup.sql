-- Rehearse a live release the way the live database runs it. Locally everything runs as a superuser, and the live
-- owner ("postgres" on Supabase) is not one: a statement only a superuser may run (for example a custom setting in a
-- function's own SET clause) passes here and is refused there. This file hands a copy's objects to an ordinary role
-- with BYPASSRLS, like the live owner, so the release file can be tried as that role first:
--   psql -d postgres -c 'create database nf_ns template <copy at the live version>'
--   psql -d nf_ns -f supabase/tests/live_owner_setup.sql            (as a superuser)
--   psql -d nf_ns -v ON_ERROR_STOP=1 -c 'set role nf_owner' -f <release file: begin; migrations; commit;>
-- (The Part 6 release, 0075-0080, was first refused on live this way; this rehearsal gives the same refusal.)

-- A small stand-in for Supabase storage, when the copy has none (the test copies skip 0002_storage.sql), so a release
-- that touches storage runs in the same step as on live.
create schema if not exists storage;
create table if not exists storage.buckets (id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now());
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets,
  name text, owner uuid, created_at timestamptz default now());
alter table storage.objects enable row level security;
do $$ begin
  if to_regprocedure('storage.foldername(text)') is null then
    create function storage.foldername(name text) returns text[] language sql immutable as $f$
      select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $f$;
  end if;
end $$;
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict do nothing;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'nf_owner') then
    create role nf_owner nosuperuser nologin bypassrls;
  end if;
end $$;
alter role nf_owner nosuperuser bypassrls;
grant authenticated, anon, service_role to nf_owner;
do $$ declare r record; begin
  for r in select c.oid::regclass::text as n, c.relkind from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'S', 'p', 'f')
              and not (c.relkind = 'S' and exists (select 1 from pg_depend d where d.objid = c.oid and d.classid = 'pg_class'::regclass
                                                       and d.refclassid = 'pg_class'::regclass and d.deptype in ('a', 'i'))) loop
    execute format('alter %s %s owner to nf_owner',
      case r.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' when 'f' then 'foreign table' else 'table' end, r.n);
  end loop;
  for r in select p.oid::regprocedure::text as n, p.prokind from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('alter %s %s owner to nf_owner', case r.prokind when 'p' then 'procedure' when 'a' then 'aggregate' else 'function' end, r.n);
  end loop;
  for r in select t.oid::regtype::text as n from pg_type t
            where t.typnamespace = 'public'::regnamespace and t.typtype in ('e', 'd', 'c')
              and not exists (select 1 from pg_class c where c.oid = t.typrelid and c.relkind <> 'c')
              and not exists (select 1 from pg_depend d where d.objid = t.oid and d.deptype = 'e') loop
    execute format('alter type %s owner to nf_owner', r.n);
  end loop;
end $$;
alter schema public owner to nf_owner;
grant usage on schema auth, storage to nf_owner;
grant select on auth.users to nf_owner;
grant select, insert, update on storage.buckets to nf_owner;
alter table storage.objects owner to nf_owner;
