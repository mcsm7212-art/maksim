#!/usr/bin/env bash
# Run by run.sh after 01_rules_test.sql, on the database it leaves: two sessions at the same moment (Codex review 16).
# 1) A pro changes the short address and has not finished yet; a new profile asks for the address being left. It waits
#    and is refused: the old address stays with the pro (it is printed on cards and QR codes).
# 2) A pro changes the address in two tabs at once: both addresses the pro left keep working.
# Usage: bash tests/02_races.sh "<psql command for the test database>"
set -euo pipefail
P="$1 -tA"
U1=00000000-0000-0000-0000-0000000002b1; U2=00000000-0000-0000-0000-0000000002b2; U5=00000000-0000-0000-0000-0000000002b5
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
as() { echo "select set_config('role', 'authenticated', false); select set_config('request.jwt.claim.sub', '$1', false);"; }
q() { $P -c "$1"; }
fail() { echo "FAIL: $1"; exit 1; }
# waits until the first session holds its change open (it is in pg_sleep), so the second one really comes in the middle
held() {
  for _ in $(seq 1 100); do
    [ "$(q "select count(*) from pg_stat_activity where datname = current_database() and state = 'active' and query like 'select pg_sleep(3)%'")" = 1 ] && return 0
    sleep 0.1
  done
  fail "the first session did not start"
}

{ as $U1; echo "begin; select public.set_handle('sam-race'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/a" &
held
{ as $U5; echo "insert into public.pros (id, slug, display_name, trade) values ('$U5', 'sam-fixes', 'Pat Five', 'handyman');"; } | $P >/dev/null 2>"$T/b" || true
wait || true
[ "$(q "select slug from public.pros where id = '$U1'")" = sam-race ] || fail "the address change did not go through: $(cat "$T/a")"
grep -q 'an old short address of another pro' "$T/b" || fail "a new profile took an address another pro was just leaving: $(cat "$T/b")"
[ "$(q "select count(*) from public.pros where slug = 'sam-fixes'")" = 0 ] && [ "$(q "select pro_id from public.pro_handles where handle = 'sam-fixes'")" = $U1 ] \
  || fail "the address left by a pro went to someone else"
echo "ok  a new profile made while a pro is leaving an address waits and is refused: the old address stays with the pro (0071)"

{ as $U2; echo "begin; select public.set_handle('lee-one'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/c" &
held
{ as $U2; echo "select public.set_handle('lee-two');"; } | $P >/dev/null 2>"$T/d" || fail "the second change failed: $(cat "$T/d")"
wait || true
[ "$(q "select slug from public.pros where id = '$U2'")" = lee-two ] || fail "the second change did not win: $(cat "$T/c")"
[ "$(q "select string_agg(handle, ',' order by handle) from public.pro_handles where pro_id = '$U2' and handle in ('lee-fixes-b2', 'lee-one')")" = lee-fixes-b2,lee-one ] \
  || fail "an address changed in two tabs at once lost an old address: $(q "select string_agg(handle, ',' order by handle) from public.pro_handles where pro_id = '$U2'")"
echo "ok  two address changes at once (two tabs): the second waits for the first, and both old addresses keep working (0071)"
