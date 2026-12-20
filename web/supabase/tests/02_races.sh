#!/usr/bin/env bash
# Run by run.sh after 01_rules_test.sql, on the database it leaves: two sessions at the same moment (Codex reviews 16, 17).
# 1) A pro changes the short address and has not finished yet; a new profile asks for the address being left. It waits
#    and is refused: the old address stays with the pro (it is printed on cards and QR codes).
# 2) A pro changes the address in two tabs at once: both addresses the pro left keep working.
# 3) A pro's profile is written again through the API (an upsert) while the pro changes the address: one waits for the
#    other, neither is stopped as a deadlock.
# 4) The admin changes a pro's address directly and has not finished yet; a new profile asks for the address being left:
#    it waits and is refused, like in case 1.
# 5) The admin deletes a profile and has not finished yet; the same person writes the profile again through the API
#    with another pro's old address: it waits, and once the row is gone it is checked as a new profile (refused).
# 6) The admin deletes a profile and has not finished yet; another person's new profile asks for its address: it waits
#    and is refused (the deleted profile's address stays retired, so its printed cards never lead to someone else).
# 7) A pro saves the own services in two tabs at the same moment: the second save waits for the first, and the list is
#    the second one, never both lists mixed (Codex review 20).
# 8) The admin deletes two profiles in one step while the second pro changes to the first one's address (Codex review 21):
#    the two wait for each other, the database stops one of them (a deadlock), nothing is half done and nobody gets the
#    address.
# 9) Two clients ask for the same pro at the same time at the same moment: the second waits for the first and is
#    refused, so the pro has one visit then (0074); and a client's request for a time an office is just giving the same
#    pro (an hour into it) waits too and is refused: two-hour visits never overlap.
# 10) The same request sent twice at the same moment (a second tap, a retry after a lost answer) makes one booking: the
#    second waits for the first and is refused by the form's key (0074).
# 11) The pro confirms the visit at the moment the client moves it: the confirm waits for the move and is refused (the
#    time changed), so the pro never confirms a time they did not see (0074).
# 12) The office takes a technician off the team at the moment another office user gives them a visit (Codex booking
#    review 9): the job waits for the removal and is refused; the other way round, the removal waits for the job and
#    gives it back to the office. A technician who left never keeps a company visit (0074).
# 13) A technician leaves the team at the moment the client says yes to them, or the office sets them a new arrival time
#    (Codex booking review 10). A third session holds the technician's row a moment, so the removal starts first and the
#    other one waits behind it: the yes hears that the proposal ended, the new time hears that the visit changed, and
#    neither is cancelled as a deadlock (the two used to take the visit and the technician in opposite orders) (0074).
# 14) Two technicians leave at the same moment, each with a visit that proposes the other one (Codex booking review 11):
#    a third session holds both visits a moment, so both removals wait for it at once; then one waits for the other,
#    both finish, and both visits go back to the office. Each removal locks its visits in one fixed order, so neither
#    holds a visit the other one needs (0074).
# Each case proves that the two really overlapped: the second session checks, right before its own statement, that the
# first one still holds its change open, and a third session sees the second one wait for the first one (the first one
# is among the sessions that block it, pg_blocking_pids). Without that, on a
# slow machine the second one could start after the first had finished, and the case would pass without testing anything.
# Usage: bash tests/02_races.sh "<psql command for the test database>"
set -euo pipefail
P="$1 -tA"
U1=00000000-0000-0000-0000-0000000002b1; U2=00000000-0000-0000-0000-0000000002b2; U5=00000000-0000-0000-0000-0000000002b5
U6=00000000-0000-0000-0000-0000000002b6; U7=00000000-0000-0000-0000-0000000002b7; U8=00000000-0000-0000-0000-0000000002b8
U9=00000000-0000-0000-0000-0000000002b9; UA=00000000-0000-0000-0000-0000000002ba
# booking cases: two new clients, and Mike from the rules test (he works every day 8 AM to 8 PM; Tom is a demo profile
# by then, and a demo profile cannot be booked)
UC=00000000-0000-0000-0000-0000000003c1; UD=00000000-0000-0000-0000-0000000003c2
MIKE=00000000-0000-0000-0000-0000000000a1
# a Pacific day d days ahead at hh:00 (a time the calendar offers them)
at() { echo "((((now() at time zone 'America/Los_Angeles')::date + $1) + time '$2:00') at time zone 'America/Los_Angeles')"; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
as() { echo "select set_config('role', 'authenticated', false); select set_config('request.jwt.claim.sub', '$1', false);"; }
q() { $P -c "$1"; }
fail() { echo "FAIL: $1"; exit 1; }
# A session writes its own process number to a file first (to know exactly which session to watch).
me() { echo "select pg_backend_pid() \\g $T/$1.pid"; }
pid() { for _ in $(seq 1 100); do [ -s "$T/$1.pid" ] && { cat "$T/$1.pid"; return 0; }; sleep 0.05; done; fail "session $1 did not start"; }
# waits until session $1 holds its change open (that very session is in pg_sleep)
held() {
  local p; p=$(pid "$1")
  for _ in $(seq 1 100); do
    [ "$(q "select count(*) from pg_stat_activity where pid = $p and state = 'active' and query like 'select pg_sleep(%'")" = 1 ] && return 0
    sleep 0.05
  done
  fail "session $1 did not hold its change open"
}
# run in the second session right before its statement (still as the test's own user: a signed-in user does not see
# other sessions in pg_stat_activity): the first session ($1) must still hold its change open
mid() { echo "do \$\$ begin if not exists (select 1 from pg_stat_activity where pid = $(pid "$1") and state = 'active' and query like 'select pg_sleep(%') then raise exception 'NO OVERLAP: the first session had already finished'; end if; end \$\$;"; }
# a third session sees session $2 wait for session $1 ($4: the second session's error output); a failed check (an empty
# answer) never counts as waiting
waited() {
  local a b; a=$(pid "$1"); b=$(pid "$2")
  for _ in $(seq 1 80); do
    [ "$(q "select ($a = any (pg_blocking_pids($b)))::int" 2>/dev/null || true)" = 1 ] && return 0
    grep -q 'NO OVERLAP' "$4" 2>/dev/null && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
    sleep 0.05
  done
  fail "session $2 never waited for session $1: $3 $(cat "$4")"
}

# 1) a new profile asks for the address a pro is just leaving
{ me a; as $U1; echo "begin; select public.set_handle('sam-race'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/a" &
held a
{ me b; mid a; as $U5; echo "insert into public.pros (id, slug, display_name, trade) values ('$U5', 'sam-fixes', 'Pat Five', 'handyman');"; } | $P >/dev/null 2>"$T/b" &
waited a b "a new profile took an address without waiting for the pro who was leaving it" "$T/b"
wait || true
grep -q 'NO OVERLAP' "$T/b" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
[ "$(q "select slug from public.pros where id = '$U1'")" = sam-race ] || fail "the address change did not go through: $(cat "$T/a")"
grep -q 'an old short address of another pro' "$T/b" || fail "a new profile took an address another pro was just leaving: $(cat "$T/b")"
[ "$(q "select count(*) from public.pros where slug = 'sam-fixes'")" = 0 ] && [ "$(q "select pro_id from public.pro_handles where handle = 'sam-fixes'")" = $U1 ] \
  || fail "the address left by a pro went to someone else"
echo "ok  a new profile made while a pro is leaving an address waits and is refused: the old address stays with the pro (0071)"

# 2) the same pro changes the address in two tabs at once
rm -f "$T"/*.pid
{ me a; as $U2; echo "begin; select public.set_handle('lee-one'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/c" &
held a
{ me b; mid a; as $U2; echo "select public.set_handle('lee-two');"; } | $P >/dev/null 2>"$T/d" &
waited a b "the second address change did not wait for the first one" "$T/d"
wait || true
grep -q 'NO OVERLAP' "$T/d" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/d" && fail "the second change failed: $(cat "$T/d")"
[ "$(q "select slug from public.pros where id = '$U2'")" = lee-two ] || fail "the second change did not win: $(cat "$T/c")"
[ "$(q "select string_agg(handle, ',' order by handle) from public.pro_handles where pro_id = '$U2' and handle in ('lee-fixes-b2', 'lee-one')")" = lee-fixes-b2,lee-one ] \
  || fail "an address changed in two tabs at once lost an old address: $(q "select string_agg(handle, ',' order by handle) from public.pro_handles where pro_id = '$U2'")"
echo "ok  two address changes at once (two tabs): the second waits for the first, and both old addresses keep working (0071)"

# 3) a profile written again through the API (insert ... on conflict do update) while the address changes: the first
#    session holds the pro's row and then changes the address; the upsert waits for the row and must not hold the
#    address lock meanwhile (the two would wait for each other and one would be stopped as a deadlock)
rm -f "$T"/*.pid
{ me a; as $U1; echo "begin; select 1 from public.pros where id = '$U1' for update; select pg_sleep(3); select public.set_handle('sam-dead'); commit;"; } | $P >/dev/null 2>"$T/e" &
held a
{ me b; mid a; as $U1; echo "insert into public.pros (id, slug, display_name, trade) values ('$U1', 'sam-race', 'Sam Solo', 'handyman') on conflict (id) do update set bio = 'Written again through the API.';"; } | $P >/dev/null 2>"$T/f" &
waited a b "the upsert did not wait for the pro's row" "$T/f"
wait || true
grep -q 'NO OVERLAP' "$T/f" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/e" "$T/f" && fail "an upsert and an address change waited for each other (deadlock): $(cat "$T/e" "$T/f")"
grep -q 'ERROR' "$T/e" "$T/f" && fail "an upsert or an address change failed: $(cat "$T/e" "$T/f")"
[ "$(q "select slug || '|' || bio from public.pros where id = '$U1'")" = 'sam-dead|Written again through the API.' ] \
  || fail "the address change or the upsert was lost: $(q "select slug || '|' || coalesce(bio, '') from public.pros where id = '$U1'")"
echo "ok  an upsert of a profile while its address changes: one waits for the other, no deadlock (0071)"

# 4) the admin changes a pro's address directly (not with set_handle); a new profile asks for the address being left
rm -f "$T"/*.pid
{ me a; echo "begin; update public.pros set slug = 'sam-admin' where id = '$U1'; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/g" &
held a
{ me b; mid a; as $U5; echo "insert into public.pros (id, slug, display_name, trade) values ('$U5', 'sam-dead', 'Pat Five', 'handyman');"; } | $P >/dev/null 2>"$T/h" &
waited a b "a new profile took an address without waiting for the admin's change" "$T/h"
wait || true
grep -q 'NO OVERLAP' "$T/h" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
[ "$(q "select slug from public.pros where id = '$U1'")" = sam-admin ] || fail "the admin's change did not go through: $(cat "$T/g")"
grep -q 'an old short address of another pro' "$T/h" || fail "a new profile took the address the admin was moving a pro away from: $(cat "$T/h")"
[ "$(q "select count(*) from public.pros where slug = 'sam-dead'")" = 0 ] && [ "$(q "select pro_id from public.pro_handles where handle = 'sam-dead'")" = $U1 ] \
  || fail "the address the admin moved a pro away from went to someone else"
echo "ok  the admin changes an address while a new profile asks for the old one: it waits and is refused (0071)"

# 5) the admin deletes a profile; the same person writes it again through the API with another pro's old address
rm -f "$T"/*.pid
q "insert into auth.users (id, email, raw_user_meta_data) values ('$U6', 'b6n@x', '{}'); update public.profiles set role = 'pro' where id = '$U6';" >/dev/null
{ as $U6; echo "insert into public.pros (id, slug, display_name, trade) values ('$U6', 'kim-six', 'Kim Six', 'handyman');"; } | $P >/dev/null
[ "$(q "select slug from public.pros where id = '$U6'")" = kim-six ] || fail "could not make the profile for case 5"
{ me a; echo "begin; delete from public.pros where id = '$U6'; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/i" &
held a
{ me b; mid a; as $U6; echo "insert into public.pros (id, slug, display_name, trade) values ('$U6', 'lee-one', 'Kim Six', 'handyman') on conflict (id) do update set bio = 'Back again.';"; } | $P >/dev/null 2>"$T/j" &
waited a b "the profile written again did not wait for the deletion" "$T/j"
wait || true
grep -q 'NO OVERLAP' "$T/j" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/i" && fail "the deletion failed: $(cat "$T/i")"
grep -q 'an old short address of another pro' "$T/j" || fail "a profile written again while it was deleted took another pro's old address: $(cat "$T/j")"
[ "$(q "select count(*) from public.pros where id = '$U6' or slug = 'lee-one'")" = 0 ] && [ "$(q "select pro_id from public.pro_handles where handle = 'lee-one'")" = $U2 ] \
  || fail "another pro's old address went to a profile written again during its deletion"
echo "ok  a profile written again while the admin deletes it waits, then is checked as a new profile: another pro's old address is refused (0071)"

# 6) the admin deletes a profile; at the same moment another person's new profile asks for the same address
rm -f "$T"/*.pid
q "insert into auth.users (id, email, raw_user_meta_data) values ('$U7', 'b7n@x', '{}'), ('$U8', 'b8n@x', '{}'); update public.profiles set role = 'pro' where id in ('$U7', '$U8');" >/dev/null
{ as $U7; echo "insert into public.pros (id, slug, display_name, trade) values ('$U7', 'max-seven', 'Max Seven', 'handyman');"; } | $P >/dev/null
[ "$(q "select slug from public.pros where id = '$U7'")" = max-seven ] || fail "could not make the profile for case 6"
{ me a; echo "begin; delete from public.pros where id = '$U7'; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/k" &
held a
{ me b; mid a; as $U8; echo "insert into public.pros (id, slug, display_name, trade) values ('$U8', 'max-seven', 'Max Eight', 'handyman');"; } | $P >/dev/null 2>"$T/l" &
waited a b "the new profile did not wait for the deletion" "$T/l"
wait || true
grep -q 'NO OVERLAP' "$T/l" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/k" && fail "the deletion failed: $(cat "$T/k")"
grep -q 'an old short address of another pro' "$T/l" || fail "a new profile took the address of a profile deleted at the same moment: $(cat "$T/l")"
[ "$(q "select count(*) from public.pros where slug = 'max-seven' or id in ('$U7', '$U8')")" = 0 ] \
  && [ "$(q "select count(*) from public.pro_handles where handle = 'max-seven' and pro_id is null")" = 1 ] \
  || fail "the address of a profile deleted at the same moment went to someone else"
echo "ok  a new profile asking for the address of a profile being deleted waits and is refused: the address stays retired (0071)"

# 7) a pro saves the own services in two tabs at the same moment (a saved job first, so the list really changes)
rm -f "$T"/*.pid
{ as $U2; echo "select public.replace_custom_services('[{\"name\":\"Old saved job\",\"price\":80}]');"; } | $P >/dev/null
[ "$(q "select string_agg(name, ',') from public.pro_custom_services where pro_id = '$U2'")" = 'Old saved job' ] || fail "could not save the job for case 7"
{ me a; as $U2; echo "begin; select public.replace_custom_services('[{\"name\":\"First tab job one\",\"price\":100},{\"name\":\"First tab job two\",\"price\":120}]'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/m" &
held a
{ me b; mid a; as $U2; echo "select public.replace_custom_services('[{\"name\":\"Second tab job\",\"price\":90}]');"; } | $P >/dev/null 2>"$T/n" &
waited a b "the second save did not wait for the first one" "$T/n"
wait || true
grep -q 'NO OVERLAP' "$T/n" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/m" "$T/n" && fail "a save failed: $(cat "$T/m" "$T/n")"
[ "$(q "select string_agg(name, ',' order by name) from public.pro_custom_services where pro_id = '$U2'")" = 'Second tab job' ] \
  || fail "two saves at once mixed both lists: $(q "select string_agg(name, ',' order by name) from public.pro_custom_services where pro_id = '$U2'")"
echo "ok  own services saved in two tabs at once: the second save waits, and the list is the second one, not both mixed (0071)"

# 8) the admin deletes two profiles in one step; meanwhile the second pro changes to the first one's address
rm -f "$T"/*.pid
q "insert into auth.users (id, email, raw_user_meta_data) values ('$U9', 'b9n@x', '{}'), ('$UA', 'ban@x', '{}'); update public.profiles set role = 'pro' where id in ('$U9', '$UA');" >/dev/null
{ as $U9; echo "insert into public.pros (id, slug, display_name, trade) values ('$U9', 'ann-nine', 'Ann Nine', 'handyman');"; } | $P >/dev/null
{ as $UA; echo "insert into public.pros (id, slug, display_name, trade) values ('$UA', 'bo-ten', 'Bo Ten', 'handyman');"; } | $P >/dev/null
[ "$(q "select count(*) from public.pros where id in ('$U9', '$UA')")" = 2 ] || fail "could not make the profiles for case 8"
{ me a; echo "begin; delete from public.pros where id = '$U9'; select pg_sleep(2); delete from public.pros where id = '$UA'; commit;"; } | $P >/dev/null 2>"$T/o" &
held a
{ me b; mid a; as $UA; echo "select public.set_handle('ann-nine');"; } | $P >/dev/null 2>"$T/p" &
waited a b "the address change did not wait for the deletion" "$T/p"
wait || true
grep -q 'NO OVERLAP' "$T/p" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'deadlock detected' "$T/o" "$T/p" || fail "the database did not stop one of the two: $(cat "$T/o" "$T/p")"
[ "$(q "select count(*) from public.pros where slug = 'ann-nine' and id <> '$U9'") $(q "select count(*) from public.pro_handles where handle = 'ann-nine' and pro_id = '$UA'")" = "0 0" ] \
  || fail "the pro took the address of a profile deleted at the same moment"
st=$(q "select string_agg(slug, ',' order by slug) from public.pros where id in ('$U9', '$UA')")
[ -z "$st" ] || [ "$st" = 'ann-nine,bo-ten' ] || fail "half done: $st"
# both addresses are kept: retired (no owner) when both profiles are gone; when the deletion was stopped both stay the
# profiles' own current addresses (nothing retired, nothing moved)
hs=$(q "select string_agg(handle || '=' || coalesce(pro_id::text, 'none'), ',' order by handle) from public.pro_handles where handle in ('ann-nine', 'bo-ten')")
if [ -z "$st" ]; then [ "$hs" = "ann-nine=none,bo-ten=none" ] || fail "the deleted profiles' addresses were not kept as retired: $hs"
else [ -z "$hs" ] || fail "an address was retired or moved although both profiles were kept: $hs"; fi
echo "ok  the admin deletes two profiles while the second one asks for the first one's address: one is stopped, nothing half done, nobody gets the address (0071)"

# 9) two clients ask for the same pro and time at the same moment; then a request against a time an office is giving
rm -f "$T"/*.pid
q "insert into auth.users (id, email, raw_user_meta_data) values ('$UC', 'c-race1@x', '{}'), ('$UD', 'c-race2@x', '{}');" >/dev/null
book() { echo "insert into public.bookings (client_id, pro_id, service_id, chosen_by, starts_at, address${4:-}) values ('$1', '$2', 'faucet-replacement', 'client', $3, '9 Race St, San Mateo, CA 94401'${5:-});"; }
{ me a; as $UC; echo "begin;"; book $UC $MIKE "$(at 9 14)"; echo "select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/q" &
held a
{ me b; mid a; as $UD; book $UD $MIKE "$(at 9 14)"; } | $P >/dev/null 2>"$T/r" &
waited a b "the second request did not wait for the first one" "$T/r"
wait || true
grep -q 'NO OVERLAP' "$T/r" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/q" && fail "the first request failed: $(cat "$T/q")"
grep -qE 'bookings_no_double|bookings_no_overlap' "$T/r" || fail "the second request at the same time was not refused: $(cat "$T/r")"
[ "$(q "select count(*) || ',' || min(client_id::text) from public.bookings where pro_id = '$MIKE' and starts_at = $(at 9 14) and status not in ('cancelled', 'done')")" = "1,$UC" ] \
  || fail "the pro got two visits at one time"
rm -f "$T"/*.pid
{ me a; echo "begin; insert into public.bookings (client_id, pro_id, chosen_by, status, starts_at, address) values ('$UC', '$MIKE', 'office', 'confirmed', $(at 9 11), '10 Race St, San Mateo, CA 94401'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/s" &
held a
{ me b; mid a; as $UD; book $UD $MIKE "$(at 9 10)"; } | $P >/dev/null 2>"$T/t" &
waited a b "the request did not wait for the office's visit" "$T/t"
wait || true
grep -q 'NO OVERLAP' "$T/t" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/s" && fail "the office's visit failed: $(cat "$T/s")"
grep -q 'bookings_no_overlap' "$T/t" || fail "a request overlapping a visit given at the same moment was not refused: $(cat "$T/t")"
[ "$(q "select count(*) from public.bookings where pro_id = '$MIKE' and starts_at in ($(at 9 10), $(at 9 11)) and status not in ('cancelled', 'done')")" = 1 ] \
  || fail "two overlapping visits of one pro"
echo "ok  two requests for the same pro and time at the same moment: the second waits and is refused; a request overlapping a visit an office is giving is refused too (0074)"

# 10) the same request sent twice at the same moment (the form's key; the times differ, so only the key can stop it)
rm -f "$T"/*.pid
K=00000000-0000-0000-0000-0000000c1a5e
{ me a; as $UC; echo "begin;"; book $UC $MIKE "$(at 11 10)" ", submit_key" ", '$K'"; echo "select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/u" &
held a
{ me b; mid a; as $UC; book $UC $MIKE "$(at 11 12)" ", submit_key" ", '$K'"; } | $P >/dev/null 2>"$T/v" &
waited a b "the second send did not wait for the first one" "$T/v"
wait || true
grep -q 'NO OVERLAP' "$T/v" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/u" && fail "the first send failed: $(cat "$T/u")"
grep -q 'bookings_submit_key' "$T/v" || fail "the second send of the same form was not refused: $(cat "$T/v")"
[ "$(q "select count(*) from public.bookings where client_id = '$UC' and submit_key = '$K'")" = 1 ] || fail "one form made two bookings"
echo "ok  the same request sent twice at the same moment makes one booking: the second waits and is refused by the form's key (0074)"

# 11) the pro confirms at the moment the client moves the visit
rm -f "$T"/*.pid
{ as $UD; book $UD $MIKE "$(at 10 10)"; } | $P >/dev/null
B=$(q "select id from public.bookings where client_id = '$UD' and pro_id = '$MIKE' and starts_at = $(at 10 10)")
[ -n "$B" ] || fail "could not make the request for case 11"
{ me a; as $UD; echo "begin; select public.reschedule_booking('$B', $(at 10 14)); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $MIKE; echo "select public.set_booking_status('$B', 'confirmed', $(at 10 10));"; } | $P >/dev/null 2>"$T/x" &
waited a b "the confirm did not wait for the move" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the move failed: $(cat "$T/w")"
grep -q 'time changed' "$T/x" || fail "the pro confirmed while the client moved the visit: $(cat "$T/x")"
[ "$(q "select status || ',' || (starts_at = $(at 10 14)) from public.bookings where id = '$B'")" = 'requested,true' ] \
  || fail "the visit is not waiting for the pro at the new time: $(q "select status || ',' || starts_at from public.bookings where id = '$B'")"
echo "ok  the pro confirms at the moment the client moves the visit: the confirm waits and is refused, the new time waits for the pro (0074)"

# 12) a technician is taken off the team at the moment another office user gives them a visit
rm -f "$T"/*.pid
CO=10000000-0000-0000-0000-0000000000f3; OWNER=00000000-0000-0000-0000-0000000001f3; TECH=00000000-0000-0000-0000-0000000001f5
onteam() { q "set session_replication_role = replica; insert into public.company_members (company_id, profile_id, role) values ('$CO', '$TECH', 'technician') on conflict do nothing; update public.pros set company_id = '$CO', status = 'verified' where id = '$TECH';" >/dev/null; }
onteam
W=$(q "set session_replication_role = replica; insert into public.bookings (client_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UC', '$CO', 'faucet-replacement', 'assigning', 'office', 350, '11 Race St, San Mateo, CA 94401', $(at 12 10)) returning id" | grep -E '^[0-9a-f-]{36}$')
[ -n "$W" ] || fail "could not make the waiting visit for case 12"
{ me a; as $OWNER; echo "begin; select public.company_remove_member('$CO', '$TECH'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/y" &
held a
{ me b; mid a; as $OWNER; echo "select public.office_assign('$W', '$TECH', null, $(at 12 10), '');"; } | $P >/dev/null 2>"$T/z" &
waited a b "the job did not wait for the removal" "$T/z"
wait || true
grep -q 'NO OVERLAP' "$T/z" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/y" && fail "the removal failed: $(cat "$T/y")"
grep -q 'not on this company team' "$T/z" || fail "a technician taken off the team got the visit: $(cat "$T/z")"
[ "$(q "select status || ',' || coalesce(pro_id::text, 'none') from public.bookings where id = '$W'")" = 'assigning,none' ] \
  || fail "the visit did not stay with the office: $(q "select status || ',' || coalesce(pro_id::text, 'none') from public.bookings where id = '$W'")"
rm -f "$T"/*.pid
onteam
{ me a; as $OWNER; echo "begin; select public.office_assign('$W', '$TECH', null, $(at 12 10), ''); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/y" &
held a
{ me b; mid a; as $OWNER; echo "select public.company_remove_member('$CO', '$TECH');"; } | $P >/dev/null 2>"$T/z" &
waited a b "the removal did not wait for the job" "$T/z"
wait || true
grep -q 'NO OVERLAP' "$T/z" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/y" && fail "the job failed: $(cat "$T/y")"
grep -q 'ERROR' "$T/z" && fail "the removal failed: $(cat "$T/z")"
[ "$(q "select status || ',' || coalesce(pro_id::text, 'none') from public.bookings where id = '$W'")" = 'assigning,none' ] \
  || fail "a technician who left kept the visit: $(q "select status || ',' || coalesce(pro_id::text, 'none') from public.bookings where id = '$W'")"
echo "ok  a technician taken off the team at the moment an office user gives them a visit never keeps it: the job waits and is refused, or the removal waits and gives it back (0074)"

# 13) a technician leaves the team at the moment the client says yes to them, or the office sets them a new time; the
#     third session (g) holds the technician's row, the removal (a) queues first and the other one (b) behind it
TECH2=00000000-0000-0000-0000-0000000001f4
gate() { { me g; echo "begin; select 1 from public.pros where id = '$TECH' for update; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/g" & held g; }
behind() {
  { me a; mid g; as $OWNER; echo "select public.company_remove_member('$CO', '$TECH');"; } | $P >/dev/null 2>"$T/y" &
  waited g a "the removal did not wait for the technician's row" "$T/y"
  { me b; mid g; as $2; echo "$1"; } | $P >/dev/null 2>"$T/z" &
  waited a b "the second one did not wait for the removal" "$T/z"
  wait || true
  grep -q 'NO OVERLAP' "$T/z" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
  grep -qi 'deadlock' "$T/y" "$T/z" && fail "the database cancelled one of the two as a deadlock: $(cat "$T/y" "$T/z")"
  grep -q 'ERROR' "$T/g" && fail "the session holding the row failed: $(cat "$T/g")"
  grep -q 'ERROR' "$T/y" && fail "the removal failed: $(cat "$T/y")"
  return 0
}
rm -f "$T"/*.pid
onteam
X=$(q "set session_replication_role = replica; insert into public.bookings (client_id, company_id, pro_id, swap_proposed_pro, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UC', '$CO', '$TECH2', '$TECH', 'faucet-replacement', 'confirmed', 'client', 350, '12 Race St, San Mateo, CA 94401', $(at 13 10)) returning id" | grep -E '^[0-9a-f-]{36}$')
[ -n "$X" ] || fail "could not make the visit with a proposal for case 13"
gate
behind "select public.answer_swap('$X', true, '$TECH');" $UC
grep -q 'no proposal' "$T/z" || fail "the yes to a technician who left did not hear that the proposal ended: $(cat "$T/z")"
[ "$(q "select coalesce(pro_id::text, 'none') || ',' || coalesce(swap_proposed_pro::text, 'none') from public.bookings where id = '$X'")" = "$TECH2,none" ] \
  || fail "the visit did not keep its technician without the proposal: $(q "select pro_id || ',' || coalesce(swap_proposed_pro::text, 'none') from public.bookings where id = '$X'")"
rm -f "$T"/*.pid
onteam
Y=$(q "set session_replication_role = replica; insert into public.bookings (client_id, company_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UC', '$CO', '$TECH', 'faucet-replacement', 'confirmed', 'office', 350, '13 Race St, San Mateo, CA 94401', $(at 13 14)) returning id" | grep -E '^[0-9a-f-]{36}$')
[ -n "$Y" ] || fail "could not make the confirmed visit for case 13"
gate
behind "select public.office_assign('$Y', '$TECH', $(at 13 16), $(at 13 14), '$TECH');" $OWNER
grep -q 'technician changed: no technician is on this visit now' "$T/z" || fail "a new time for a technician who left was not refused as a visit with no technician now: $(cat "$T/z")"
[ "$(q "select status || ',' || coalesce(pro_id::text, 'none') || ',' || (starts_at = $(at 13 14)) from public.bookings where id = '$Y'")" = 'assigning,none,true' ] \
  || fail "the visit did not go back to the office at its time: $(q "select status || ',' || coalesce(pro_id::text, 'none') || ',' || starts_at from public.bookings where id = '$Y'")"
echo "ok  a technician leaves at the moment the client says yes to them or the office sets them a new time: the other one waits, hears the change, and nothing is cancelled as a deadlock (0074)"

# 14) two technicians leave at the same moment, each with a visit that proposes the other one; the third session (g)
#     holds both visits, both removals (a, b) wait for it, then for each other at most
# Both removals must be seen queued while g still holds the visits: b waits for g or for a, and right after that a still
# waits for g (b is looked at first, so the visits were still held when b was seen waiting). One removal that starts
# late, after the other has taken both visits, would pass without testing the order.
queued() {
  local g a b; g=$(pid g); a=$(pid a); b=$(pid b)
  for _ in $(seq 1 80); do
    [ "$(q "select (($g = any (pg_blocking_pids($b)) or $a = any (pg_blocking_pids($b))) and $g = any (pg_blocking_pids($a)))::int" 2>/dev/null || true)" = 1 ] && return 0
    grep -q 'NO OVERLAP' "$T/z" 2>/dev/null && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
    sleep 0.05
  done
  fail "the two removals were never both waiting while the visits were held (machine too slow?): $(cat "$T/y" "$T/z")"
}
rm -f "$T"/*.pid
onteam
q "set session_replication_role = replica; insert into public.company_members (company_id, profile_id, role) values ('$CO', '$TECH2', 'technician') on conflict do nothing; update public.pros set company_id = '$CO', status = 'verified' where id = '$TECH2';" >/dev/null
V1=$(q "set session_replication_role = replica; insert into public.bookings (client_id, company_id, pro_id, swap_proposed_pro, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UC', '$CO', '$TECH2', '$TECH', 'faucet-replacement', 'confirmed', 'client', 350, '14 Race St, San Mateo, CA 94401', $(at 13 18)) returning id" | grep -E '^[0-9a-f-]{36}$')
V2=$(q "set session_replication_role = replica; insert into public.bookings (client_id, company_id, pro_id, swap_proposed_pro, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UD', '$CO', '$TECH', '$TECH2', 'faucet-replacement', 'confirmed', 'client', 350, '15 Race St, San Mateo, CA 94401', $(at 13 10)) returning id" | grep -E '^[0-9a-f-]{36}$')
[ -n "$V1" ] && [ -n "$V2" ] || fail "could not make the two visits for case 14"
{ me g; echo "begin; select 1 from public.bookings where id in ('$V1', '$V2') for update; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/g" &
held g
{ me a; mid g; as $OWNER; echo "select public.company_remove_member('$CO', '$TECH2');"; } | $P >/dev/null 2>"$T/y" &
waited g a "the first removal did not wait for the visits" "$T/y"
{ me b; mid g; as $OWNER; echo "select public.company_remove_member('$CO', '$TECH');"; } | $P >/dev/null 2>"$T/z" &
queued
wait || true
grep -q 'NO OVERLAP' "$T/z" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/y" "$T/z" && fail "the database cancelled one of the two removals as a deadlock: $(cat "$T/y" "$T/z")"
grep -q 'ERROR' "$T/g" && fail "the session holding the visits failed: $(cat "$T/g")"
grep -q 'ERROR' "$T/y" && fail "the first removal failed: $(cat "$T/y")"
grep -q 'ERROR' "$T/z" && fail "the second removal failed: $(cat "$T/z")"
[ "$(q "select string_agg(status || ',' || coalesce(pro_id::text, 'none') || ',' || coalesce(swap_proposed_pro::text, 'none'), ' ' order by starts_at) from public.bookings where id in ('$V1', '$V2')")" = 'assigning,none,none assigning,none,none' ] \
  || fail "the two visits did not go back to the office: $(q "select string_agg(status || ',' || coalesce(pro_id::text, 'none') || ',' || coalesce(swap_proposed_pro::text, 'none'), ' ') from public.bookings where id in ('$V1', '$V2')")"
[ "$(q "select count(*) from public.company_members where company_id = '$CO' and profile_id in ('$TECH', '$TECH2')")" = 0 ] || fail "a technician stayed on the team"
q "set session_replication_role = replica; insert into public.company_members (company_id, profile_id, role) values ('$CO', '$TECH2', 'technician') on conflict do nothing; update public.pros set company_id = '$CO' where id = '$TECH2';" >/dev/null
echo "ok  two technicians leave at the same moment, each with a visit that proposes the other: one waits for the other, both finish, both visits go back to the office, no deadlock (0074)"
