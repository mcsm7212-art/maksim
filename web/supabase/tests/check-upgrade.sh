#!/usr/bin/env bash
# Optional upgrade check, exclusively on the temporary PostgreSQL cluster created by the local test wrapper.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ${PGHOST:-} == 127.0.0.1 && ${PGPORT:-} =~ ^[0-9]+$ && ${TMPDIR:-} == /tmp/nf-test-* ]] || { echo 'Requires a disposable test cluster'; exit 1; }
P=(psql -X -q -v ON_ERROR_STOP=1)
[[ "$("${P[@]}" -d postgres -Atc 'show data_directory')" == "$TMPDIR/db" ]] || exit 1
"${P[@]}" -d postgres -c 'create database nf_visit_upgrade'
P+=(-d nf_visit_upgrade)
migrations=()
for f in migrations/0*.sql; do
  case "$f" in
    *0002_storage.sql|*0079_chat_storage.sql|*0096_closed_storage.sql|*0110_closed_list.sql) continue;;
    *0113_multiday_visits.sql) break;;
  esac
  migrations+=(-f "$f")
done
"${P[@]}" -f tests/00_supabase_stub.sql "${migrations[@]}" -f seed.sql -f tests/zz_grants_for_test.sql
[[ "$("${P[@]}" -Atc "select to_regprocedure('public.job_hours(public.bookings)') is null")" == t ]] || { echo 'Need the original pre-0113 migrations'; exit 1; }

# Reuse only the test helpers, setup and one genuine accepted quote with a short reservation.
awk '
  /^create or replace function pg_temp.act[(]uid text[)]/ {copy=1}
  /^-- signup trigger/ {copy=0}
  /^-- 0104: how long a visit takes:/ {copy=1}
  /^-- the numbers$/ {copy=0}
  /^-- Another visit stands in the way: the client/ {copy=1}
  /^-- Three days agreed, three hours free[.]/ {exit}
  copy {print}
' tests/01_rules_test.sql > "$TMPDIR/visit-fixtures.sql"
grep -q 'pg_temp.bE(2), hrs => 58' "$TMPDIR/visit-fixtures.sql"
"${P[@]}" -f "$TMPDIR/visit-fixtures.sql" -f - <<'SQL'
reset role;
select pg_temp.ok((select b.hours = 3 and b.last_day = pg_temp.slot(4, 8) and public.agreed_hours(b) = 58 from public.bookings b where b.id = pg_temp.bE(2)), '0113 before: short slot, three days agreed');
create temp table prior_rows as
 select 'bookings' as k, to_jsonb(b) as row from public.bookings b
 union all select 'quotes', to_jsonb(q) from public.quotes q
 union all select 'events', to_jsonb(e) from public.booking_events e
 union all select 'notifications', to_jsonb(n) from public.notifications n;
create temp view current_rows as
 select 'bookings' as k, to_jsonb(b) as row from public.bookings b
 union all select 'quotes', to_jsonb(q) from public.quotes q
 union all select 'events', to_jsonb(e) from public.booking_events e
 union all select 'notifications', to_jsonb(n) from public.notifications n;
\i migrations/0113_multiday_visits.sql
select pg_temp.ok(not exists((table prior_rows except all table current_rows) union all (table current_rows except all table prior_rows)), '0113 does not alter bookings, quotes, events or notifications');
select pg_temp.act(pg_temp.pE(1)::text);
select pg_temp.ok((select b.hours = 3 and b.last_day = pg_temp.slot(6, 8) and b.job_hours = 58 from public.bookings b where b.id = pg_temp.bE(2)), '0113 existing quote: client sees all three days');
select pg_temp.act(pg_temp.pE(2)::text);
select pg_temp.ok((select b.hours = 3 and b.last_day = pg_temp.slot(6, 8) and b.job_hours = 58 from public.bookings b where b.id = pg_temp.bE(2)), '0113 existing quote: technician sees all three days');
reset role;
select pg_temp.ok(not has_function_privilege('anon','public.job_hours(public.bookings)','execute') and not has_function_privilege('authenticated','public.agreed_hours(public.bookings)','execute') and has_function_privilege('authenticated','public.job_hours(public.bookings)','execute') and has_function_privilege('service_role','public.job_hours(public.bookings)','execute'), '0113 role grants on computed and internal fields');
\i migrations/0113_multiday_visits.sql
select pg_temp.ok(not exists((table prior_rows except all table current_rows) union all (table current_rows except all table prior_rows)), '0113 repeat leaves existing data unchanged');
SQL

# This unrelated definition must survive the attempted upgrade. In this disposable database only.
"${P[@]}" -c 'create or replace function public.own_license_visits(who uuid) returns setof public.bookings language sql stable security definer set search_path = public as $$ select b.* from public.bookings b where false $$'
if "${P[@]}" -f migrations/0113_multiday_visits.sql > "$TMPDIR/drift.log" 2>&1; then echo 'FAIL: accepted unknown definition'; exit 1; fi
grep -q '0113: unexpected definition of public.own_license_visits' "$TMPDIR/drift.log"
[[ "$("${P[@]}" -Atc "select prosrc like '%where false%' from pg_proc where oid='public.own_license_visits(uuid)'::regprocedure")" == t ]]
echo 'ok  0113 refuses to overwrite unknown function body'
echo ALL UPGRADE CHECKS PASSED
