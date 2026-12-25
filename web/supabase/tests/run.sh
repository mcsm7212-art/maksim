#!/usr/bin/env bash
# Runs the database rule tests on a local Postgres (port 5499, socket in /tmp; PGHOST, PGPORT and PGUSER change it). Usage: bash supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
P="psql -h ${PGHOST:-/tmp} -p ${PGPORT:-5499} -U ${PGUSER:-postgres} -v ON_ERROR_STOP=1 -q"
$P -d postgres -c 'drop database if exists nf_test' -c 'create database nf_test'
# Every migration in order, except 0002, 0079, 0096 and 0110 (photo storage needs the real Supabase).
M=""; for f in migrations/0*.sql; do case "$f" in *0002_storage.sql|*0079_chat_storage.sql|*0096_closed_storage.sql|*0110_closed_list.sql) ;; *) M="$M -f $f" ;; esac; done
$P -d nf_test -f tests/00_supabase_stub.sql $M -f seed.sql -f tests/zz_grants_for_test.sql
# The cities neighbors may name are those of the site (lib/areas.ts), one list in two places.
[ "$($P -d nf_test -At -c "select array_to_string(public.site_cities(), '|')")" = "$(grep -o "{ name: '[^']*'" ../lib/areas.ts | cut -d"'" -f2 | paste -sd'|')" ] || { echo "FAIL: site_cities() and lib/areas.ts name different cities"; exit 1; }
$P -d nf_test -f tests/01_rules_test.sql 2>&1 | grep -E 'ok  |FAIL|ERROR|passed'
bash tests/02_races.sh "$P -d nf_test"
echo ALL RULE TESTS PASSED
