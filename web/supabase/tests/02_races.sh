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
# 15) The pro marks a job done at the moment the client accepts a change quote for it (Codex Part 6 review 1): the
#    accept waits for the job and hears that the quote closed; the other way round, the job waits for the accept and is
#    done at the new price. Both steps take the job before its quotes, so neither is cancelled as a deadlock (0078).
# 16) The pro sends the same job's invoice from two tabs at the same moment: the second waits for the first and is
#    refused, so the job has one invoice (0076).
# 17) The pro sends a change quote at the moment the job is marked done: the quote waits for the job and is refused,
#    and no change quote is left open on the finished job (0078).
# 18) The client says "I've paid" at the moment the owner takes the manager who wrote the invoice off the team (Codex
#    Part 6 review 3): the removal waits for the note and passes it on to the owner and the job's technician; the
#    other way round, the note waits for the removal and goes to them straight away. Never only to the one who left.
# 19) The same when the manager who wrote the invoice is also the technician on the open job (Codex Part 6 review 4): a
#    third session holds the manager's team row a moment, as a removal does, and "I've paid" waits for it without
#    holding the job's row (a removal takes the team row and then the job's rows, so the opposite order could be
#    cancelled as a deadlock). Then "I've paid" first and a real removal at that moment (Codex Part 6 review 5): the
#    removal waits, and the owner gets both notes once the manager is gone (the manager's own go with them since 0109:
#    a bill of the company is closed to who left it). Then the other way round: the note goes to the office, not to the
#    manager who left (their open job went back to the office).
# 20) The client accepts a quote for a new job at the moment its pro joins another company (Codex Part 6 review 5): the
#    accept waits for the move and is refused: the offers of who leaves a company close with it (0109; before that the
#    license of the old company, which the client saw, had lapsed, 0078). The job is never made for the new company.
# 21) A pro sends a change quote for a job of the old team at the moment they accept a link to another company (Codex
#    Part 6 review 6): both take the pro's row before the job (the send since 0109), so one waits for the other. The
#    move behind the send gives the job back to the office and closes the quote; the send behind the move is refused,
#    the job is the office's again; nothing is cancelled as a deadlock (0078, 0109).
# 22) A technician sends a draft invoice at the moment the office gives the job to another technician (Codex Part 6
#    review 6): the send waits for the job and is refused; the draft is never sent as the new technician's bill (0076).
# 23) A client books a pro directly at the moment the pro joins another company (Codex Part 6 review 7): the booking
#    waits for the move and goes to the new company; it never stays with the old team, whose office was already told
#    the pro's jobs came back (0078).
# 24) An owner takes a technician off the team at the moment the technician accepts another company's link (Codex Part 6
#    review 7): a third session holds the technician's row a moment, so the move starts first and the removal waits
#    behind it. Both take the technician's row before the team row now, so the removal waits for the move and then finds
#    nobody to remove; nothing is cancelled as a deadlock (0078).
# 25) The payment reminders run at the moment an owner takes a technician off the team, the technician's two open jobs
#    each with an invoice due for a reminder, the newer job's invoice sent first (Codex Part 6 review 8): a third session
#    holds the first job a moment, the removal queues on it, then the reminders. Both take the jobs in the same order
#    now (the reminders go job by job), so neither holds a job the other one needs: no deadlock, both finish (0076).
# 26) The summary email after quiet hours goes out at the moment a new chat message comes (Codex Part 6 review 8): the
#    new note waits for the next summary instead of a second email at once; the other way round, a summary run during a
#    chat email leaves that person for its next run, which then sees the chat was emailed. One email either way (0080).
# 27) An owner makes a waiting technician a manager at the moment a manager takes that technician off the team (Codex
#    Part 6 review 8): the removal waits for the owner's answer and then reads the new role, so a manager never removes
#    another manager (0078).
# 28) An owner makes a waiting technician a manager at the moment the technician accepts another company's link (Codex
#    Part 6 review 9): the move waits for the owner's answer, then reads the new role and is refused (one company office
#    per account); the technician stays a manager here, never in two companies at once, and the new role is not lost
#    (0078).
# 29) The payment reminders run at the moment the 5-day self-confirm of finished jobs runs, two jobs each with an invoice
#    due for a reminder, the second job stored first (Codex Part 6 review 9): a third session holds the first job a
#    moment and the reminders queue on it. The self-confirm goes job by job in id order now and leaves out a job held at
#    that moment, so the two never wait for each other in a circle: no deadlock, both finish, and the next run confirms
#    the job left out (0076, 0077).
# 30) A client reports a problem on a finished job while the 5-day self-confirm is confirming other jobs (Codex Part 6
#    review 10): the self-confirm read its list of jobs when it began, before the report; a third session holds the
#    log of job steps a moment, so the self-confirm waits at its first job while the report goes in. The job with the
#    report is checked again once the self-confirm holds it, and is left as it is: the client is never told that no
#    problem was reported (0077).
# 31) Two pros rate the same client at the same moment, and so each makes public one of the client's two low marks: each
#    weighing sees only its own, and neither sees the pattern both make with the client's praise for a third pro. The
#    15-minute review upkeep weighs the client again with both in view (Codex Part 6 review 11).
# 32) The review upkeep runs while someone holds one of a client's reviews (a person saving it): the upkeep does not wait
#    for it (a client held right now is left for the next run), so the two never wait for each other in a circle; the
#    next run weighs the client (Codex Part 6 review 12), also once the change is older than the upkeep's half hour: the
#    client is on a list of clients left for later (Codex Part 6 review 13).
# 33) Two reviews of one pro hidden at the same moment: each weighing still sees the other one, so the client marked low
#    keeps a "competitor" weight that two remaining reviews cannot carry. The review upkeep weighs again every client
#    the two hides concern (Codex Part 6 review 12).
# 34) Two admins hide two of one client's low marks at the same moment: each weighing of the client needs a review the
#    other admin holds. Neither waits for the other in a circle (which ended one hide with an error): the client is left
#    for the review upkeep, and both hides go through (Codex Part 6 review 13).
# 35) A note about a job comes while the summary after quiet hours is going to the same person with an older note about
#    that job ("Visit cancelled" while the summary carries "Visit confirmed"): the new note waits for the next summary
#    instead of going out at once, so the person never gets the cancellation before the confirmation (Codex Part 6
#    review 14).
# 36) A pro reports a review at the moment the admin hides it: the report waits for the hide and is refused, so the
#    hidden review never comes back to the admin's queue; the other way round, the hide waits for the report and closes
#    it too (Codex Part 6 review 15).
# 37) A person marks their notes read at the moment the upkeep sends them a failed email again and their summary (Codex
#    Part 6 review 15): the upkeep leaves the note the person holds for the next run instead of waiting for it, so the
#    two never block each other for good (a deadlock would undo the run, other people's emails with it).
# 38) An owner takes a manager off the team at the moment the manager marks their notes read, two of them carried by one
#    email: the office's news, which goes once the manager leaves, and their own visit's, which stays (Codex Part 6
#    reviews 21, 22). First the marking holds its step open and the removal waits for it. Then a third session holds
#    the office's news a moment (as opening one note from the bell does): the removal queues on it, and the marking
#    behind the removal, before it takes any note (an update of the table took the visit's note first and then waited
#    for the office's news, while the removal held that one and waited for the visit's note). Then a note of a smaller
#    number is stored while the removal waits, and the marking starts after it (taking the notes in the order of their
#    numbers, the marking took that new note, which the removal then wanted); the session writing it waits at a gate a
#    fourth session keeps shut until the removal waits, so the removal surely started without it (Codex Part 6 review
#    23). The two take one lock on the person first, so they go one at a time: no deadlock, both finish, the office's
#    news is gone, and the visit's note is read and never emailed again on its own (0080).
# 39) The same quote sent twice at the same moment (a page reloaded, or a second tab, while the first send was on its
#    way: the form sends that send's key again): the second waits for the first and gets back the quote it made, so the
#    client never sees two of the same quote and cannot accept both (Codex Part 6 review 31).
# 40) A client cancels a request at the moment its pro declines it with a few words (Codex Part 7 review 3): the decline
#    waits for the client's cancel and then finds the request closed, so the client never gets the pro's words as if the
#    pro had declined; nothing fails either.
# 41) A pro declines a request in one tab and declines it with a few words in another at the same moment (Codex Part 7
#    review 4): the second waits for the first, finds the request closed by the other step and sends no words, so the
#    words never go with a decline they did not make; nothing fails either.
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
# puts jobs into a state past the rules: a bill can be written only once the work has started (0109)
put() { q "set session_replication_role = replica; update public.bookings set status = '$1' where id in ('$2', '${3:-$2}');" >/dev/null; }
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

# 15) the job is marked done at the moment the client accepts a change quote for it (and the other way round)
CV=40000000-0000-0000-0000-0000000003f1
q "set session_replication_role = replica; insert into public.conversations (id, client_id, pro_id) values ('$CV', '$UC', '$MIKE') on conflict do nothing;" >/dev/null
CV=$(q "select id from public.conversations where client_id = '$UC' and pro_id = '$MIKE' and company_id is null and peer_id is null limit 1")
[ -n "$CV" ] || fail "could not open the chat for case 15"
job() { q "set session_replication_role = replica; insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$1', '$UC', '$MIKE', 'faucet-replacement', 'in_progress', 'client', 350, '15 Race St, San Mateo, CA 94401', now() - interval '1 hour');
  insert into public.quotes (id, conversation_id, booking_id, pro_id, client_id, title, lines, total, status, version) values ('$2', '$CV', '$1', '$MIKE', '$UC', 'Change', '[{\"kind\":\"labor\",\"label\":\"More work\",\"amount\":150}]', 150, 'sent', 2);" >/dev/null; }
B5=70000000-0000-0000-0000-0000000003f5; Q5=72000000-0000-0000-0000-0000000003f5
job $B5 $Q5
rm -f "$T"/*.pid
{ me a; echo "begin; select 1 from public.bookings where id = '$B5' for update; select pg_sleep(3);"; as $MIKE; echo "select public.set_booking_status('$B5', 'done'); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $UC; echo "select public.accept_quote('$Q5');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the accept did not wait for the job being finished" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "marking the job done failed: $(cat "$T/w")"
grep -q 'quote is no longer open' "$T/x" || fail "the client accepted a change quote on a job that was just finished: $(cat "$T/x")"
[ "$(q "select b.status || ',' || b.price_estimate::int || ',' || q.status from public.bookings b join public.quotes q on q.booking_id = b.id where b.id = '$B5'")" = 'done,350,closed' ] \
  || fail "the finished job or its quote is not as expected: $(q "select b.status || ',' || b.price_estimate || ',' || q.status from public.bookings b join public.quotes q on q.booking_id = b.id where b.id = '$B5'")"
B6=70000000-0000-0000-0000-0000000003f6; Q6=72000000-0000-0000-0000-0000000003f6
job $B6 $Q6
rm -f "$T"/*.pid
{ me a; as $UC; echo "begin; select public.accept_quote('$Q6'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $MIKE; echo "select public.set_booking_status('$B6', 'done');"; } | $P >/dev/null 2>"$T/x" &
waited a b "marking the job done did not wait for the accept" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the accept failed: $(cat "$T/w")"
grep -q 'ERROR' "$T/x" && fail "marking the job done failed: $(cat "$T/x")"
[ "$(q "select b.status || ',' || b.price_estimate::int || ',' || q.status from public.bookings b join public.quotes q on q.booking_id = b.id where b.id = '$B6'")" = 'done,150,accepted' ] \
  || fail "the job is not done at the accepted price: $(q "select b.status || ',' || b.price_estimate || ',' || q.status from public.bookings b join public.quotes q on q.booking_id = b.id where b.id = '$B6'")"
echo "ok  the job is marked done at the moment the client accepts a change quote: one waits for the other, no deadlock either way (0078)"

# 16) the same job's invoice sent from two tabs at the same moment
B7=70000000-0000-0000-0000-0000000003f7
q "set session_replication_role = replica; insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at, done_at) values ('$B7', '$UC', '$MIKE', 'faucet-replacement', 'done', 'client', 350, '16 Race St, San Mateo, CA 94401', now() - interval '3 hours', now() - interval '1 hour');" >/dev/null
inv() { echo "insert into public.invoices (booking_id, created_by, items, status) values ('$B7', '$MIKE', '[{\"kind\":\"labor\",\"description\":\"$1\",\"qty\":1,\"price\":350}]', 'sent');"; }
rm -f "$T"/*.pid
{ me a; as $MIKE; echo "begin;"; inv "First tab"; echo "select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $MIKE; inv "Second tab"; } | $P >/dev/null 2>"$T/x" &
waited a b "the second invoice did not wait for the first one" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the first invoice failed: $(cat "$T/w")"
grep -q 'this job already has an invoice' "$T/x" || fail "the second tab made a second invoice for the job: $(cat "$T/x")"
[ "$(q "select count(*) from public.invoices where booking_id = '$B7' and status <> 'void'")" = 1 ] || fail "the job has more than one invoice"
echo "ok  the same job's invoice sent from two tabs at the same moment: the second waits and is refused, one invoice (0076)"

# 17) a change quote is sent at the moment the job is marked done
B8=70000000-0000-0000-0000-0000000003f8
q "set session_replication_role = replica; insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$B8', '$UC', '$MIKE', 'faucet-replacement', 'in_progress', 'client', 350, '17 Race St, San Mateo, CA 94401', now() - interval '1 hour');" >/dev/null
rm -f "$T"/*.pid
{ me a; as $MIKE; echo "begin; select public.set_booking_status('$B8', 'done'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $MIKE; echo "select public.send_quote('$CV', 'Late change', '[{\"kind\":\"labor\",\"label\":\"More work\",\"amount\":90}]', null, null, null, null, '$B8');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the change quote did not wait for the job being finished" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "marking the job done failed: $(cat "$T/w")"
grep -q 'not your job' "$T/x" || fail "a change quote was sent for a job that was just finished: $(cat "$T/x")"
[ "$(q "select count(*) from public.quotes where booking_id = '$B8' and status = 'sent'")" = 0 ] || fail "a change quote is open on the finished job"
echo "ok  a change quote sent at the moment the job is marked done waits and is refused: nothing is left open on the finished job (0078)"

# 18) "I've paid" at the moment the manager who wrote the invoice leaves the team (both ways round)
CO18=10000000-0000-0000-0000-000000000aa0; OWN18=00000000-0000-0000-0000-000000000aa3; TECH18=00000000-0000-0000-0000-000000000aa1
CL18=00000000-0000-0000-0000-0000000008c1; JOB18=70000000-0000-0000-0000-000000000aa2
M1=00000000-0000-0000-0000-000000000ab1; M2=00000000-0000-0000-0000-000000000ab2
I1=50000000-0000-0000-0000-000000000ab1; I2=50000000-0000-0000-0000-000000000ab2
q "insert into auth.users (id, email) values ('$M1', 'ab1@x'), ('$M2', 'ab2@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$M1', 'manager'), ('$CO18', '$M2', 'manager') on conflict do nothing;" >/dev/null
{ as $M1; echo "insert into public.invoices (id, booking_id, created_by, items, status, extra) values ('$I1', '$JOB18', '$M1', '[{\"kind\":\"labor\",\"description\":\"Race visit one\",\"qty\":1,\"price\":70}]', 'sent', true);"; } | $P >/dev/null
{ as $M2; echo "insert into public.invoices (id, booking_id, created_by, items, status, extra) values ('$I2', '$JOB18', '$M2', '[{\"kind\":\"labor\",\"description\":\"Race visit two\",\"qty\":1,\"price\":80}]', 'sent', true);"; } | $P >/dev/null
[ "$(q "select count(*) from public.invoices where id in ('$I1', '$I2') and status = 'sent'")" = 2 ] || fail "could not write the two invoices for case 18"
paid() { q "select count(*) from public.notifications where user_id = '$1' and link = '/invoice/$2' and body like '% says they paid invoice %'"; }
rm -f "$T"/*.pid
{ me a; as $CL18; echo "begin; select public.client_paid('$I1', 'cash'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $OWN18; echo "select public.company_remove_member('$CO18', '$M1');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the removal did not wait for the client's note" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the client's note failed: $(cat "$T/w")"
grep -q 'ERROR' "$T/x" && fail "the removal failed: $(cat "$T/x")"
[ "$(paid $OWN18 $I1),$(paid $TECH18 $I1),$(q "select count(*) from public.company_members where company_id = '$CO18' and profile_id = '$M1'")" = '1,1,0' ] \
  || fail "the note did not reach the owner and the technician after the manager left: owner $(paid $OWN18 $I1), technician $(paid $TECH18 $I1)"
rm -f "$T"/*.pid
{ me a; as $OWN18; echo "begin; select public.company_remove_member('$CO18', '$M2'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $CL18; echo "select public.client_paid('$I2', 'card');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the client's note did not wait for the removal" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the removal failed: $(cat "$T/w")"
grep -q 'ERROR' "$T/x" && fail "the client's note failed: $(cat "$T/x")"
[ "$(paid $M2 $I2),$(paid $OWN18 $I2),$(paid $TECH18 $I2)" = '0,1,1' ] \
  || fail "the note went to the manager who left, or not to the owner and the technician: manager $(paid $M2 $I2), owner $(paid $OWN18 $I2), technician $(paid $TECH18 $I2)"
echo "ok  \"I've paid\" at the moment the manager who wrote the invoice leaves: the owner and the technician get it, either way round (0076)"

# 19) the manager who wrote the invoice is also the technician on the open job
M3=00000000-0000-0000-0000-000000000ab3; JOB19=70000000-0000-0000-0000-000000000ab3
I3=50000000-0000-0000-0000-000000000ab3; I4=50000000-0000-0000-0000-000000000ab4; I5=50000000-0000-0000-0000-000000000ab9
q "insert into auth.users (id, email) values ('$M3', 'ab3@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$M3', 'ab-three', 'Abe Three', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$M3', 'manager') on conflict do nothing; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, starts_at) values ('$JOB19', '$CL18', '$M3', '$CO18', 'faucet-replacement', 'confirmed', 'client', 200, $(at 5 11));" >/dev/null
put in_progress "$JOB19"
{ as $M3; echo "insert into public.invoices (id, booking_id, created_by, items, status) values ('$I3', '$JOB19', '$M3', '[{\"kind\":\"labor\",\"description\":\"Race visit three\",\"qty\":1,\"price\":90}]', 'sent');"; } | $P >/dev/null
{ as $M3; echo "insert into public.invoices (id, booking_id, created_by, items, status, extra) values ('$I4', '$JOB19', '$M3', '[{\"kind\":\"labor\",\"description\":\"Race visit four\",\"qty\":1,\"price\":30}]', 'sent', true);"; } | $P >/dev/null
{ as $M3; echo "insert into public.invoices (id, booking_id, created_by, items, status, extra) values ('$I5', '$JOB19', '$M3', '[{\"kind\":\"labor\",\"description\":\"Race visit five\",\"qty\":1,\"price\":40}]', 'sent', true);"; } | $P >/dev/null
[ "$(q "select count(*) from public.invoices where id in ('$I3', '$I4', '$I5') and status = 'sent'")" = 3 ] || fail "could not write the three invoices for case 19"
put confirmed "$JOB19"
rm -f "${T:?}"/*.pid
{ me a; echo "begin; select 1 from public.company_members where company_id = '$CO18' and profile_id = '$M3' for update; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $CL18; echo "select public.client_paid('$I3', 'cash');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the client's note did not wait for the manager's team row" "$T/x"
[ "$(q "select count(*) from (select 1 from public.bookings where id = '$JOB19' for update nowait) x" 2>&1)" = 1 ] \
  || fail "\"I've paid\" held the job's row while it waited for the team row: a removal at that moment could be cancelled as a deadlock"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/x" && fail "the client's note failed: $(cat "$T/x")"
[ "$(paid $M3 $I3)" = 1 ] || fail "the manager who wrote the invoice and is still on the team was not told"
# "I've paid" first, and the owner takes the manager off the team at that moment
rm -f "${T:?}"/*.pid
{ me a; as $CL18; echo "begin; select public.client_paid('$I5', 'check'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $OWN18; echo "select public.company_remove_member('$CO18', '$M3');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the removal did not wait for the client's note" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the client's note failed: $(cat "$T/w")"
grep -q 'ERROR' "$T/x" && fail "the removal failed: $(cat "$T/x")"
[ "$(paid $M3 $I5),$(paid $OWN18 $I5),$(paid $OWN18 $I3),$(q "select coalesce(pro_id::text, 'office') from public.bookings where id = '$JOB19'")" = '0,1,1,office' ] \
  || fail "after the manager left, the owner did not get the notes once each, or the manager kept one about a bill that is closed to them now: manager $(paid $M3 $I5), owner $(paid $OWN18 $I5) and $(paid $OWN18 $I3)"
# the manager is back on the team and on the job; then the removal first
q "set session_replication_role = replica; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$M3', 'manager'); update public.pros set company_id = '$CO18' where id = '$M3'; update public.bookings set pro_id = '$M3', status = 'confirmed', chosen_by = 'client' where id = '$JOB19';" >/dev/null
rm -f "${T:?}"/*.pid
{ me a; as $OWN18; echo "begin; select public.company_remove_member('$CO18', '$M3'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $CL18; echo "select public.client_paid('$I4', 'card');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the client's note did not wait for the removal" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the removal failed: $(cat "$T/w")"
grep -q 'ERROR' "$T/x" && fail "the client's note failed: $(cat "$T/x")"
[ "$(paid $M3 $I4),$(paid $OWN18 $I4),$(paid $OWN18 $I3),$(q "select coalesce(pro_id::text, 'office') from public.bookings where id = '$JOB19'")" = '0,1,1,office' ] \
  || fail "the note went to the manager who left, or not to the office: manager $(paid $M3 $I4), owner $(paid $OWN18 $I4)"
echo "ok  \"I've paid\" when the manager who wrote it is the technician on the open job: it takes the team row before the job's row (no deadlock); the owner gets the notes once the manager leaves, either way round (0076)"

# 20) the client accepts a quote for a new job at the moment its pro joins another company
P20=00000000-0000-0000-0000-000000000ab8; C20=40000000-0000-0000-0000-000000000ab8; Q20=72000000-0000-0000-0000-000000000ab8
CO20=10000000-0000-0000-0000-000000000bb0
q "insert into auth.users (id, email) values ('$P20', 'ab8@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$P20', 'ab-eight', 'Ann Eight', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$P20', 'technician') on conflict do nothing; insert into public.conversations (id, client_id, pro_id) values ('$C20', '$CL18', '$P20') on conflict do nothing; insert into public.quotes (id, conversation_id, pro_id, company_id, client_id, service_id, title, lines, total, status, version, pro_license) values ('$Q20', '$C20', '$P20', '$CO18', '$CL18', 'faucet-replacement', 'Race twenty', '[{\"kind\":\"labor\",\"label\":\"Work\",\"amount\":1500}]', 1500, 'sent', 1, '1049990'); insert into public.company_invites (code, company_id, role) values ('race-twenty', '$CO20', 'technician');" >/dev/null
[ "$(q "select count(*) from public.quotes where id = '$Q20' and status = 'sent'")" = 1 ] || fail "could not write the quote for case 20"
rm -f "${T:?}"/*.pid
{ me a; as $P20; echo "begin; select public.accept_invite('race-twenty', '$CO18'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $CL18; echo "select public.accept_quote('$Q20');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the accept did not wait for the pro's move" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the move to the other company failed: $(cat "$T/w")"
grep -q 'no longer open' "$T/x" || fail "the quote was accepted under the old company's license after the pro moved: $(cat "$T/x")"
[ "$(q "select status || ',' || coalesce(closed_why, '-') || ',' || coalesce(booking_id::text, 'none') from public.quotes where id = '$Q20'"),$(q "select company_id from public.pros where id = '$P20'")" = "closed,left,none,$CO20" ] \
  || fail "the quote or the pro is not as expected after case 20"
echo "ok  a quote for a new job accepted at the moment its pro joins another company waits and is refused: the pro's offers for the old company closed with the move (0078, 0109)"

# 21) a pro sends a change quote for a job of the old team at the moment they accept a link to another company
P21=00000000-0000-0000-0000-000000000ad1; C21=40000000-0000-0000-0000-000000000ad1; JOB21=70000000-0000-0000-0000-000000000ad1
q "insert into auth.users (id, email) values ('$P21', 'ad1@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$P21', 'ad-one', 'Ada One', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$P21', 'technician') on conflict do nothing; insert into public.conversations (id, client_id, pro_id) values ('$C21', '$CL18', '$P21') on conflict do nothing; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$JOB21', '$CL18', '$P21', '$CO18', 'faucet-replacement', 'confirmed', 'office', 200, '21 Race St, San Mateo, CA 94401', $(at 9 10)); insert into public.company_invites (code, company_id, role) values ('race-twentyone', '$CO20', 'technician');" >/dev/null
[ "$(q "select count(*) from public.bookings where id = '$JOB21' and pro_id = '$P21'")" = 1 ] || fail "could not write the job for case 21"
rm -f "${T:?}"/*.pid
send21() { echo "select public.send_quote('$C21', 'Race twenty-one', '[{\"kind\":\"labor\",\"label\":\"Work\",\"amount\":180}]', null, null, null, null, '$1');"; }
{ me a; as $P21; echo "begin; $(send21 "$JOB21") select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $P21; echo "select public.accept_invite('race-twentyone', '$CO18');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the move did not wait for the quote on its way" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the change quote failed: $(cat "$T/w")"
grep -q 'ERROR' "$T/x" && fail "the move to the other company failed: $(cat "$T/x")"
[ "$(q "select count(*) from public.quotes where booking_id = '$JOB21' and pro_id = '$P21' and status = 'closed'"),$(q "select company_id from public.pros where id = '$P21'"),$(q "select coalesce(pro_id::text, 'office') || ' ' || status from public.bookings where id = '$JOB21'")" = "1,$CO20,office assigning" ] \
  || fail "the quote, the pro or the job is not as expected after case 21"
echo "ok  a change quote sent at the moment its pro accepts a link to another company: the send finishes, then the move gives the job back to the office and closes the quote (no deadlock) (0078, 0075)"
# the other way round, on the way back to the first company with a job of the second one
rm -f "${T:?}"/*.pid; JOB21B=70000000-0000-0000-0000-000000000ada
q "set session_replication_role = replica; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$JOB21B', '$CL18', '$P21', '$CO20', 'faucet-replacement', 'confirmed', 'office', 200, '21 Race St, San Mateo, CA 94401', $(at 9 14)); insert into public.company_invites (code, company_id, role) values ('race-twentyone-b', '$CO18', 'technician');" >/dev/null
{ me a; as $P21; echo "begin; select public.accept_invite('race-twentyone-b', '$CO20'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $P21; send21 "$JOB21B"; } | $P >/dev/null 2>"$T/x" &
waited a b "the quote did not wait for the move" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the move back to the first company failed: $(cat "$T/w")"
grep -q 'not your job' "$T/x" || fail "a quote went out for a job that had just gone back to the office: $(cat "$T/x")"
[ "$(q "select count(*) from public.quotes where booking_id = '$JOB21B'"),$(q "select company_id from public.pros where id = '$P21'"),$(q "select coalesce(pro_id::text, 'office') || ' ' || status from public.bookings where id = '$JOB21B'")" = "0,$CO18,office assigning" ] \
  || fail "the quote, the pro or the job is not as expected after the second half of case 21"
echo "ok  the other way round the quote waits for the move and is refused: the job is the office's again (0109)"

# 22) a technician sends a draft invoice at the moment the office gives the job to another technician
T22A=00000000-0000-0000-0000-000000000ad2; T22B=00000000-0000-0000-0000-000000000ad3
JOB22=70000000-0000-0000-0000-000000000ad2; I22=50000000-0000-0000-0000-000000000ad2
q "insert into auth.users (id, email) values ('$T22A', 'ad2@x'), ('$T22B', 'ad3@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$T22A', 'ad-two', 'Ada Two', 'plumbing', 'verified', 'none', '$CO18'), ('$T22B', 'ad-three', 'Ada Three', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$T22A', 'technician'), ('$CO18', '$T22B', 'technician') on conflict do nothing; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$JOB22', '$CL18', '$T22A', '$CO18', 'faucet-replacement', 'confirmed', 'office', 200, '22 Race St, San Mateo, CA 94401', $(at 9 12));" >/dev/null
put in_progress "$JOB22"
q "$(as $T22A) insert into public.invoices (id, booking_id, created_by, items, status) values ('$I22', '$JOB22', '$T22A', '[{\"kind\":\"labor\",\"description\":\"Race twenty-two\",\"qty\":1,\"price\":150}]', 'draft');" >/dev/null
[ "$(q "select status from public.invoices where id = '$I22'")" = draft ] || fail "could not write the draft for case 22"
put confirmed "$JOB22"
rm -f "${T:?}"/*.pid
{ me a; as $OWN18; echo "begin; select public.office_assign('$JOB22', '$T22B', null, (select starts_at from public.bookings where id = '$JOB22')); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $T22A; echo "update public.invoices set status = 'sent' where id = '$I22' and status = 'draft';"; } | $P >/dev/null 2>"$T/x" &
waited a b "the send did not wait for the office's change of technician" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the office's change of technician failed: $(cat "$T/w")"
grep -q 'permission denied' "$T/x" || fail "the technician taken off the job sent its invoice anyway: $(cat "$T/x")"
[ "$(q "select status || ',' || pro_id from public.invoices where id = '$I22'"),$(q "select pro_id from public.bookings where id = '$JOB22'")" = "draft,$T22A,$T22B" ] \
  || fail "the invoice or the job is not as expected after case 22"
echo "ok  a draft sent at the moment the office gives the job to another technician waits and is refused: it is not sent as the new technician's bill (0076)"

# 23) a client books a pro directly at the moment the pro joins another company
P23=00000000-0000-0000-0000-000000000ad4
q "insert into auth.users (id, email) values ('$P23', 'ad4@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$P23', 'ad-four', 'Ada Four', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$P23', 'technician') on conflict do nothing; insert into public.availability_rules (pro_id, weekday, start_time, end_time) select '$P23', d, '08:00', '20:00' from generate_series(0, 6) d; insert into public.company_invites (code, company_id, role) values ('race-twentythree', '$CO20', 'technician');" >/dev/null
[ "$(q "select company_id from public.pros where id = '$P23'")" = "$CO18" ] || fail "could not write the pro for case 23"
rm -f "${T:?}"/*.pid
{ me a; as $P23; echo "begin; select public.accept_invite('race-twentythree', '$CO18'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $CL18; echo "insert into public.bookings (client_id, pro_id, service_id, chosen_by, starts_at, address) values ('$CL18', '$P23', 'faucet-replacement', 'client', $(at 9 16), '23 Race St, San Mateo, CA 94401');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the booking did not wait for the pro's move" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the move to the other company failed: $(cat "$T/w")"
grep -q 'ERROR' "$T/x" && fail "the booking failed: $(cat "$T/x")"
[ "$(q "select coalesce(company_id::text, 'none') || ' ' || status from public.bookings where pro_id = '$P23' and starts_at = $(at 9 16)"),$(q "select company_id from public.pros where id = '$P23'")" = "$CO20 requested,$CO20" ] \
  || fail "the job booked during the move is not with the pro's new company: $(q "select company_id, status from public.bookings where pro_id = '$P23'")"
echo "ok  a pro booked directly at the moment they join another company: the booking waits for the move and goes to the new company (0078)"

# 24) an owner takes a technician off the team at the moment the technician accepts another company's link
P24=00000000-0000-0000-0000-000000000ad5
q "insert into auth.users (id, email) values ('$P24', 'ad5@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$P24', 'ad-five', 'Ada Five', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$P24', 'technician') on conflict do nothing; insert into public.company_invites (code, company_id, role) values ('race-twentyfour', '$CO20', 'technician');" >/dev/null
[ "$(q "select count(*) from public.company_members where company_id = '$CO18' and profile_id = '$P24'")" = 1 ] || fail "could not write the technician for case 24"
rm -f "${T:?}"/*.pid
# A third session holds the technician's row a moment: the move (which takes the row first) queues on it, then the
# removal starts and queues behind the move.
{ me c; echo "begin; select 1 from public.pros where id = '$P24' for share; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/v" &
held c
{ me b; mid c; as $P24; echo "select public.accept_invite('race-twentyfour', '$CO18');"; } | $P >/dev/null 2>"$T/x" &
waited c b "the move did not wait for the held row" "$T/x"
{ me a; mid c; as $OWN18; echo "select public.company_remove_member('$CO18', '$P24');"; } | $P >/dev/null 2>"$T/w" &
A=$(pid a); for _ in $(seq 1 80); do [ "$(q "select (cardinality(pg_blocking_pids($A)) > 0)::int" 2>/dev/null || true)" = 1 ] && break; grep -q 'NO OVERLAP' "$T/w" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"; sleep 0.05; done
[ "$(q "select (cardinality(pg_blocking_pids($A)) > 0)::int" 2>/dev/null || true)" = 1 ] || grep -q 'ERROR' "$T/w" || fail "the removal never waited: $(cat "$T/w")"
wait || true
grep -q 'NO OVERLAP' "$T/x" "$T/w" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/x" && fail "the move to the other company failed: $(cat "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the removal failed: $(cat "$T/w")"
[ "$(q "select company_id from public.pros where id = '$P24'"),$(q "select count(*) from public.company_members where profile_id = '$P24' and company_id = '$CO18'"),$(q "select count(*) from public.company_members where profile_id = '$P24' and company_id = '$CO20'")" = "$CO20,0,1" ] \
  || fail "the technician is not as expected after case 24"
echo "ok  a technician taken off the team at the moment they accept another company's link: the removal waits for the move, nothing is cancelled as a deadlock (0078)"

# 25) the payment reminders run at the moment an owner takes a technician off the team
T25=00000000-0000-0000-0000-000000000ae0; J25A=70000000-0000-0000-0000-000000000ae1; J25B=70000000-0000-0000-0000-000000000ae2
I25A=50000000-0000-0000-0000-000000000ae1; I25B=50000000-0000-0000-0000-000000000ae2
q "insert into auth.users (id, email) values ('$T25', 'ae0@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$T25', 'ae-zero', 'Ada Ten', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$T25', 'technician') on conflict do nothing; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$J25A', '$CL18', '$T25', '$CO18', 'faucet-replacement', 'confirmed', 'office', 200, '25 Race St, San Mateo, CA 94401', $(at 10 10)), ('$J25B', '$CL18', '$T25', '$CO18', 'faucet-replacement', 'confirmed', 'office', 200, '25 Race St, San Mateo, CA 94401', $(at 10 14));" >/dev/null
put in_progress "$J25A" "$J25B"
q "insert into public.invoices (id, booking_id, created_by, items, status) values ('$I25A', '$J25A', '$T25', '[{\"kind\":\"labor\",\"description\":\"Race twenty-five A\",\"qty\":1,\"price\":100}]', 'sent'), ('$I25B', '$J25B', '$T25', '[{\"kind\":\"labor\",\"description\":\"Race twenty-five B\",\"qty\":1,\"price\":100}]', 'sent');" >/dev/null
# the second job's invoice was sent first (the reminders used to go by the date sent: the second job, then the first)
q "set session_replication_role = replica; update public.invoices set issued_at = now() - interval '29 days' where id = '$I25A'; update public.invoices set issued_at = now() - interval '30 days' where id = '$I25B';" >/dev/null
[ "$(q "select count(*) from public.invoices where id in ('$I25A', '$I25B') and status = 'sent' and reminders = 0")" = 2 ] || fail "could not write the invoices for case 25"
put confirmed "$J25A" "$J25B"
rm -f "${T:?}"/*.pid
{ me c; echo "begin; select 1 from public.bookings where id = '$J25A' for share; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/v" &
held c
{ me a; mid c; as $OWN18; echo "select public.company_remove_member('$CO18', '$T25');"; } | $P >/dev/null 2>"$T/w" &
waited c a "the removal did not wait for the held job" "$T/w"
{ me b; mid c; echo "select public.invoice_reminders();"; } | $P >/dev/null 2>"$T/x" &
B=$(pid b); for _ in $(seq 1 80); do [ "$(q "select (cardinality(pg_blocking_pids($B)) > 0)::int" 2>/dev/null || true)" = 1 ] && break; grep -q 'NO OVERLAP' "$T/x" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"; sleep 0.05; done
[ "$(q "select (cardinality(pg_blocking_pids($B)) > 0)::int" 2>/dev/null || true)" = 1 ] || fail "the reminders never waited for the job: $(cat "$T/x")"
wait || true
grep -q 'NO OVERLAP' "$T/w" "$T/x" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the removal failed: $(cat "$T/w")"
grep -q 'ERROR' "$T/x" && fail "the reminders failed: $(cat "$T/x")"
[ "$(q "select count(*) from public.bookings where id in ('$J25A', '$J25B') and pro_id is null and status = 'assigning'"),$(q "select count(*) from public.invoices where id in ('$I25A', '$I25B') and reminders = 1")" = "2,2" ] \
  || fail "the jobs or the reminders are not as expected after case 25"
echo "ok  the payment reminders at the moment a technician is taken off the team: both go job by job in the same order, both finish, no deadlock (0076)"

# 26) the summary email after quiet hours at the moment a new chat message comes, both ways round
E26=00000000-0000-0000-0000-000000000ae6; E27=00000000-0000-0000-0000-000000000ae7
L26=/messages/40000000-0000-0000-0000-000000000ae6; L27=/messages/40000000-0000-0000-0000-000000000ae7
q "insert into auth.users (id, email) values ('$E26', 'ae6@x'), ('$E27', 'ae7@x') on conflict do nothing;" >/dev/null
q "update public.profiles set email_notify = true, quiet_from = null, quiet_to = null where id in ('$E26', '$E27');" >/dev/null
# their chats (an email about a chat goes only to someone who can open it)
q "set session_replication_role = replica; insert into public.conversations (id, client_id, pro_id) values ('${L26#/messages/}', '$E26', '$MIKE'), ('${L27#/messages/}', '$E27', '$MIKE') on conflict do nothing;" >/dev/null
q "insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret') on conflict (key) do update set value = excluded.value;" >/dev/null
# a chat message that came in the quiet hours and waits for the summary (the second person's comes later, so the first
# summary run does not reach them)
q "set session_replication_role = replica; insert into public.notifications (user_id, body, link, email_wait, created_at) values ('$E26', 'You have a new message.', '$L26', true, now() - interval '20 minutes');" >/dev/null
mails() { q "select count(*) from net.test_mail where body->>'to' = '$1'"; }
# the summary emails carry the list of messages ("items"), a chat email the one message
summaries() { q "select count(*) from net.test_mail where body->>'to' = '$1' and body ? 'items'"; }
rm -f "${T:?}"/*.pid
# the summary first: it holds its run open a moment while the new message comes
{ me a; echo "begin; select public.email_catchup(); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; echo "select public.notify('$E26', 'You have a new message.', '$L26');"; } | $P >/dev/null 2>"$T/x" &
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the summary or the message failed: $(cat "$T/w" "$T/x")"
[ "$(mails ae6@x),$(summaries ae6@x),$(q "select count(*) from public.notifications where user_id = '$E26' and email_wait and email_req is null and created_at > now() - interval '1 minute'")" = "1,1,1" ] \
  || fail "the person got the summary and a chat email at once: $(mails ae6@x) emails"
# the other way round: a chat email is on its way (its message not saved yet) when the summary runs
q "set session_replication_role = replica; insert into public.notifications (user_id, body, link, email_wait, created_at) values ('$E27', 'You have a new message.', '$L27', true, now() - interval '20 minutes');" >/dev/null
[ "$(mails ae7@x),$(q "select count(*) from public.notifications where user_id = '$E27' and email_wait")" = "0,1" ] || fail "could not write the waiting message for the second half of case 26"
rm -f "${T:?}"/*.pid
{ me b; echo "begin; select public.notify('$E27', 'You have a new message.', '$L27'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/x" &
held b
{ me a; mid b; echo "select public.email_catchup();"; } | $P >/dev/null 2>"$T/w" &
wait || true
grep -q 'NO OVERLAP' "$T/w" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the summary or the message failed: $(cat "$T/w" "$T/x")"
q "select public.email_catchup();" >/dev/null
[ "$(mails ae7@x),$(summaries ae7@x),$(q "select count(*) from public.notifications where user_id = '$E27' and email_wait")" = "1,0,0" ] \
  || fail "the person got a chat email and the summary at once: $(mails ae7@x) emails, $(summaries ae7@x) of them summaries"
q "delete from public.app_config where key in ('notify_url', 'notify_secret');" >/dev/null
echo "ok  the summary after quiet hours and a new chat message at the same moment: one email either way round, the other note waits or is left out (0080)"

# 27) an owner makes a waiting technician a manager at the moment a manager takes that technician off the team
T27=00000000-0000-0000-0000-000000000ae8; M27=00000000-0000-0000-0000-000000000ae9
q "insert into auth.users (id, email) values ('$T27', 'ae8@x'), ('$M27', 'ae9@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$T27', 'ae-eight', 'Ada Eight', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$T27', 'technician'), ('$CO18', '$M27', 'manager') on conflict do nothing; insert into public.company_invites (code, company_id, role, used_by, waiting) values ('race-twentyseven', '$CO18', 'manager', '$T27', true);" >/dev/null
[ "$(q "select count(*) from public.company_invites where code = 'race-twentyseven' and waiting")" = 1 ] || fail "could not write the invite for case 27"
rm -f "${T:?}"/*.pid
{ me a; as $OWN18; echo "begin; select public.answer_manager('race-twentyseven', true); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $M27; echo "select public.company_remove_member('$CO18', '$T27');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the removal did not wait for the owner's answer" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the owner's answer failed: $(cat "$T/w")"
grep -q 'not allowed' "$T/x" || fail "a manager removed the person the owner just made a manager: $(cat "$T/x")"
[ "$(q "select role from public.company_members where company_id = '$CO18' and profile_id = '$T27'")" = manager ] \
  || fail "the new manager is not on the team after case 27"
echo "ok  a manager removing a technician at the moment the owner makes them a manager waits, reads the new role and is refused (0078)"

# 28) an owner makes a waiting technician a manager at the moment the technician accepts another company's link
T28=00000000-0000-0000-0000-000000000aea
q "insert into auth.users (id, email) values ('$T28', 'aea@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$T28', 'ae-ten', 'Ada Eleven', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$T28', 'technician') on conflict do nothing; insert into public.company_invites (code, company_id, role, used_by, waiting) values ('race-twentyeight-m', '$CO18', 'manager', '$T28', true); insert into public.company_invites (code, company_id, role) values ('race-twentyeight', '$CO20', 'technician');" >/dev/null
[ "$(q "select count(*) from public.company_invites where code like 'race-twentyeight%'"),$(q "select role from public.company_members where company_id = '$CO18' and profile_id = '$T28'")" = "2,technician" ] || fail "could not write the technician and the invites for case 28"
rm -f "${T:?}"/*.pid
{ me a; as $OWN18; echo "begin; select public.answer_manager('race-twentyeight-m', true); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $T28; echo "select public.accept_invite('race-twentyeight', '$CO18');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the move did not wait for the owner's answer" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the owner's answer failed: $(cat "$T/w")"
grep -q 'invite other_office' "$T/x" || fail "the technician moved to another company at the moment the owner made them a manager here: $(cat "$T/x")"
[ "$(q "select string_agg(company_id || ' ' || role, ',' order by company_id) from public.company_members where profile_id = '$T28'"),$(q "select company_id from public.pros where id = '$T28'")" = "$CO18 manager,$CO18" ] \
  || fail "the new manager is not as expected after case 28: $(q "select string_agg(company_id || ' ' || role, ',') from public.company_members where profile_id = '$T28'")"
echo "ok  a technician accepting another company's link at the moment the owner makes them a manager: the move waits, reads the new role and is refused; the role stays (0078)"

# 29) the payment reminders run at the moment the 5-day self-confirm of finished jobs runs
T29=00000000-0000-0000-0000-000000000aeb; J29A=70000000-0000-0000-0000-000000000aeb; J29B=70000000-0000-0000-0000-000000000aec
I29A=50000000-0000-0000-0000-000000000aeb; I29B=50000000-0000-0000-0000-000000000aec
q "insert into auth.users (id, email) values ('$T29', 'aeb@x') on conflict do nothing;" >/dev/null
# two jobs done 6 days ago and not confirmed by the client; the second one is written first, so it is stored first and
# one plain update of both reaches it first
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$T29', 'ae-eleven', 'Ada Twelve', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$T29', 'technician') on conflict do nothing; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at, done_at) values ('$J29B', '$CL18', '$T29', '$CO18', 'faucet-replacement', 'done', 'office', 200, '29 Race St, San Mateo, CA 94401', now() - interval '7 days', now() - interval '6 days'), ('$J29A', '$CL18', '$T29', '$CO18', 'faucet-replacement', 'done', 'office', 200, '29 Race St, San Mateo, CA 94401', now() - interval '7 days' + interval '3 hours', now() - interval '6 days');" >/dev/null
q "insert into public.invoices (id, booking_id, created_by, items, status) values ('$I29A', '$J29A', '$T29', '[{\"kind\":\"labor\",\"description\":\"Race twenty-nine A\",\"qty\":1,\"price\":100}]', 'sent'), ('$I29B', '$J29B', '$T29', '[{\"kind\":\"labor\",\"description\":\"Race twenty-nine B\",\"qty\":1,\"price\":100}]', 'sent');" >/dev/null
q "set session_replication_role = replica; update public.invoices set issued_at = now() - interval '29 days' where id in ('$I29A', '$I29B');" >/dev/null
[ "$(q "select count(*) from public.invoices where id in ('$I29A', '$I29B') and status = 'sent' and reminders = 0"),$(q "select count(*) from public.bookings where id in ('$J29A', '$J29B') and status = 'done' and client_confirmed_at is null"),$(q "select string_agg(id::text, ' ' order by ctid) from public.bookings where id in ('$J29A', '$J29B')")" = "2,2,$J29B $J29A" ] \
  || fail "could not write the jobs and invoices for case 29"
rm -f "${T:?}"/*.pid
# A third session holds the first job a moment: the reminders (job by job in id order) queue on it, then the
# self-confirm runs.
{ me c; echo "begin; select 1 from public.bookings where id = '$J29A' for share; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/v" &
held c
{ me b; mid c; echo "select public.invoice_reminders();"; } | $P >/dev/null 2>"$T/x" &
waited c b "the reminders did not wait for the held job" "$T/x"
{ me a; mid c; echo "select public.auto_confirm_done();"; } | $P >/dev/null 2>"$T/w" &
wait || true
grep -q 'NO OVERLAP' "$T/x" "$T/w" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled a step as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the self-confirm failed: $(cat "$T/w")"
grep -q 'ERROR' "$T/x" && fail "the reminders failed: $(cat "$T/x")"
# the self-confirm left out the job held at that moment and confirmed the other one; both invoices got their reminder
[ "$(q "select string_agg((client_confirmed_at is not null)::text, ' ' order by id) from public.bookings where id in ('$J29A', '$J29B')"),$(q "select count(*) from public.invoices where id in ('$I29A', '$I29B') and reminders = 1")" = "false true,2" ] \
  || fail "the jobs or the reminders are not as expected after case 29: $(q "select string_agg(id || ' ' || coalesce(client_confirmed_at::text, '-'), ', ') from public.bookings where id in ('$J29A', '$J29B')")"
q "select public.auto_confirm_done();" >/dev/null
[ "$(q "select count(*) from public.bookings where id in ('$J29A', '$J29B') and client_confirmed_at is not null and auto_confirmed")" = 2 ] \
  || fail "the next self-confirm run did not confirm the job it left out"
echo "ok  the payment reminders at the moment the 5-day self-confirm runs: it leaves out the job held and goes in id order, no deadlock, the next run confirms the rest (0077, 0076)"

# 30) a client reports a problem while the 5-day self-confirm is confirming other jobs
CL30=00000000-0000-0000-0000-000000000b30; T30=00000000-0000-0000-0000-000000000b31; J30P=70000000-0000-0000-0000-000000000b0b
q "insert into auth.users (id, email) values ('$CL30', 'b30@x'), ('$T30', 'b31@x') on conflict do nothing;" >/dev/null
# no other job waits for the self-confirm (an earlier one is confirmed now)
q "select public.auto_confirm_done();" >/dev/null
# eleven jobs done 6 days ago and not confirmed by the client: the self-confirm takes the first ten together (a loop in
# the database reads ten rows at first) and the problem is reported on the eleventh
vals=""; for n in 1 2 3 4 5 6 7 8 9 a b; do
  vals="$vals${vals:+, }('70000000-0000-0000-0000-000000000b0$n', '$CL30', '$T30', '$CO18', 'faucet-replacement', 'done', 'office', 200, '30 Race St, San Mateo, CA 94401', now() - interval '7 days' + interval '$((16#$n)) hours', now() - interval '6 days')"
done
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status, company_id) values ('$T30', 'ae-thirty', 'Ari Thirty', 'plumbing', 'verified', 'none', '$CO18') on conflict do nothing; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$T30', 'technician') on conflict do nothing; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at, done_at) values $vals;" >/dev/null
[ "$(q "select count(*) || ' ' || max(id::text) from public.bookings b where b.status = 'done' and b.client_confirmed_at is null and b.done_at < now() - interval '5 days' and not exists (select 1 from public.problems p where p.booking_id = b.id and (p.status = 'open' or p.resolved_at > now() - interval '5 days'))")" = "11 $J30P" ] \
  || fail "could not write the jobs for case 30 (or other jobs wait for the self-confirm)"
rm -f "${T:?}"/*.pid
# A third session holds the log of job steps a moment: the self-confirm holds its first ten jobs and waits at the first
# one's log line, before it reads the eleventh.
{ me c; echo "begin; lock table public.booking_events in share mode; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/v" &
held c
{ me a; mid c; echo "select public.auto_confirm_done();"; } | $P >/dev/null 2>"$T/w" &
waited c a "the self-confirm did not wait for the held log" "$T/w"
# the client reports a problem on the eleventh job right then: it goes in at once (that job is not held yet)
{ mid c; as $CL30; echo "insert into public.problems (booking_id, reporter_id, kind, body) values ('$J30P', '$CL30', 'quality', 'The faucet leaks again.');"; } | $P >/dev/null 2>"$T/x"
grep -q 'NO OVERLAP' "$T/x" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/x" && fail "the problem report failed: $(cat "$T/x")"
[ "$(q "select count(*) from pg_stat_activity where pid = $(pid c) and state = 'active' and query like 'select pg_sleep(%'")" = 1 ] \
  || fail "the problem report went in only after the self-confirm went on, so this case tested nothing"
wait || true
grep -q 'NO OVERLAP' "$T/w" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the self-confirm failed: $(cat "$T/w")"
# the ten other jobs are confirmed; the one with the problem is not, and the client is not told it counts as complete
[ "$(q "select count(*) from public.bookings where client_id = '$CL30' and client_confirmed_at is not null and auto_confirmed"),$(q "select (client_confirmed_at is null)::text from public.bookings where id = '$J30P'"),$(q "select count(*) from public.notifications where user_id = '$CL30' and link = '/orders/$J30P' and body like '%now counts as complete%'")" = "10,true,0" ] \
  || fail "the self-confirm confirmed the job with the problem just reported: $(q "select coalesce(client_confirmed_at::text, '-') from public.bookings where id = '$J30P'")"
echo "ok  a problem reported while the 5-day self-confirm runs: the job is checked again once held and left as it is (0077)"

# 31) two of a client's low marks go public at the same moment (two pros rate the client at once)
# Three pros of this case only, each rated 5 stars by the same three other clients (so a 1-star mark is far below what
# others think, and nothing else in the database is weighed differently by this case's reviews).
CL31=00000000-0000-0000-0000-000000000b40
P31="00000000-0000-0000-0000-000000000b51 00000000-0000-0000-0000-000000000b52 00000000-0000-0000-0000-000000000b53"
O31="00000000-0000-0000-0000-000000000b61 00000000-0000-0000-0000-000000000b62 00000000-0000-0000-0000-000000000b63"
users="('$CL31', 'b40@x')"; pros=""; bks=""; revs=""; o=0
for u in $P31 $O31; do users="$users, ('$u', 'r31-${u: -3}@x')"; done
for pr in $P31; do pros="$pros${pros:+, }('$pr', 'race31-${pr: -3}', 'Race Pro ${pr: -3}', 'plumbing', 'verified', 'none')"; done
for oc in $O31; do o=$((o + 1)); n=0
  for pr in $P31; do n=$((n + 1)); id="00000000c0$o$n"
    bks="$bks${bks:+, }('70000000-0000-0000-0000-$id', '$oc', '$pr', 'faucet-replacement', 'done', 'client', now() - interval '20 days', now() - interval '19 days', now() - interval '20 days')"
    revs="$revs${revs:+, }('71000000-0000-0000-0000-$id', '70000000-0000-0000-0000-$id', '$oc', '$pr', 5, now() - interval '1 day')"
  done
done
set -- $P31; PA=$1; PB=$2; PC=$3
bks="$bks, ('70000000-0000-0000-0000-000000000b41', '$CL31', '$PA', 'faucet-replacement', 'done', 'client', now() - interval '9 days', now() - interval '8 days', now() - interval '9 days'),
 ('70000000-0000-0000-0000-000000000b42', '$CL31', '$PB', 'faucet-replacement', 'done', 'client', now() - interval '8 days', now() - interval '7 days', now() - interval '8 days'),
 ('70000000-0000-0000-0000-000000000b43', '$CL31', '$PC', 'faucet-replacement', 'done', 'client', now() - interval '7 days', now() - interval '6 days', now() - interval '7 days')"
q "insert into auth.users (id, email) values $users on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status) values $pros on conflict do nothing; insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at) values $bks;" >/dev/null
q "insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values $revs;" >/dev/null
# the client's praise for the first pro is public; the low marks for the other two wait for those pros to rate the client
q "insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values
 ('71000000-0000-0000-0000-000000000b41', '70000000-0000-0000-0000-000000000b41', '$CL31', '$PA', 5, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-000000000b42', '70000000-0000-0000-0000-000000000b42', '$CL31', '$PB', 1, now() + interval '14 days'),
 ('71000000-0000-0000-0000-000000000b43', '70000000-0000-0000-0000-000000000b43', '$CL31', '$PC', 1, now() + interval '14 days');" >/dev/null
[ "$(q "select count(*) filter (where publish_at <= now()) || ' ' || count(*) filter (where weight = 1) from public.reviews where client_id = '$CL31'")" = "1 3" ] \
  || fail "could not write the reviews for case 31"
rm -f "${T:?}"/*.pid
# The second pro's rating makes one low mark public and holds it open a moment; the third pro's rating waits for it (each takes the client's account first, 0109), so its
# weighing sees both. (Before 0109 each weighing missed the other mark, and only the upkeep saw the pattern.)
{ me c; as $PB; echo "begin; insert into public.client_ratings (booking_id, pro_id, client_id, agreements, access, payment) values ('70000000-0000-0000-0000-000000000b42', '$PB', '$CL31', 2, 2, 2); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/v" &
held c
{ me d; mid c; as $PC; echo "insert into public.client_ratings (booking_id, pro_id, client_id, agreements, access, payment) values ('70000000-0000-0000-0000-000000000b43', '$PC', '$CL31', 2, 2, 2);"; } | $P >/dev/null 2>"$T/x" &
waited c d "the third pro's rating did not wait for the second's:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/v" "$T/x" && fail "one of the two ratings failed: $(cat "$T/v" "$T/x")"
all31() { q "select count(*) filter (where publish_at <= now() and public_noted) || ' ' || count(*) filter (where weight = 0 and weight_reason = 'competitor') from public.reviews where client_id = '$CL31'"; }
[ "$(all31)" = "3 3" ] || fail "the two low marks were not weighed together: $(q "select string_agg(overall || ':' || weight || ':' || coalesce(weight_reason, '-'), ' ') from public.reviews where client_id = '$CL31'")"
# A weighing that missed a mark all the same: the review upkeep (every 15 minutes) weighs the client again with everything in view
q "set session_replication_role = replica; update public.reviews set weight = 1, weight_reason = null where client_id = '$CL31';" >/dev/null
q "select public.review_upkeep();" >/dev/null
[ "$(all31)" = "3 3" ] || fail "the review upkeep did not weigh the client again: $(q "select string_agg(overall || ':' || weight || ':' || coalesce(weight_reason, '-'), ' ') from public.reviews where client_id = '$CL31'")"
echo "ok  two of a client's low marks that go public at the same moment: the second waits and the pattern is seen; a weighing that missed one is made good by the upkeep (0077, 0109)"

# 32) the review upkeep runs while someone holds one of a client's reviews
# Three pros of these cases only; three other clients rate each of them 5 stars, a fourth one rates the second pro too.
CL32=00000000-0000-0000-0000-000000000e40
P32="00000000-0000-0000-0000-000000000e51 00000000-0000-0000-0000-000000000e52 00000000-0000-0000-0000-000000000e53"
O32="00000000-0000-0000-0000-000000000e61 00000000-0000-0000-0000-000000000e62 00000000-0000-0000-0000-000000000e63 00000000-0000-0000-0000-000000000e64"
users="('$CL32', 'e40@x')"; pros=""; bks=""; revs=""; o=0
for u in $P32 $O32; do users="$users, ('$u', 'r32-${u: -3}@x')"; done
for pr in $P32; do pros="$pros${pros:+, }('$pr', 'race32-${pr: -3}', 'Race Pro ${pr: -3}', 'plumbing', 'verified', 'none')"; done
for oc in $O32; do o=$((o + 1)); n=0
  for pr in $P32; do n=$((n + 1)); [ $o = 4 ] && [ $n != 2 ] && continue; id="00000000e1$o$n"
    bks="$bks${bks:+, }('70000000-0000-0000-0000-$id', '$oc', '$pr', 'faucet-replacement', 'done', 'client', now() - interval '20 days', now() - interval '19 days', now() - interval '20 days')"
    revs="$revs${revs:+, }('71000000-0000-0000-0000-$id', '70000000-0000-0000-0000-$id', '$oc', '$pr', 5, now() - interval '1 day')"
  done
done
set -- $P32; PA=$1; PB=$2; PC=$3
bks="$bks, ('70000000-0000-0000-0000-000000000e41', '$CL32', '$PA', 'faucet-replacement', 'done', 'client', now() - interval '9 days', now() - interval '8 days', now() - interval '9 days'),
 ('70000000-0000-0000-0000-000000000e42', '$CL32', '$PB', 'faucet-replacement', 'done', 'client', now() - interval '8 days', now() - interval '7 days', now() - interval '8 days'),
 ('70000000-0000-0000-0000-000000000e43', '$CL32', '$PC', 'faucet-replacement', 'done', 'client', now() - interval '7 days', now() - interval '6 days', now() - interval '7 days')"
q "insert into auth.users (id, email) values $users on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status) values $pros on conflict do nothing; insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at) values $bks;" >/dev/null
q "insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values $revs;" >/dev/null
# the client praised the first pro and marked the other two low, all public a minute ago: "competitor"
q "insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values
 ('71000000-0000-0000-0000-000000000e41', '70000000-0000-0000-0000-000000000e41', '$CL32', '$PA', 5, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-000000000e42', '70000000-0000-0000-0000-000000000e42', '$CL32', '$PB', 1, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-000000000e43', '70000000-0000-0000-0000-000000000e43', '$CL32', '$PC', 1, now() - interval '1 minute');" >/dev/null
[ "$(q "select count(*) from public.reviews where client_id = '$CL32' and weight = 0 and weight_reason = 'competitor'")" = 3 ] \
  || fail "could not write the reviews for case 32: $(q "select string_agg(overall || ':' || weight || ':' || coalesce(weight_reason, '-'), ' ') from public.reviews where client_id = '$CL32'")"
# what a weighing that missed something leaves (full weight), stamped as just changed: the upkeep has to weigh the client
q "set session_replication_role = replica; update public.reviews set weight = 1, weight_reason = null, needs_review = false, changed_at = now() where client_id = '$CL32';" >/dev/null
rm -f "${T:?}"/*.pid
# A session holds one of the client's reviews a moment (as a person saving it does); the upkeep runs meanwhile.
{ me c; echo "begin; select 1 from public.reviews where id = '71000000-0000-0000-0000-000000000e42' for update; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/v" &
held c
{ mid c; echo "select public.review_upkeep();"; } | $P >/dev/null 2>"$T/x"
grep -q 'NO OVERLAP' "$T/x" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/x" && fail "the review upkeep failed: $(cat "$T/x")"
[ "$(q "select count(*) from pg_stat_activity where pid = $(pid c) and state = 'active' and query like 'select pg_sleep(%'")" = 1 ] \
  || fail "the review upkeep waited for the review the other session holds (the two could wait for each other in a circle)"
[ "$(q "select count(*) from public.reviews where client_id = '$CL32' and weight = 1")" = 3 ] \
  || fail "the review upkeep changed the client whose review is held: $(q "select string_agg(overall || ':' || weight || ':' || coalesce(weight_reason, '-'), ' ') from public.reviews where client_id = '$CL32'")"
wait || true
grep -q 'ERROR' "$T/v" && fail "the session holding the review failed: $(cat "$T/v")"
# The client is on the list of clients left for later, and the next run weighs them, also when the change is older than
# the upkeep's half hour by then (as after two runs in a row that left them out) (Codex Part 6 review 13).
[ "$(q "select count(*) > 0 from public.review_weigh_due where client_id = '$CL32'")" = t ] \
  || fail "the client left out is not on the list for the next run"
q "set session_replication_role = replica; update public.reviews set changed_at = now() - interval '1 hour' where pro_id in ('$PA', '$PB', '$PC');" >/dev/null
q "select public.review_upkeep();" >/dev/null
[ "$(q "select count(*) from public.reviews where client_id = '$CL32' and weight = 0 and weight_reason = 'competitor'")" = 3 ] \
  || fail "the next review upkeep did not weigh the client: $(q "select string_agg(overall || ':' || weight || ':' || coalesce(weight_reason, '-'), ' ') from public.reviews where client_id = '$CL32'")"
[ "$(q "select count(*) from public.review_weigh_due where client_id = '$CL32'")" = 0 ] || fail "the client weighed is still on the list"
echo "ok  the review upkeep never waits for a review someone holds: the client is left for the next run, which weighs them (0077)"

# 33) two reviews of one pro hidden at the same moment
# Everything of case 32 happened an hour ago now (nothing in the upkeep's half hour); the client is "competitor", with
# four other clients' 5 stars for the second pro.
q "set session_replication_role = replica; update public.reviews set publish_at = publish_at - interval '1 hour', changed_at = now() - interval '1 hour' where pro_id in ('$PA', '$PB', '$PC');" >/dev/null
[ "$(q "select count(*) from public.reviews where client_id = '$CL32' and weight = 0 and weight_reason = 'competitor'"),$(q "select count(*) from public.reviews where pro_id = '$PB' and client_id <> '$CL32' and not hidden and weight > 0")" = "3,4" ] \
  || fail "could not prepare case 33"
rm -f "${T:?}"/*.pid
{ me c; echo "begin; update public.reviews set hidden = true where id = '71000000-0000-0000-0000-00000000e112'; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/v" &
held c
{ mid c; echo "update public.reviews set hidden = true where id = '71000000-0000-0000-0000-00000000e122';"; } | $P >/dev/null 2>"$T/x"
grep -q 'NO OVERLAP' "$T/x" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/x" && fail "the second hide failed: $(cat "$T/x")"
[ "$(q "select count(*) from pg_stat_activity where pid = $(pid c) and state = 'active' and query like 'select pg_sleep(%'")" = 1 ] \
  || fail "the second hide went in only after the first was saved, so this case tested nothing"
wait || true
grep -q 'ERROR' "$T/v" && fail "the first hide failed: $(cat "$T/v")"
# both hidden; each weighing saw the other 5 stars still there, so the client is still "competitor" (the race happened)
[ "$(q "select count(*) from public.reviews where pro_id = '$PB' and client_id <> '$CL32' and not hidden"),$(q "select count(*) from public.reviews where client_id = '$CL32' and weight = 0 and weight_reason = 'competitor'")" = "2,3" ] \
  || fail "the two hides did not leave the race this case is about: $(q "select string_agg(overall || ':' || weight || ':' || coalesce(weight_reason, '-'), ' ') from public.reviews where client_id = '$CL32'")"
# the review upkeep weighs again every client the two hides concern: two other marks are not enough to compare
q "select public.review_upkeep();" >/dev/null
[ "$(q "select count(*) from public.reviews where client_id = '$CL32' and weight = 1 and weight_reason is null")" = 3 ] \
  || fail "the review upkeep did not weigh the client again after the two hides: $(q "select string_agg(overall || ':' || weight || ':' || coalesce(weight_reason, '-'), ' ') from public.reviews where client_id = '$CL32'")"
echo "ok  two reviews of one pro hidden at the same moment: the review upkeep weighs the client again (0077)"

# 34) two admins hide two of one client's low marks at the same moment
# Three pros of this case only, each rated 5 stars by three other clients; the client praised the first pro and marked
# the other two low, all public: "competitor".
CL34=00000000-0000-0000-0000-000000000e70
P34="00000000-0000-0000-0000-000000000e81 00000000-0000-0000-0000-000000000e82 00000000-0000-0000-0000-000000000e83"
O34="00000000-0000-0000-0000-000000000e91 00000000-0000-0000-0000-000000000e92 00000000-0000-0000-0000-000000000e93"
users="('$CL34', 'e70@x')"; pros=""; bks=""; revs=""; o=0
for u in $P34 $O34; do users="$users, ('$u', 'r34-${u: -3}@x')"; done
for pr in $P34; do pros="$pros${pros:+, }('$pr', 'race34-${pr: -3}', 'Race Pro ${pr: -3}', 'plumbing', 'verified', 'none')"; done
for oc in $O34; do o=$((o + 1)); n=0
  for pr in $P34; do n=$((n + 1)); id="00000000e3$o$n"
    bks="$bks${bks:+, }('70000000-0000-0000-0000-$id', '$oc', '$pr', 'faucet-replacement', 'done', 'client', now() - interval '20 days', now() - interval '19 days', now() - interval '20 days')"
    revs="$revs${revs:+, }('71000000-0000-0000-0000-$id', '70000000-0000-0000-0000-$id', '$oc', '$pr', 5, now() - interval '1 day')"
  done
done
set -- $P34; PA=$1; PB=$2; PC=$3
bks="$bks, ('70000000-0000-0000-0000-000000000e71', '$CL34', '$PA', 'faucet-replacement', 'done', 'client', now() - interval '9 days', now() - interval '8 days', now() - interval '9 days'),
 ('70000000-0000-0000-0000-000000000e72', '$CL34', '$PB', 'faucet-replacement', 'done', 'client', now() - interval '8 days', now() - interval '7 days', now() - interval '8 days'),
 ('70000000-0000-0000-0000-000000000e73', '$CL34', '$PC', 'faucet-replacement', 'done', 'client', now() - interval '7 days', now() - interval '6 days', now() - interval '7 days')"
q "insert into auth.users (id, email) values $users on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status) values $pros on conflict do nothing; insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at) values $bks;" >/dev/null
q "insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values $revs;" >/dev/null
q "insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values
 ('71000000-0000-0000-0000-000000000e71', '70000000-0000-0000-0000-000000000e71', '$CL34', '$PA', 5, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-000000000e72', '70000000-0000-0000-0000-000000000e72', '$CL34', '$PB', 1, now() - interval '1 minute'),
 ('71000000-0000-0000-0000-000000000e73', '70000000-0000-0000-0000-000000000e73', '$CL34', '$PC', 1, now() - interval '1 minute');" >/dev/null
[ "$(q "select count(*) from public.reviews where client_id = '$CL34' and weight = 0 and weight_reason = 'competitor'")" = 3 ] \
  || fail "could not write the reviews for case 34: $(q "select string_agg(overall || ':' || weight || ':' || coalesce(weight_reason, '-'), ' ') from public.reviews where client_id = '$CL34'")"
rm -f "${T:?}"/*.pid
# The first admin's hide of the second pro's low mark holds that review (it is being saved) and goes in a moment later;
# the second admin hides the third pro's low mark meanwhile and holds it while the first hide goes in. With one of the
# two low marks gone each weighing gives the client's other reviews their full weight back, one of them the review the
# other admin holds.
{ me c; echo "begin; select 1 from public.reviews where id = '71000000-0000-0000-0000-000000000e72' for update; select pg_sleep(2); update public.reviews set hidden = true where id = '71000000-0000-0000-0000-000000000e72'; commit;"; } | $P >/dev/null 2>"$T/v" &
held c
{ mid c; echo "begin; update public.reviews set hidden = true where id = '71000000-0000-0000-0000-000000000e73'; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/x"
grep -q 'NO OVERLAP' "$T/x" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
wait || true
grep -q 'ERROR' "$T/x" && fail "the second admin's hide failed: $(cat "$T/x")"
grep -q 'ERROR' "$T/v" && fail "the first admin's hide failed: $(cat "$T/v")"
[ "$(q "select count(*) from public.reviews where client_id = '$CL34' and hidden")" = 2 ] || fail "the two hides did not both go through"
# the weighing met the review the other admin held: the client was left for the review upkeep (the race happened)
[ "$(q "select count(*) > 0 from public.review_weigh_due where client_id = '$CL34'")" = t ] \
  || fail "the two hides did not meet (each weighing found the other admin's review free), so this case tested nothing"
q "select public.review_upkeep();" >/dev/null
[ "$(q "select count(*) from public.reviews where client_id = '$CL34' and not hidden and weight = 1 and weight_reason is null"),$(q "select count(*) from public.review_weigh_due where client_id = '$CL34'")" = "1,0" ] \
  || fail "the review upkeep did not weigh the client after the two hides: $(q "select string_agg(overall || ':' || weight || ':' || coalesce(weight_reason, '-') || ':' || hidden, ' ') from public.reviews where client_id = '$CL34'")"
echo "ok  two admins hide two of one client's low marks at the same moment: both go through, the review upkeep weighs the client (0077)"

# 35) a note about a job comes while the summary after quiet hours goes to the same person
E35=00000000-0000-0000-0000-000000000af5; L35=/orders/70000000-0000-0000-0000-000000000af5
q "insert into auth.users (id, email) values ('$E35', 'af5@x') on conflict do nothing;" >/dev/null
q "update public.profiles set email_notify = true, quiet_from = null, quiet_to = null where id = '$E35';" >/dev/null
q "insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret') on conflict (key) do update set value = excluded.value;" >/dev/null
# the confirmation came in the quiet hours and waits for the summary
q "set session_replication_role = replica; insert into public.notifications (user_id, body, link, email_wait, created_at) values ('$E35', 'Your visit is confirmed for Friday at 9:00 AM.', '$L35', true, now() - interval '20 minutes');" >/dev/null
rm -f "${T:?}"/*.pid
# the summary holds its run open a moment while the visit is cancelled
{ me a; echo "begin; select public.email_catchup(); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; echo "select public.notify('$E35', 'Your visit was cancelled.', '$L35');"; } | $P >/dev/null 2>"$T/x" &
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the summary or the cancellation failed: $(cat "$T/w" "$T/x")"
[ "$(mails af5@x),$(q "select count(*) from public.notifications where user_id = '$E35' and body = 'Your visit was cancelled.' and email_wait and email_req is null")" = "1,1" ] \
  || fail "the cancellation went out while the summary with the confirmation was on its way: $(mails af5@x) emails"
# the next run sends it, after the confirmation
q "select public.email_catchup();" >/dev/null
[ "$(mails af5@x),$(q "select body->'items'->-1->>'body' from net.test_mail where body->>'to' = 'af5@x' order by id desc limit 1")" = "2,Your visit was cancelled." ] \
  || fail "the cancellation did not follow in the next summary: $(mails af5@x) emails"
q "delete from public.app_config where key in ('notify_url', 'notify_secret');" >/dev/null
echo "ok  a note about a job while the summary after quiet hours goes to the same person: it waits for the next summary, never before the older note (0080)"

# 36) a pro reports a review at the moment the admin hides it
CL36=00000000-0000-0000-0000-000000000e75; ADM=00000000-0000-0000-0000-0000000000ad
R36A=71000000-0000-0000-0000-000000000e76; R36B=71000000-0000-0000-0000-000000000e77
q "insert into auth.users (id, email) values ('$CL36', 'e75@x') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, client_confirmed_at, done_at) values
 ('70000000-0000-0000-0000-000000000e76', '$CL36', '$PA', 'faucet-replacement', 'done', 'client', now() - interval '9 days', now() - interval '8 days', now() - interval '9 days'),
 ('70000000-0000-0000-0000-000000000e77', '$CL36', '$PA', 'faucet-replacement', 'done', 'client', now() - interval '8 days', now() - interval '7 days', now() - interval '8 days');" >/dev/null
q "insert into public.reviews (id, booking_id, client_id, pro_id, overall, publish_at) values
 ('$R36A', '70000000-0000-0000-0000-000000000e76', '$CL36', '$PA', 2, now() - interval '1 minute'),
 ('$R36B', '70000000-0000-0000-0000-000000000e77', '$CL36', '$PA', 2, now() - interval '1 minute');" >/dev/null
# (both stand in the admin's list of odd patterns: a review nobody has asked about is not hidden from there, 0112)
q "set session_replication_role = replica; update public.reviews set needs_review = true where id in ('$R36A', '$R36B');" >/dev/null
rm -f "${T:?}"/*.pid
# the admin hides the first review and holds the step open; the pro reports it meanwhile
{ me a; as "$ADM"; echo "begin; select public.admin_review_hide('$R36A', why => 'abuse'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$PA"; echo "insert into public.review_reports (review_id, reporter_id, reason) values ('$R36A', '$PA', 'abuse');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the report did not wait for the hide:" "$T/x"
wait || true
grep -q 'ERROR' "$T/w" && fail "the hide failed: $(cat "$T/w")"
grep -q 'review hidden' "$T/x" || fail "the report sent while the review was being hidden was not refused: $(cat "$T/x")"
[ "$(q "select count(*) from public.review_reports where review_id = '$R36A' and status = 'open'")" = 0 ] \
  || fail "the hidden review is back in the admin's queue of reports"
rm -f "${T:?}"/*.pid
# the pro reports the second review and holds the step open; the admin hides it meanwhile
{ me c; as "$PA"; echo "begin; insert into public.review_reports (review_id, reporter_id, reason) values ('$R36B', '$PA', 'abuse'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/v" &
held c
{ me d; mid c; as "$ADM"; echo "select public.admin_review_hide('$R36B', why => 'abuse');"; } | $P >/dev/null 2>"$T/y" &
waited c d "the hide did not wait for the report:" "$T/y"
wait || true
grep -q 'ERROR' "$T/v" "$T/y" && fail "the report or the hide failed: $(cat "$T/v" "$T/y")"
[ "$(q "select hidden from public.reviews where id = '$R36B'"),$(q "select string_agg(status, ',') from public.review_reports where review_id = '$R36B'")" = "t,upheld" ] \
  || fail "the hide that came while the report was being sent did not close it: $(q "select string_agg(status, ',') from public.review_reports where review_id = '$R36B'")"
echo "ok  a pro reports a review at the moment the admin hides it: the report waits and is refused, or the hide waits and closes it (0077)"

# 37) a person marks their notes read at the moment the upkeep sends them a failed email again and their summary
E37=00000000-0000-0000-0000-000000000af7; L37=/orders/70000000-0000-0000-0000-000000000af7; M37=/messages/40000000-0000-0000-0000-000000000af7
q "insert into auth.users (id, email) values ('$E37', 'af7@x') on conflict do nothing;" >/dev/null
q "update public.profiles set email_notify = true, quiet_from = null, quiet_to = null where id = '$E37';" >/dev/null
q "set session_replication_role = replica; insert into public.conversations (id, client_id, pro_id) values ('${M37#/messages/}', '$E37', '$MIKE') on conflict do nothing;" >/dev/null
q "insert into public.app_config (key, value) values ('notify_url', 'http://site.test/api/notify'), ('notify_secret', 'test-secret') on conflict (key) do update set value = excluded.value;" >/dev/null
# a chat message that waited for the summary, and a confirmation whose email the site answered with an error
q "set session_replication_role = replica; insert into public.notifications (user_id, body, link, email_wait, created_at) values ('$E37', 'You have a new message.', '$M37', true, now() - interval '20 minutes');" >/dev/null
q "select public.notify('$E37', 'Your visit is confirmed for Thursday at 9:00 AM.', '$L37');" >/dev/null
q "insert into net._http_response (id, status_code) select email_req, 502 from public.notifications where user_id = '$E37' and email_req is not null;" >/dev/null
A37=$(q "select id from public.notifications where user_id = '$E37' and email_wait")
B37=$(q "select id from public.notifications where user_id = '$E37' and email_req is not null")
[ -n "$A37" ] && [ -n "$B37" ] && [ "$(q "select count(*) from net.test_mail where body->>'to' = 'af7@x'")" = 1 ] || fail "could not write the notes for case 37"
rm -f "${T:?}"/*.pid
# the person marks their notes read one by one, as one update over all of them does: the waiting message first, the
# confirmation a moment later; the upkeep runs in between
{ me r; as "$E37"; echo "begin; update public.notifications set read_at = now() where id = $A37; select pg_sleep(3); update public.notifications set read_at = now() where id = $B37; commit;"; } | $P >/dev/null 2>"$T/x" &
held r
{ me a; mid r; echo "select public.email_catchup();"; } | $P >/dev/null 2>"$T/w" &
wait || true
grep -q 'NO OVERLAP' "$T/w" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the upkeep and the person marking their notes read blocked each other: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the upkeep or the read marks failed: $(cat "$T/w" "$T/x")"
# the upkeep sent the confirmation again and left the message the person was reading; both are read now
[ "$(q "select count(*) from net.test_mail where body->>'to' = 'af7@x'"),$(q "select count(*) from net.test_mail where body->>'to' = 'af7@x' and body->'ids' = '[$B37]'::jsonb"),$(q "select count(*) from public.notifications where user_id = '$E37' and read_at is not null")" = "2,2,2" ] \
  || fail "the upkeep did not send the confirmation again on its own, or a read mark was lost: $(q "select count(*) from net.test_mail where body->>'to' = 'af7@x'") emails"
q "delete from public.app_config where key in ('notify_url', 'notify_secret');" >/dev/null
echo "ok  a person marks their notes read while the upkeep sends them an email again: the upkeep leaves the note they hold, neither blocks the other (0080)"

# 38) a manager is taken off the team at the moment they mark their notes read
E38=00000000-0000-0000-0000-000000000af8
q "insert into auth.users (id, email) values ('$E38', 'af8@x') on conflict do nothing;" >/dev/null
# the manager (again) and two notes that went in one email ($3): their own visit's ($1, which stays) and the office's
# news ($2, which goes once they leave), written in that order, so the visit's note lies first in the table
notes38() { q "set session_replication_role = replica; insert into public.company_members (company_id, profile_id, role) values ('$CO18', '$E38', 'manager') on conflict do nothing;
 insert into public.notifications (id, user_id, body, link, company_id, emailed, email_req, email_at, email_first, email_tries) overriding system value values
 ($1, '$E38', 'Your visit is confirmed for Friday at 8:00 AM.', '/orders/70000000-0000-0000-0000-000000000af8', null, true, $3, now(), now(), 1),
 ($2, '$E38', 'New request for your office.', '/business', '$CO18', true, $3, now(), now(), 1);" >/dev/null; }
# no deadlock, no error; the manager left, the office's news ($3) is gone, the visit's note ($2) is read and cut
left38() {
  grep -qi 'deadlock' "$T/w" "$T/x" && fail "the removal and the marking blocked each other ($1): $(cat "$T/w" "$T/x")"
  grep -q 'ERROR' "$T/w" "$T/x" && fail "the removal or the marking failed ($1): $(cat "$T/w" "$T/x")"
  [ "$(q "select count(*) from public.company_members where profile_id = '$E38'"),$(q "select count(*) from public.notifications where id = $3"),$(q "select (read_at is not null)::text || ',' || email_cut::text from public.notifications where id = $2")" = "0,0,true,true" ] \
    || fail "the manager is still on the team, the office's news stayed, or their visit's note is unread or may be emailed again alone ($1)"
}
remove38() { echo "delete from public.company_members where company_id = '$CO18' and profile_id = '$E38';"; }
notes38 9000000038001 9000000038002 938001
rm -f "${T:?}"/*.pid
# the marking holds its step open; the owner takes the manager off the team meanwhile
{ me r; as "$E38"; echo "begin; select public.mark_notes_read(); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/x" &
held r
{ me a; mid r; remove38; } | $P >/dev/null 2>"$T/w" &
waited r a "the removal did not wait for the marking:" "$T/w"
wait || true
grep -q 'NO OVERLAP' "$T/w" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
left38 "the marking first" 9000000038001 9000000038002
# a third session holds the office's news; the removal queues on it, then the marking (the visit's note lies first)
for k in 1 2 3 4 5; do
  notes38 90000000381${k}1 90000000381${k}2 $((938100 + k))
  [ "$(q "select (select ctid from public.notifications where id = 90000000381${k}1) < (select ctid from public.notifications where id = 90000000381${k}2)")" = t ] && break
  q "set session_replication_role = replica; delete from public.notifications where id in (90000000381${k}1, 90000000381${k}2);" >/dev/null
  [ $k = 5 ] && fail "could not write the notes for case 38 in the order needed"
done
V38=90000000381${k}1; O38=90000000381${k}2
rm -f "${T:?}"/*.pid
{ me h; echo "begin; select id from public.notifications where id = $O38 for update; select pg_sleep(4); commit;"; } | $P >/dev/null 2>"$T/v" &
held h
{ me a; mid h; remove38; } | $P >/dev/null 2>"$T/w" &
waited h a "the removal did not wait for the note held:" "$T/w"
{ me r; mid h; as "$E38"; echo "select public.mark_notes_read();"; } | $P >/dev/null 2>"$T/x" &
waited a r "the marking did not wait for the removal:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/w" "$T/x" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/v" && fail "the session holding the note failed: $(cat "$T/v")"
left38 "a note held meanwhile" "$V38" "$O38"
# a note of a smaller number is stored while the removal waits for the office's news held, then the marking starts:
# the session writing it waits at a gate (a lock a fourth session holds) and is let through only once the removal
# waits, so the removal surely started without that note (Codex Part 6 review 23)
notes38 9000000038023 9000000038022 938201
rm -f "${T:?}"/*.pid
{ me g; echo "select pg_advisory_lock(938300); select pg_sleep(20);"; } | $P >/dev/null 2>"$T/g" &
held g
{ me i; echo "set session_replication_role = replica; begin; insert into public.notifications (id, user_id, body, link, company_id) overriding system value values (9000000038021, '$E38', 'Another request for your office.', '/business', '$CO18'); select pg_advisory_xact_lock(938300); commit;"; } | $P >/dev/null 2>"$T/u" &
waited g i "the note being written did not wait at the gate:" "$T/u"
{ me h; echo "begin; select id from public.notifications where id = 9000000038022 for update; select pg_sleep(7); commit;"; } | $P >/dev/null 2>"$T/v" &
held h
{ me a; mid h; remove38; } | $P >/dev/null 2>"$T/w" &
waited h a "the removal did not wait for the note held:" "$T/w"
[ "$(q "select count(*) from public.notifications where id = 9000000038021"),$(q "select count(*) from pg_stat_activity where pid = $(pid i) and wait_event = 'advisory'")" = "0,1" ] \
  || fail "the note written meanwhile was stored before the removal started, so case 38 tested nothing (machine too slow?)"
q "select pg_terminate_backend($(pid g))" >/dev/null
for _ in $(seq 1 100); do [ "$(q "select count(*) from public.notifications where id = 9000000038021")" = 1 ] && break; sleep 0.05; done
[ "$(q "select count(*) from public.notifications where id = 9000000038021")" = 1 ] || fail "the note written meanwhile was not stored in time for case 38: $(cat "$T/u")"
{ me r; mid h; as "$E38"; echo "select public.mark_notes_read();"; } | $P >/dev/null 2>"$T/x" &
waited a r "the marking did not wait for the removal:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/w" "$T/x" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/u" "$T/v" && fail "the session writing or holding a note failed: $(cat "$T/u" "$T/v")"
left38 "a note written meanwhile" 9000000038023 9000000038022
echo "ok  a manager taken off the team while marking their notes read: the two go one at a time, neither blocks the other (0080)"

# 39) the same quote sent twice at the same moment (the same send key)
K39=39393939-0000-4000-8000-000000000039
sq39() { echo "select public.send_quote('$CV', 'Second job', '[{\"kind\":\"labor\",\"label\":\"Labor\",\"amount\":150}]', separate => true, submit_key => '$K39');"; }
rm -f "${T:?}"/*.pid
{ me a; as $MIKE; echo "begin;"; sq39; echo "select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $MIKE; sq39; } | $P >"$T/y" 2>"$T/x" &
waited a b "the second send did not wait for the first one:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "a send failed: $(cat "$T/w" "$T/x")"
[ "$(q "select count(*) from public.quotes where submit_key = '$K39'")" = 1 ] || fail "the same send made two quotes"
[ "$(tail -1 "$T/y")" = "$(q "select id from public.quotes where submit_key = '$K39'")" ] || fail "the second send did not get back the first one's quote: $(cat "$T/y")"
echo "ok  the same quote sent twice at the same moment (a page reloaded or a second tab, the same key): the second waits and gets back the first one's quote, one quote (0078)"

# 40) a client cancels a request at the moment its pro declines it with a few words
rm -f "${T:?}"/*.pid
{ as $UC; book $UC $MIKE "$(at 12 16)"; } | $P >/dev/null
B=$(q "select id from public.bookings where client_id = '$UC' and pro_id = '$MIKE' and starts_at = $(at 12 16)")
[ -n "$B" ] || fail "could not make the request for case 40"
N40=$(q "select count(*) from public.messages where conversation_id = '$CV'")
{ me a; as $UC; echo "begin; select public.set_booking_status('$B', 'cancelled'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $MIKE; echo "select coalesce(public.decline_with_note('$B', null, 'Sorry, I am booked that day.')::text, 'no words');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the decline did not wait for the client's cancel:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the cancel or the decline failed: $(cat "$T/w" "$T/x")"
[ "$(q "select status from public.bookings where id = '$B'")" = cancelled ] || fail "the request is not cancelled"
[ "$(tail -1 "$T/y")" = 'no words' ] || fail "the decline said it sent the words: $(cat "$T/y")"
[ "$(q "select count(*) from public.messages where conversation_id = '$CV'")" = "$N40" ] || fail "the pro's words went to the client who had cancelled the request"
echo "ok  a client cancels a request at the moment its pro declines it with words: the decline waits, finds it closed and sends no words (0084)"

# 41) a pro declines a request in one tab and declines it with words in another at the same moment
# (Mike works on his own from here: a company's technician does not decline the company's requests, its office does, 0088)
q "set session_replication_role = replica; delete from public.company_members where profile_id = '$MIKE'; update public.pros set company_id = null where id = '$MIKE';" >/dev/null
rm -f "${T:?}"/*.pid
{ as $UC; book $UC $MIKE "$(at 12 18)"; } | $P >/dev/null
B=$(q "select id from public.bookings where client_id = '$UC' and pro_id = '$MIKE' and starts_at = $(at 12 18)")
[ -n "$B" ] || fail "could not make the request for case 41"
N41=$(q "select count(*) from public.messages where conversation_id = '$CV'")
{ me a; as $MIKE; echo "begin; select public.set_booking_status('$B', 'cancelled'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $MIKE; echo "select coalesce(public.decline_with_note('$B', null, 'Sorry, I am booked that day.')::text, 'no words');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the decline with words did not wait for the other decline:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "a decline failed: $(cat "$T/w" "$T/x")"
[ "$(q "select status from public.bookings where id = '$B'")" = cancelled ] || fail "the request is not cancelled"
[ "$(tail -1 "$T/y")" = 'no words' ] || fail "the second decline said it sent the words: $(cat "$T/y")"
[ "$(q "select count(*) from public.messages where conversation_id = '$CV'")" = "$N41" ] || fail "words went with a decline the call did not make"
echo "ok  a pro declines a request in two tabs at the same moment, once with words: the second waits, finds it closed and sends no words (0084)"

# 42) the office gives a visit to another technician (the client asked for one) at the moment another office user keeps
# the technician: keeping waits for the change and finds the ask settled, so the client never hears both "kept your
# technician" and "your technician changed"; the other way round, the change waits and, with no ask open any more, it is
# a proposal the client answers (0088)
rm -f "${T:?}"/*.pid
q "set session_replication_role = replica; insert into public.company_members (company_id, profile_id, role) values ('$CO', '$TECH', 'technician'), ('$CO', '$TECH2', 'technician') on conflict do nothing; update public.pros set company_id = '$CO', status = 'verified' where id in ('$TECH', '$TECH2');" >/dev/null
B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UC', '$TECH', '$CO', 'faucet-replacement', 'confirmed', 'client', 350, '42 Race St, San Mateo, CA 94401', $(at 14 10)) returning id;")
[ -n "$B" ] || fail "could not make the visit for case 42"
R=$(q "set session_replication_role = replica; insert into public.office_requests (booking_id, company_id, kind, author_id, note) values ('$B', '$CO', 'other_tech', '$UC', '') returning id;")
{ me a; as $OWNER; echo "begin; select public.office_assign('$B', '$TECH2', null, $(at 14 10), '$TECH'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $OWNER; echo "select public.close_office_request('$R');"; } | $P >/dev/null 2>"$T/x" &
waited a b "keeping the technician did not wait for the change:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the change or keeping failed: $(cat "$T/w" "$T/x")"
[ "$(q "select pro_id from public.bookings where id = '$B'")" = "$TECH2" ] || fail "the visit did not go to the other technician"
[ "$(q "select count(*) from public.notifications where user_id = '$UC' and body like '%kept your technician%' and created_at > now() - interval '2 minutes'")" = 0 ] \
  || fail "the client heard \"kept your technician\" after the office changed the technician"
rm -f "${T:?}"/*.pid
B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, pro_id, company_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UC', '$TECH', '$CO', 'faucet-replacement', 'confirmed', 'client', 350, '42 Race St, San Mateo, CA 94401', $(at 15 10)) returning id;")
R=$(q "set session_replication_role = replica; insert into public.office_requests (booking_id, company_id, kind, author_id, note) values ('$B', '$CO', 'other_tech', '$UC', '') returning id;")
{ me a; as $OWNER; echo "begin; select public.close_office_request('$R'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $OWNER; echo "select public.office_assign('$B', '$TECH2', null, $(at 15 10), '$TECH');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the change did not wait for keeping the technician:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "keeping or the change failed: $(cat "$T/w" "$T/x")"
[ "$(q "select pro_id || ',' || coalesce(swap_proposed_pro::text, 'none') from public.bookings where id = '$B'")" = "$TECH,$TECH2" ] \
  || fail "with the ask settled the change was not a proposal: $(q "select pro_id || ',' || coalesce(swap_proposed_pro::text, 'none') from public.bookings where id = '$B'")"
echo "ok  the office changes the technician the client asked to change at the moment another office user keeps them: one waits for the other, and the client never hears both (0088)"

# 43) a new pro says yes on a colleague's link at the moment the owner of the site finishes checking their profile: the
# yes waits for the check and makes the two friends; before, it read "still being checked" and was left waiting for ever
rm -f "${T:?}"/*.pid
NEWB=00000000-0000-0000-0000-0000000004c1; HOST=00000000-0000-0000-0000-0000000004c2
q "insert into auth.users (id, email, raw_user_meta_data) values ('$NEWB', 'race43a@t.co', '{\"full_name\":\"Race Newcomer\"}'), ('$HOST', 'race43b@t.co', '{\"full_name\":\"Race Host\"}');" >/dev/null
q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status) values ('$NEWB', 'race-newcomer', 'Race Newcomer', 'plumbing', 'pending'), ('$HOST', 'race-host', 'Race Host', 'plumbing', 'verified');" >/dev/null
CODE=$({ as $HOST; echo "select code from public.my_pro_link(false);"; } | $P | tail -1)
[ -n "$CODE" ] || fail "could not make the link for case 43"
{ me a; echo "begin; update public.pros set status = 'verified' where id = '$NEWB'; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $NEWB; echo "select public.accept_pro_link('$CODE');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the yes on the link did not wait for the check of the profile:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the check or the yes failed: $(cat "$T/w" "$T/x")"
[ "$(tail -1 "$T/y")" = friends ] || fail "the yes did not see the finished check: $(cat "$T/y")"
[ "$(q "select count(*) from public.pro_contacts where (pro_id, colleague_id) in (('$NEWB', '$HOST'), ('$HOST', '$NEWB'))")" = 2 ] || fail "they are not friends"
echo "ok  a yes on a colleague's link at the moment the profile is checked: it waits, and the two are friends (0098)"

# 44) a helper says yes at the moment the client moves the visit the help is for: the yes waits and hears that the time
# changed; the other way round, the move waits for the yes and asks the helper about the new time. Both hold the visit
# before the invite, so neither is cancelled as a deadlock (0097)
q "set session_replication_role = replica; update public.pros set license_status = 'verified', license_no = '1000044' where id = '$MIKE';" >/dev/null
invite44() { # the day of the visit
  B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UC', '$MIKE', 'faucet-replacement', 'confirmed', 'client', 350, '44 Race St, San Mateo, CA 94401', $(at "$1" 10)) returning id;")
  I=$(q "set session_replication_role = replica; insert into public.job_invites (from_id, to_id, starts_at, hours, city, task, pay, booking_id) values ('$MIKE', '$HOST', $(at "$1" 10), 2, 'San Mateo', 'Help with a heater', '\$100', '$B') returning id;")
  [ -n "$B" ] && [ -n "$I" ] || fail "could not make the visit and the invite for case 44"
}
rm -f "${T:?}"/*.pid; q "delete from public.bookings where pro_id = '$MIKE' and starts_at > now() and status <> 'done';" >/dev/null 2>&1 || true
invite44 6
{ me a; as $UC; echo "begin; select public.reschedule_booking('$B', $(at 7 12)); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $HOST; echo "select public.answer_job_invite('$I', true, '', $(at 6 10));"; } | $P >/dev/null 2>"$T/x" &
waited a b "the yes did not wait for the move of the visit:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the move failed: $(cat "$T/w")"
grep -q 'invite: changed' "$T/x" || fail "a yes to the old time was taken: $(cat "$T/x")"
[ "$(q "select status || '|' || moved || '|' || (starts_at = $(at 7 12)) from public.job_invites where id = '$I'")" = 'asked|true|true' ] || fail "the helper is not asked about the new time"
rm -f "${T:?}"/*.pid
invite44 8
{ me a; as $HOST; echo "begin; select public.answer_job_invite('$I', true, '', $(at 8 10)); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $UC; echo "select public.reschedule_booking('$B', $(at 9 12));"; } | $P >/dev/null 2>"$T/x" &
waited a b "the move of the visit did not wait for the yes:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the yes or the move failed: $(cat "$T/w" "$T/x")"
[ "$(q "select status || '|' || moved || '|' || (starts_at = $(at 9 12)) from public.job_invites where id = '$I'")" = 'asked|true|true' ] || fail "the helper is not asked about the new time after their yes"
[ "$(q "select count(*) from public.pro_busy where invite_id = '$I'")" = 0 ] || fail "the old hours are still taken"
echo "ok  a helper's yes at the moment the client moves the visit: one waits for the other, and the helper is asked about the new time (0097)"

# 45) two people comment on one post at the same moment: the second waits for the first and counts itself in, so the
# pro has one notification "2 new comments"; and a comment at the moment the pro opens the post (the earlier
# notification is being marked read) does not disappear in it: it gets one of its own (0100)
rm -f "${T:?}"/*.pid
P45=45000000-0000-0000-0000-000000000001
q "set session_replication_role = replica; insert into public.posts (id, pro_id, body, tag) values ('$P45', '$MIKE', 'A post for case 45', 'work');" >/dev/null
say45() { echo "insert into public.post_comments (post_id, user_id, body) values ('$P45', auth.uid(), '$1');"; }
{ me a; as $UC; echo "begin; $(say45 First) select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $UD; say45 Second; } | $P >/dev/null 2>"$T/x" &
waited a b "the second comment did not wait for the first:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "one of the comments failed: $(cat "$T/w" "$T/x")"
n45() { q "select coalesce(string_agg(body || ' x' || times || case when read_at is null then '' else ' read' end, ' | ' order by id), '-') from public.notifications where user_id = '$MIKE' and link = '/feed/$P45'"; }
[ "$(n45)" = '2 new comments on your post. x2' ] || fail "two comments at one moment gave: $(n45)"
rm -f "${T:?}"/*.pid
{ me a; as $MIKE; echo "begin; select public.mark_notes_read('/feed/$P45'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $UC; say45 Third; } | $P >/dev/null 2>"$T/x" &
waited a b "the comment did not wait for the opened post:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the comment or the opened post failed: $(cat "$T/w" "$T/x")"
case "$(n45)" in '2 new comments on your post. x2 read | '*' commented on your post. x1') ;; *) fail "a comment at the moment the post was opened gave: $(n45)" ;; esac
echo "ok  two comments at one moment are one notification, and one written while the post is being opened is not lost (0100)"

# 46) a neighbor who has named two pros under a question sends two more at the same moment (two tabs): the second waits for
# the first, counts it in and is refused, so there are never more than three; and "I found someone" at the moment of an
# answer: the answer waits and hears that the question is closed, so the asker gets no note about it (0101)
rm -f "${T:?}"/*.pid
A46=46000000-0000-0000-0000-000000000001; N46=46000000-0000-0000-0000-000000000002; M46=46000000-0000-0000-0000-000000000003; Q46=46000000-0000-0000-0000-0000000000a1
q "insert into auth.users (id, email, raw_user_meta_data) values ('$A46', 'a46@x', '{\"role\":\"client\",\"full_name\":\"Asker Race\"}'), ('$N46', 'n46@x', '{\"role\":\"client\",\"full_name\":\"Near Race\"}'), ('$M46', 'm46@x', '{\"role\":\"client\",\"full_name\":\"Mild Race\"}');
 insert into public.neighbor_settings (user_id, open, city, scope) values ('$A46', true, 'Half Moon Bay', 'city'), ('$N46', true, 'Half Moon Bay', 'city'), ('$M46', true, 'Half Moon Bay', 'city');
 insert into public.neighbor_asks (id, user_id, body) values ('$Q46', '$A46', 'Who is good with old pipes?');" >/dev/null
V46=($(q "select id from public.pros where status = 'verified' and not coalesce(is_demo, false) order by id limit 5")); [ "${#V46[@]}" = 5 ] || fail "not enough checked pros for case 46"
rec46() { echo "insert into public.neighbor_recs (ask_id, user_id, pro_id) values ('$Q46', auth.uid(), '$1');"; }
{ as $N46; rec46 "${V46[0]}"; rec46 "${V46[1]}"; } | $P >/dev/null 2>"$T/w"; grep -q 'ERROR' "$T/w" && fail "the first two answers failed: $(cat "$T/w")"
{ me a; as $N46; echo "begin; $(rec46 "${V46[2]}") select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $N46; rec46 "${V46[3]}"; } | $P >/dev/null 2>"$T/x" &
waited a b "the fourth pro did not wait for the third:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the third pro was refused: $(cat "$T/w")"
grep -q '3 pros for one question' "$T/x" || fail "a fourth pro got in: $(cat "$T/x")"
[ "$(q "select count(*) from public.neighbor_recs where ask_id = '$Q46'")" = 3 ] || fail "not three pros under the question"
rm -f "${T:?}"/*.pid
{ me a; as $A46; echo "begin; select public.ask_found('$Q46', true); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $M46; rec46 "${V46[4]}"; } | $P >/dev/null 2>"$T/x" &
waited a b "the answer did not wait for 'I found someone':" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "'I found someone' failed: $(cat "$T/w")"
grep -q 'found already' "$T/x" || fail "an answer to a settled question got in: $(cat "$T/x")"
echo "ok  two answers of one neighbor at the same moment never pass the limit, and none comes to a question just settled (0101)"

# 47) a client accepts a quote for four hours at the moment another client asks the same pro for a time two hours later: the
# request waits for the yes and is refused; the other way round, the yes waits for the request and goes through all the same:
# the visit keeps the hours that are free, and the pro hears which two visits stand too close (0104)
quote47() { # $1 the day: a confirmed visit at 8 AM and a waiting quote for it, 4 hours
  B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UC', '$MIKE', 'faucet-replacement', 'confirmed', 'client', 350, '47 Race St, San Mateo, CA 94401', $(at "$1" 8)) returning id;")
  C=$(q "set session_replication_role = replica; insert into public.conversations (client_id, pro_id) select '$UC', '$MIKE' where not exists (select 1 from public.conversations where client_id = '$UC' and pro_id = '$MIKE' and company_id is null); select id from public.conversations where client_id = '$UC' and pro_id = '$MIKE' and company_id is null limit 1;" | tail -1)
  Q=$(q "set session_replication_role = replica; insert into public.quotes (conversation_id, booking_id, pro_id, client_id, title, lines, total, status, hours) values ('$C', '$B', '$MIKE', '$UC', 'New faucet', '[{\"kind\":\"labor\",\"label\":\"Work\",\"amount\":350}]', 350, 'sent', 4) returning id;")
  [ -n "$B" ] && [ -n "$C" ] && [ -n "$Q" ] || fail "could not make the visit and the quote for case 47"
}
rm -f "${T:?}"/*.pid; q "delete from public.bookings where pro_id = '$MIKE' and starts_at > now() and status <> 'done';" >/dev/null 2>&1 || true
quote47 11
{ me a; as $UC; echo "begin; select public.accept_quote('$Q'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $UD; book $UD $MIKE "$(at 11 10)"; } | $P >/dev/null 2>"$T/x" &
waited a b "the request did not wait for the accepted quote:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "accepting the quote failed: $(cat "$T/w")"
grep -q 'bookings_no_overlap' "$T/x" || fail "a request in the middle of a four-hour job was taken: $(cat "$T/x")"
[ "$(q "select status || ',' || hours from public.bookings where id = '$B'")" = 'confirmed,4' ] || fail "the visit does not take the quote's four hours"
rm -f "${T:?}"/*.pid
quote47 12
{ me a; as $UD; echo "begin;"; book $UD $MIKE "$(at 12 10)"; echo "select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $UC; echo "select public.accept_quote('$Q');"; } | $P >/dev/null 2>"$T/x" &
waited a b "accepting the quote did not wait for the request:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the request or the yes failed: $(cat "$T/w" "$T/x")"
[ "$(q "select (select status from public.quotes where id = '$Q') || ',' || coalesce(hours, 2) from public.bookings where id = '$B'")" = 'accepted,2' ] || fail "the yes was lost, or the visit took hours that are not free: $(q "select status || ',' || coalesce(hours, 2) from public.bookings where id = '$B'")"
[ "$(q "select count(*) from public.notifications where user_id = '$MIKE' and link = '/orders/$B' and body like '%takes 4 hours by your quote, but your next visit starts at%'")" = 1 ] || fail "the pro does not hear that the two visits stand too close"
echo "ok  a quote for four hours accepted at the moment another client asks for a time inside it: the request is refused, or the yes keeps the free hours and the pro is told (0104)"

# 48) NovaFides stops a company at the moment a client asks it for a visit: the request waits and is refused; the other way round, the
# stop waits for the request and closes it with the others. Before, the request stayed with a company nobody vouches for (0109)
rm -f "${T:?}"/*.pid
B48=70000000-0000-0000-0000-0000000004f8; C48=10000000-0000-0000-0000-0000000004f8; A48=00000000-0000-0000-0000-0000000004f8
q "insert into auth.users (id, email, raw_user_meta_data) values ('$A48', 'race48a@t.co', '{\"full_name\":\"Race Admin\"}');" >/dev/null
q "set session_replication_role = replica; update public.profiles set role = 'admin' where id = '$A48'; insert into public.companies (id, slug, name, trade, owner_id, status, license_no) values ('$C48', 'race-stopped', 'Race Stopped Co', 'plumbing', '$HOST', 'verified', '1000048');" >/dev/null
ask48() { echo "insert into public.bookings (id, client_id, company_id, service_id, status, chosen_by, address) values ('$B48', '$UD', '$C48', 'faucet-replacement', 'assigning', 'office', 'San Mateo, CA 94401');"; }
{ me a; as $A48; echo "begin; select public.refuse_check('company', '$C48', 'The license is not theirs'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $UD; ask48; } | $P >/dev/null 2>"$T/x" &
waited a b "the request did not wait for the stop of the company:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "stopping the company failed: $(cat "$T/w")"
grep -q 'this company is not available' "$T/x" || fail "a company that was just stopped got a request: $(cat "$T/x")"
rm -f "${T:?}"/*.pid
q "update public.companies set status = 'verified' where id = '$C48';" >/dev/null
{ me a; as $UD; echo "begin;"; ask48; echo "select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $A48; echo "select public.refuse_check('company', '$C48', 'The license is not theirs');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the stop did not wait for the request:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the request or the stop failed: $(cat "$T/w" "$T/x")"
[ "$(q "select b.status || ',' || c.status from public.bookings b join public.companies c on c.id = b.company_id where b.id = '$B48'")" = 'cancelled,suspended' ] || fail "the request stayed open with a stopped company"
echo "ok  a company is stopped at the moment a client asks it for a visit: the request is refused, or closed with the others (0109)"

# 49) the same request sent twice at the same moment (two tabs, a second tap on a weak line): the second send waits for the first, finds
# its words and adds nothing. Before, both found no chat and no words yet, and the pro read them twice (0109)
rm -f "${T:?}"/*.pid
q "delete from public.conversations where client_id = '$UD' and pro_id = '$MIKE' and company_id is null;" >/dev/null
ask49() { echo "select public.send_request('$MIKE', 'Two taps on one button');"; }
{ me a; as $UD; echo "begin;"; ask49; echo "select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $UD; ask49; } | $P >"$T/o" 2>"$T/x" &
waited a b "the second send did not wait for the first:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "one of the two sends failed: $(cat "$T/w" "$T/x")"
[ "$(q "select count(distinct c.id) || ',' || count(m.id) from public.conversations c join public.messages m on m.conversation_id = c.id and m.body = 'Two taps on one button' where c.client_id = '$UD' and c.pro_id = '$MIKE'")" = '1,1' ] || fail "the pro got the same request twice"
grep -q '"same": true' "$T/o" || fail "the second send does not say that the words are there already: $(cat "$T/o")"
echo "ok  the same request sent twice at the same moment is one request, and the second send says so (0109)"

# 50) the pro presses "Send the sum" once more at the moment the client answers the first one: the same sum waits for the client's no
# and says so; a corrected one waits for the client's yes and is refused. Before, the pro read "sent" about a sum the client had just
# said no to, and another quote went out after the yes (0109)
rm -f "${T:?}"/*.pid; q "delete from public.bookings where pro_id = '$MIKE' and starts_at > now() and status <> 'done';" >/dev/null 2>&1 || true
q "delete from public.quotes where submit_key::text like '50000000-0000-0000-0000-0000000004f_';" >/dev/null
sum50() { # $1 the day, $2 the key: a confirmed visit and its sum, sent once
  B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, address, starts_at) values ('$UC', '$MIKE', 'faucet-replacement', 'confirmed', 'client', '50 Race St, San Mateo, CA 94401', $(at "$1" 8)) returning id;")
  { as $MIKE; echo "select public.send_agreed_sum('$B', 'New faucet', 240, '$2');"; } | $P >/dev/null 2>"$T/w" || true
  Q=$(q "select id from public.quotes where booking_id = '$B' and submit_key = '$2' and status = 'sent'")
  [ -n "$B" ] && [ -n "$Q" ] || fail "could not make the visit and the sum for case 50: $(cat "$T/w")"
}
sum50 9 50000000-0000-0000-0000-0000000004fa
{ me a; as $UC; echo "begin; select public.decline_quote('$Q', 'price'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $MIKE; echo "select public.send_agreed_sum('$B', 'New faucet', 240, '50000000-0000-0000-0000-0000000004fa');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the same sum did not wait for the client's no:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the client's no failed: $(cat "$T/w")"
grep -q 'sum answered' "$T/x" || fail "a sum the client has just said no to counts as sent: $(cat "$T/x")"
rm -f "${T:?}"/*.pid
sum50 10 50000000-0000-0000-0000-0000000004fb
{ me a; as $UC; echo "begin; select public.accept_quote('$Q'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $MIKE; echo "select public.send_agreed_sum('$B', 'New faucet', 260, '50000000-0000-0000-0000-0000000004fc', array['50000000-0000-0000-0000-0000000004fb']::uuid[]);"; } | $P >/dev/null 2>"$T/x" &
waited a b "the corrected sum did not wait for the client's yes:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the client's yes failed: $(cat "$T/w")"
grep -q 'quote changed' "$T/x" || fail "a corrected sum went out after the client's yes: $(cat "$T/x")"
[ "$(q "select string_agg(to_char(total, 'FM999990') || ' ' || status, ', ' order by created_at) from public.quotes where booking_id = '$B'")" = '240 accepted' ] || fail "the accepted sum does not stand alone"
echo "ok  the agreed sum is sent once more at the moment the client answers it: their no is heard, and after their yes no other sum goes out (0109)"

# 51) the pro declines a visit with a few words at the moment a sum for it goes out from another tab: both take the chat before the job, so
# the refusal waits, closes the visit with its new sum and says its words. Before, the refusal took the job first and the chat with its
# message, the sum the other way round, and the database stopped one of them with "deadlock detected" (0109)
rm -f "${T:?}"/*.pid; q "delete from public.bookings where pro_id = '$MIKE' and starts_at > now() and status <> 'done';" >/dev/null 2>&1 || true
q "delete from public.quotes where submit_key::text like '50000000-0000-0000-0000-0000000005f_';" >/dev/null
C51=$(q "select id from public.conversations where client_id = '$UC' and pro_id = '$MIKE' and company_id is null")
[ -n "$C51" ] || C51=$(q "insert into public.conversations (client_id, pro_id) values ('$UC', '$MIKE') returning id;" | head -1)
B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, address, starts_at) values ('$UC', '$MIKE', 'faucet-replacement', 'confirmed', 'client', '51 Race St, San Mateo, CA 94401', $(at 11 8)) returning id;")
[ -n "$B" ] && [ -n "$C51" ] || fail "could not make the visit and the chat for case 51"
# the sum's step, stopped between its two locks: the chat is held, the job is not yet
{ me a; as $MIKE; echo "begin; select public.hold_chat('$UC'); select pg_sleep(3); select public.send_agreed_sum('$B', 'New faucet', 240, '50000000-0000-0000-0000-0000000005fa'); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $MIKE; echo "select coalesce(public.decline_with_note('$B', null, 'Sorry, my van broke down.')::text, 'no words');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the refusal did not wait for the sum:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the sum or the refusal failed: $(cat "$T/w" "$T/x")"
[ "$(tail -1 "$T/y")" = "$C51" ] || fail "the words did not go to the chat: $(cat "$T/y")"
[ "$(q "select b.status || ',' || (select string_agg(q.status, ',') from public.quotes q where q.booking_id = b.id) || ',' || (select m.body from public.messages m where m.conversation_id = '$C51' order by m.id desc limit 1) from public.bookings b where b.id = '$B'")" = 'cancelled,closed,Sorry, my van broke down.' ] || fail "the visit, its sum or the words are not as they should be: $(q "select b.status || ',' || (select string_agg(q.status, ',') from public.quotes q where q.booking_id = b.id) from public.bookings b where b.id = '$B'")"
echo "ok  the pro declines a visit with words at the moment a sum for it goes out from another tab: one waits for the other, nothing is stopped by the database (0109)"

# 52) a person reports a question at the moment the administrator removes it: the report waits for the removal and hears that the question
# is gone. Before, it was taken in with the words of a record nobody can open any more, and stood in the queue as an open one (0109, 0112).
# The other way round, the removal waits for the report, closes it too, and the person who sent it hears that it was removed
rm -f "${T:?}"/*.pid; UE=00000000-0000-0000-0000-0000000003e1
q "insert into auth.users (id, email, raw_user_meta_data) values ('$UE', 'ue52@t.co', '{}') on conflict do nothing; update public.profiles set role = 'admin' where id = '$UE'; delete from public.user_reports where reporter_id = '$UD'; delete from public.notifications where user_id = '$UD';" >/dev/null
W1=$(q "set session_replication_role = replica; insert into public.questions (user_id, trade, title, body) values ('$UC', 'plumbing', 'Case 52 a', 'Buy my lamps') returning id;")
W2=$(q "set session_replication_role = replica; insert into public.questions (user_id, trade, title, body) values ('$UC', 'plumbing', 'Case 52 b', 'Buy my pipes') returning id;")
[ -n "$W1" ] && [ -n "$W2" ] || fail "could not make the questions for case 52"
report() { echo "insert into public.user_reports (reporter_id, target_id, what, thing_id, kind, body) values ('$UD', '$UC', 'question', '$1', 'spam', 'An ad');"; }
{ me a; as $UE; echo "begin; select public.remove_thing('question', '$W1', 'spam'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $UD; report "$W1"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the report did not wait for the removal:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the removal failed: $(cat "$T/w")"
grep -q 'report: not found' "$T/x" || fail "a report about a record that was just removed was taken in: $(cat "$T/x")"
[ "$(q "select (select count(*) from public.user_reports where thing_id = '$W1') || ',' || (hidden_at is not null) from public.questions where id = '$W1'")" = '0,true' ] || fail "the question of case 52 or its report is not as it should be"
rm -f "${T:?}"/*.pid
{ me a; as $UD; echo "begin; $(report "$W2") select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as $UE; echo "select public.remove_thing('question', '$W2', 'spam') is not null;"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the removal did not wait for the report:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the report or the removal failed: $(cat "$T/w" "$T/x")"
[ "$(q "select status || ',' || resolution || ',' || (select count(*) from public.notifications where user_id = '$UD' and body = 'Thank you for your report. What you reported was removed.') from public.user_reports where thing_id = '$W2'")" = 'closed,Removed,1' ] || fail "the report that came first stayed open: $(q "select status || ',' || coalesce(resolution, '-') from public.user_reports where thing_id = '$W2'")"
echo "ok  a report that comes while the record is being removed hears that it is gone, and a removal that comes while somebody reports closes that report too (0109, 0112)"

# 53) a person closes the account at the moment the administrator decides a report about them. The words of an open report are kept until the
# decision, and those of a decided one are erased with the account: each of the two found the other one not done yet, and the words of somebody
# who had left stayed for good. Now one waits for the other, whichever comes first (0109, 0112)
UF=00000000-0000-0000-0000-0000000003f1; UG=00000000-0000-0000-0000-0000000003f2
q "insert into auth.users (id, email, raw_user_meta_data) values ('$UE', 'ue52@t.co', '{}'), ('$UF', 'uf53@t.co', '{\"full_name\": \"Ray One\"}'), ('$UG', 'ug53@t.co', '{\"full_name\": \"Ray Two\"}') on conflict do nothing; update public.profiles set role = 'admin' where id = '$UE'; delete from public.user_reports where reporter_id = '$UD';" >/dev/null
W1=$(q "set session_replication_role = replica; insert into public.questions (user_id, trade, title, body) values ('$UF', 'plumbing', 'Case 53 a', 'Buy my lamps') returning id;")
W2=$(q "set session_replication_role = replica; insert into public.questions (user_id, trade, title, body) values ('$UG', 'plumbing', 'Case 53 b', 'Buy my pipes') returning id;")
[ -n "$W1" ] && [ -n "$W2" ] || fail "could not make the questions for case 53"
for x in "$UF $W1" "$UG $W2"; do set -- $x; { as "$UD"; echo "insert into public.user_reports (reporter_id, target_id, what, thing_id, kind, body) values ('$UD', '$1', 'question', '$2', 'spam', 'An ad');"; } | $P >/dev/null; done
[ "$(q "select string_agg(status || ' ' || (copy is not null), ',') from public.user_reports where thing_id in ('$W1', '$W2')")" = 'open true,open true' ] || fail "the reports of case 53 did not keep the words"
rm -f "${T:?}"/*.pid
{ me a; as "$UF"; echo "begin; select public.delete_my_account(); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$UE"; echo "select public.remove_thing('question', '$W1', 'spam') is not null;"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the decision did not wait for the closing of the account:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the closing or the decision failed: $(cat "$T/w" "$T/x")"
rm -f "${T:?}"/*.pid
{ me a; as "$UE"; echo "begin; select public.remove_thing('question', '$W2', 'spam'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$UG"; echo "select public.delete_my_account();"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the closing of the account did not wait for the decision:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the decision or the closing failed: $(cat "$T/w" "$T/x")"
for x in "$UF" "$UG"; do [ "$(q "select string_agg(status || ' ' || coalesce(copy, '-') || ' ' || cardinality(photos), ',') || ' ' || (select count(*) from public.removed_things where author_id = '$x' and body <> '') from public.user_reports where target_id = '$x'")" = 'closed - 0 0' ] || fail "the words of a closed account stayed after the decision: $(q "select status || ' ' || coalesce(copy, '-') from public.user_reports where target_id = '$x'")"; done
echo "ok  an account is closed at the moment a report about it is decided: one waits for the other, and nothing of the words stays, whichever comes first (0109, 0112)"

# 54) the administrator stops a pro's page at the moment the pro sends a quote: the quote waits and is refused; the other way round, the
# stop waits for the quote and closes it with the others. Before, the quote read the page as it was a moment ago and stayed open with a
# pro nobody vouches for: the client pressed "Accept" and nobody came (0109)
rm -f "${T:?}"/*.pid
q "delete from public.quotes where pro_id = '$MIKE' and status = 'sent';" >/dev/null
MIKE_WAS=$(q "select status from public.pros where id = '$MIKE'"); T54=$(q "select clock_timestamp()"); L54='[{"kind":"labor","label":"Work","amount":180}]'
B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, address, starts_at) values ('$UC', '$MIKE', 'faucet-replacement', 'confirmed', 'client', '54 Race St, San Mateo, CA 94401', $(at 12 8)) returning id;")
[ -n "$B" ] && [ "$MIKE_WAS" = verified ] || fail "could not make the visit for case 54 (the page is $MIKE_WAS)"
{ me a; as "$UE"; echo "begin; select public.refuse_check('pro', '$MIKE', 'The photo is of somebody else'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; echo "select public.send_quote('$C51', 'New sink', '$L54');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the quote did not wait for the stop of the page:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "stopping the page failed: $(cat "$T/w")"
grep -q 'page stopped' "$T/x" || fail "a page that was just stopped sent a quote: $(cat "$T/x" "$T/y")"
[ "$(q "select (select status from public.bookings where id = '$B') || ',' || (select count(*) from public.quotes where pro_id = '$MIKE' and status = 'sent')")" = 'cancelled,0' ] || fail "a quote or the visit of a stopped page stayed open"
for how in "select public.send_quote('$C51', 'New sink', '$L54');" "select public.send_agreed_sum('$B', 'New faucet', 240, '50000000-0000-0000-0000-0000000005fb');"; do
  rm -f "${T:?}"/*.pid
  q "set session_replication_role = replica; update public.pros set status = 'verified' where id = '$MIKE'; delete from public.refusals where pro_id = '$MIKE'; update public.bookings set status = 'confirmed' where id = '$B';" >/dev/null
  { me a; as "$MIKE"; echo "begin; $how select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
  held a
  { me b; mid a; as "$UE"; echo "select public.refuse_check('pro', '$MIKE', 'The photo is of somebody else');"; } | $P >"$T/y" 2>"$T/x" &
  waited a b "the stop did not wait for the quote:" "$T/x"
  wait || true
  grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
  grep -q 'ERROR' "$T/w" "$T/x" && fail "the quote or the stop failed: $(cat "$T/w" "$T/x")"
  [ "$(q "select (select status from public.bookings where id = '$B') || ',' || (select string_agg(distinct status, '+') from public.quotes where pro_id = '$MIKE' and title in ('New sink', 'New faucet') and created_at > '$T54') || ',' || (select status from public.pros where id = '$MIKE')")" = 'cancelled,closed,suspended' ] \
    || fail "a quote that was on its way stayed open after the stop: $(q "select string_agg(title || ' ' || status, ',') from public.quotes where pro_id = '$MIKE' and title in ('New sink', 'New faucet') and created_at > '$T54'")"
done
q "set session_replication_role = replica; update public.pros set status = 'verified' where id = '$MIKE'; delete from public.refusals where pro_id = '$MIKE'; delete from public.quotes where pro_id = '$MIKE' and title in ('New sink', 'New faucet') and created_at > '$T54';" >/dev/null
echo "ok  a page is stopped at the moment its pro sends a quote or a sum: it is refused, or closed with the others (0109)"

# 55) the same picture goes into a post and to the photos of a client's job at the same moment, from two tabs: one waits for the other and is
# refused, whichever comes first. Before, each looked before the other was done, and a photo of a home stood in a post. Two posts with the same
# two pictures in another order do not wait for each other for good (0109)
rm -f "${T:?}"/*.pid
q "set session_replication_role = replica; update public.bookings set status = 'done', done_at = now(), starts_at = now() - interval '3 days' where id = '$B'; delete from public.posts where pro_id = '$MIKE';" >/dev/null # (three posts a day at most)
pic() { echo "https://x.supabase.co/storage/v1/object/public/photos/$MIKE/$1"; }
post() { echo "insert into public.posts (pro_id, body, photos) values ('$MIKE', 'Look at this one', array['$(pic "$1")'${2:+, '$(pic "$2")'}]);"; }
home() { echo "insert into public.pro_photos (pro_id, booking_id, url, kind) values ('$MIKE', '$B', '$(pic "$1")', 'after');"; }
{ me a; as "$MIKE"; echo "begin; $(post race55a-hdm-1-a-20x20.jpg) select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; home race55a-hdm-1-a-20x20.t.jpg; } | $P >/dev/null 2>"$T/x" &
waited a b "the photo of the job did not wait for the post:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the post failed: $(cat "$T/w")"
grep -q 'a photo of your own page' "$T/x" || fail "a picture that is just being posted became a photo of a job: $(cat "$T/x")"
rm -f "${T:?}"/*.pid
{ me a; as "$MIKE"; echo "begin; $(home race55b-hdm-1-a-20x20.jpg) select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; post race55c-hdm-1-a-20x20.jpg race55b-hdm-1-a-20x20.jpg; } | $P >/dev/null 2>"$T/x" &
waited a b "the post did not wait for the photo of the job:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the photo of the job failed: $(cat "$T/w")"
grep -q 'a photo of a client' "$T/x" || fail "a photo of a client's home was posted: $(cat "$T/x")"
rm -f "${T:?}"/*.pid
{ me a; as "$MIKE"; echo "begin; $(post race55d-hdm-1-a-20x20.jpg race55e-hdm-1-a-20x20.jpg) select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; post race55e-hdm-1-a-20x20.jpg race55d-hdm-1-a-20x20.jpg; } | $P >/dev/null 2>"$T/x" &
waited a b "the second post did not wait for the first:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "two posts with the same pictures: $(cat "$T/w" "$T/x")"
[ "$(q "select (select count(*) from public.posts where pro_id = '$MIKE' and body = 'Look at this one') || ',' || (select count(*) from public.pro_photos where booking_id = '$B')")" = '3,1' ] || fail "the posts or the photo of case 55 are not as they should be"
q "delete from public.posts where pro_id = '$MIKE' and body = 'Look at this one'; delete from public.pro_photos where booking_id = '$B';" >/dev/null
echo "ok  a picture goes into a post and to the photos of a job at the same moment: one waits for the other and is refused, whichever comes first (0109)"

# 56) the administrator writes to somebody, or warns them, at the moment they close the account: the words wait and are refused (the journal
# said "sent" about a note nobody got); the other way round, the closing waits, and the note goes with the account (0112)
UH=00000000-0000-0000-0000-000000000401; UI=00000000-0000-0000-0000-000000000402; UJ=00000000-0000-0000-0000-000000000403
q "insert into auth.users (id, email, raw_user_meta_data) values ('$UH', 'uh56@t.co', '{\"full_name\": \"Leo One\"}'), ('$UI', 'ui56@t.co', '{\"full_name\": \"Leo Two\"}'), ('$UJ', 'uj56@t.co', '{\"full_name\": \"Leo Three\"}') on conflict do nothing; delete from public.admin_log where admin_id = '$UE';" >/dev/null
for x in "$UH admin_write" "$UI admin_warn"; do set -- $x; rm -f "${T:?}"/*.pid
  { me a; as "$1"; echo "begin; select public.delete_my_account(); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
  held a
  { me b; mid a; as "$UE"; echo "select public.$2('$1', 'Please call us about your order');"; } | $P >"$T/y" 2>"$T/x" &
  waited a b "$2 did not wait for the closing of the account:" "$T/x"
  wait || true
  grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
  grep -q 'ERROR' "$T/w" && fail "the closing failed: $(cat "$T/w")"
  grep -q 'not found' "$T/x" || fail "$2 was sent to a closed account: $(cat "$T/x")"
done
rm -f "${T:?}"/*.pid
{ me a; as "$UE"; echo "begin; select public.admin_write('$UJ', 'Please call us about your order'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$UJ"; echo "select public.delete_my_account();"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the closing of the account did not wait for the words:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the words or the closing failed: $(cat "$T/w" "$T/x")"
[ "$(q "select (select count(*) from public.admin_log where admin_id = '$UE' and action in ('Message sent', 'Warning sent')) || ',' || (select count(*) from public.notifications where user_id in ('$UH', '$UI', '$UJ') and (body like 'NovaFides writes%' or body like 'A warning%'))")" = '1,0' ] \
  || fail "the journal or the notes of closed accounts are not as they should be: $(q "select (select string_agg(action || ' ' || target, ',') from public.admin_log where admin_id = '$UE') || '; ' || (select count(*) from public.notifications where user_id in ('$UH', '$UI', '$UJ'))")"
echo "ok  the administrator writes to somebody who is closing the account: the words are refused, or were there before (0112)"

# 57) the very same report, about a visit and about a chat, sent from two tabs at the same moment: the second one waits and is not written.
# Before, each looked for an earlier one before the other stood there, and the administrator and the other side heard twice (0109)
B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, address, starts_at, done_at) values ('$UC', '$MIKE', 'faucet-replacement', 'done', 'client', '57 Race St, San Mateo, CA 94401', now() - interval '2 days', now() - interval '1 day') returning id;")
[ -n "$B" ] || fail "could not make the visit for case 57"
q "delete from public.user_reports where reporter_id = '$UC'; delete from public.notifications where user_id = '$UE';" >/dev/null
for how in "insert into public.problems (booking_id, reporter_id, kind, body) values ('$B', '$UC', 'quality', 'It leaks again');" "insert into public.user_reports (reporter_id, target_id, conversation_id, kind, body) values ('$UC', '$MIKE', '$C51', 'rude', 'He shouted at me');"; do
  rm -f "${T:?}"/*.pid
  { me a; as "$UC"; echo "begin; $how select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
  held a
  { me b; mid a; as "$UC"; echo "$how"; } | $P >/dev/null 2>"$T/x" &
  waited a b "the second report did not wait for the first one:" "$T/x"
  wait || true
  grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
  grep -q 'ERROR' "$T/w" "$T/x" && fail "a report failed: $(cat "$T/w" "$T/x")"
done
[ "$(q "select (select count(*) from public.problems where booking_id = '$B') || ',' || (select count(*) from public.user_reports where reporter_id = '$UC') || ',' || (select count(*) from public.notifications where user_id = '$UE' and body = 'New problem report on a job.')")" = '1,1,1' ] \
  || fail "the same report stands twice, or was told twice: $(q "select (select count(*) from public.problems where booking_id = '$B') || ',' || (select count(*) from public.user_reports where reporter_id = '$UC') || ',' || (select string_agg(body, ';') from public.notifications where user_id = '$UE')")"
echo "ok  the same report from two tabs at the same moment, about a visit and about a chat: the second waits and is not written, everybody hears once (0109)"
# 58) the same question, Lounge post and question to the neighbors, sent from two tabs at the same moment: the second one waits and is refused, so the
# site leads to the first. Before, each looked for an earlier one before the other stood there, and the same words stood twice (0109). A post and a
# comment too: pressed again while the first press was still on its way
q "delete from public.questions where user_id = '$UC'; delete from public.lounge_posts where pro_id = '$MIKE'; delete from public.neighbor_asks where user_id = '$UC';
   insert into public.neighbor_settings (user_id, open, city, scope) values ('$UC', true, 'San Mateo', 'city') on conflict (user_id) do update set open = true, city = 'San Mateo', scope = 'city'; delete from public.posts where pro_id = '$MIKE';" >/dev/null
P58=$(q "set session_replication_role = replica; insert into public.posts (pro_id, body, created_at) values ('$MIKE', 'Look at this valve', now() - interval '3 days') returning id;" | head -1); [ -n "$P58" ] || fail "could not make the post for case 58"
for w in "$MIKE|insert into public.posts (pro_id, body) values ('$MIKE', 'A new valve today');" "$UC|insert into public.post_comments (post_id, user_id, body) values ('$P58', '$UC', 'Looks good');" "$UC|insert into public.questions (user_id, title, body) values ('$UC', 'Why does it hum?', '');" "$MIKE|insert into public.lounge_posts (pro_id, kind, body) values ('$MIKE', 'talk', 'Who sells good valves?');" "$UC|select public.ask_neighbors(null, 'Somebody for a sink?');"; do
  who=${w%%|*} how=${w#*|}
  rm -f "${T:?}"/*.pid
  { me a; as "$who"; echo "begin; $how select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
  held a
  { me b; mid a; as "$who"; echo "$how"; } | $P >/dev/null 2>"$T/x" &
  waited a b "the same words from the second tab did not wait for the first:" "$T/x"
  wait || true
  grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
  grep -q 'ERROR' "$T/w" && fail "the first one failed: $(cat "$T/w")"
  grep -q 'twice: these words stand here already' "$T/x" || fail "the second one was not refused: $how $(cat "$T/x")"
done
[ "$(q "select (select count(*) from public.questions where user_id = '$UC') || ',' || (select count(*) from public.lounge_posts where pro_id = '$MIKE') || ',' || (select count(*) from public.neighbor_asks where user_id = '$UC') || ',' || (select count(*) from public.posts where pro_id = '$MIKE' and body = 'A new valve today') || ',' || (select count(*) from public.post_comments where post_id = '$P58')")" = '1,1,1,1,1' ] || fail "the same words stand twice"
echo "ok  the same question, Lounge post, question to the neighbors, post and comment from two tabs at the same moment: the second waits and is refused, the words stand once (0109)"
# 59) the form of a post pressed twice, the first press still on its way: the second one waits at the key of the form and is refused, also with other
# readers; and what it cleans up meanwhile does not take the photo of the first one away (its post would have stood there with an empty frame, 0109)
PIC59="https://x.supabase.co/storage/v1/object/public/photos/$MIKE/post-59-aaaaa.jpg" K59=0b310000-0000-0000-0000-000000000059
q "delete from public.posts where pro_id = '$MIKE';" >/dev/null
rm -f "${T:?}"/*.pid
{ me a; as "$MIKE"; echo "begin; insert into public.posts (pro_id, body, photos, submit_key) values ('$MIKE', 'A new sink', array['$PIC59'], '$K59'); insert into public.lounge_posts (pro_id, kind, body, photos) values ('$MIKE', 'talk', 'What is this part, 59?', array['/closed-photo/$MIKE/lounge-59-ccccc.jpg']); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ as "$MIKE"; echo "select 'may go: ' || public.photo_may_go('$MIKE/post-59-aaaaa.jpg') || ', another: ' || public.photo_may_go('$MIKE/post-59-bbbbb.jpg') || ', closed: ' || public.closed_may_go('$MIKE/lounge-59-ccccc.jpg') || ', another: ' || public.closed_may_go('$MIKE/lounge-59-ddddd.jpg');"; } | $P >"$T/z" 2>&1
{ me b; mid a; as "$MIKE"; echo "insert into public.posts (pro_id, body, photos, audience, submit_key) values ('$MIKE', 'A new sink', array['/closed-photo/$MIKE/post-59-aaaaa.jpg'], 'friends', '$K59');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the second press did not wait for the first:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the first press failed: $(cat "$T/w")"
grep -q 'may go: false, another: true, closed: false, another: true' "$T/z" || fail "the photo of a post on its way may go: $(cat "$T/z")"
grep -q 'posts_submit_key' "$T/x" || fail "the second press was not refused: $(cat "$T/x")"
[ "$(q "select count(*) || ',' || max(audience) from public.posts where pro_id = '$MIKE'")" = '1,public' ] || fail "the post does not stand once: $(q "select count(*), string_agg(audience, ';') from public.posts where pro_id = '$MIKE'")"
echo "ok  the form of a post pressed twice at the same moment, once for everybody and once for friends: one post, and its photo stays (0109)"
# 60) one pro takes a friend request back at the moment the other one accepts it: the second waits for the first. Accepted first, "Take back" is
# refused and the two are friends; taken back first, "Accept" is a request of its own. Before, each read the list as it was before the other, and a
# friendship nobody wanted to end was over, or one of the two stood on the other's list alone (0111)
F60="'$MIKE', '$HOST'"
friends60() { q "select coalesce(string_agg(case when pro_id = '$MIKE' then 'asked' else 'accepted' end, ' ' order by pro_id = '$MIKE' desc), 'none') from public.pro_contacts where pro_id in ($F60) and colleague_id in ($F60)"; }
ask60() { q "set session_replication_role = replica; update public.pros set status = 'verified' where id in ($F60); delete from public.pro_contacts where pro_id in ($F60) and colleague_id in ($F60); delete from public.friend_asks where from_id in ($F60) and to_id in ($F60); delete from public.user_blocks where user_id in ($F60) and blocked_id in ($F60); insert into public.pro_contacts (pro_id, colleague_id) values ('$MIKE', '$HOST'); insert into public.friend_asks (from_id, to_id) values ('$MIKE', '$HOST');" >/dev/null; }
YES60="insert into public.pro_contacts (pro_id, colleague_id) values ('$HOST', '$MIKE');" BACK60="select public.remove_friend('$HOST', true);"
rm -f "${T:?}"/*.pid; ask60
{ me a; as "$HOST"; echo "begin; $YES60 select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; echo "$BACK60"; } | $P >/dev/null 2>"$T/x" &
waited a b "\"Take back\" did not wait for the \"Accept\":" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the \"Accept\" failed: $(cat "$T/w")"
grep -q 'friends: accepted meanwhile' "$T/x" || fail "an accepted request was taken back: $(cat "$T/x")"
[ "$(friends60)" = 'asked accepted' ] || fail "the two are not friends: $(friends60)"
rm -f "${T:?}"/*.pid; ask60
{ me a; as "$MIKE"; echo "begin; $BACK60 select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$HOST"; echo "$YES60"; } | $P >/dev/null 2>"$T/x" &
waited a b "\"Accept\" did not wait for the \"Take back\":" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "one of the two failed: $(cat "$T/w" "$T/x")"
[ "$(friends60),$(q "select count(*) from public.friend_asks where from_id = '$HOST' and to_id = '$MIKE'")" = 'accepted,1' ] || fail "the \"Accept\" behind a \"Take back\" is not a request of its own: $(friends60)"
q "set session_replication_role = replica; delete from public.pro_contacts where pro_id in ($F60) and colleague_id in ($F60); delete from public.friend_asks where from_id in ($F60) and to_id in ($F60);" >/dev/null
echo "ok  \"Take back\" and \"Accept\" of a friend request at the same moment: one waits for the other, and both lists say the same (0111)"

# 61) the administrator stops a pro's page at the moment the client moves a visit a helper comes to. The move holds the visit and then asks the helper
# anew; the stop held the invites first and then wanted the visit, so the database cancelled one of the two as a deadlock. The first session holds the
# visit alone, as the first step of the move does, and moves it only when the stop is already waiting (0112)
rm -f "${T:?}"/*.pid
q "set session_replication_role = replica; update public.pros set status = 'verified', license_status = 'verified', license_no = '1000044' where id = '$MIKE'; delete from public.refusals where pro_id = '$MIKE'; delete from public.bookings where pro_id = '$MIKE' and starts_at > now() and status <> 'done'; delete from public.job_invites where from_id = '$MIKE';" >/dev/null
B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UC', '$MIKE', 'faucet-replacement', 'confirmed', 'client', 350, '61 Race St, San Mateo, CA 94401', $(at 6 10)) returning id;")
I=$(q "set session_replication_role = replica; insert into public.job_invites (from_id, to_id, starts_at, hours, city, task, pay, booking_id, status) values ('$MIKE', '$HOST', $(at 6 10), 2, 'San Mateo', 'Help with a heater', '\$100', '$B', 'yes') returning id;")
[ -n "$B" ] && [ -n "$I" ] || fail "could not make the visit and the invite for case 61"
{ me a; echo "begin; select 1 from public.bookings where id = '$B' for update; select pg_sleep(3);"; as "$UC"; echo "select public.reschedule_booking('$B', $(at 7 12)); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$UE"; echo "select public.refuse_check('pro', '$MIKE', 'The photo is of somebody else', 'verified');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the stop did not wait for the move of the visit:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled the move or the stop as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the move or the stop failed: $(cat "$T/w" "$T/x")"
[ "$(q "select (select status from public.bookings where id = '$B') || ',' || (select status || ',' || coalesce(closed_why, '-') from public.job_invites where id = '$I') || ',' || (select status from public.pros where id = '$MIKE')")" = 'cancelled,withdrawn,stopped,suspended' ] \
  || fail "the visit, the invite or the page is not closed: $(q "select (select status from public.bookings where id = '$B') || ',' || (select status || ',' || coalesce(closed_why, '-') from public.job_invites where id = '$I') || ',' || (select status from public.pros where id = '$MIKE')")"
q "set session_replication_role = replica; update public.pros set status = 'verified' where id = '$MIKE'; delete from public.refusals where pro_id = '$MIKE';" >/dev/null
echo "ok  the administrator stops a page at the moment a client moves a visit with a helper: the stop waits, then closes the visit and the invite, no deadlock (0112)"

# 62) the owner takes a technician off the team at the moment a manager gives that technician's visit to somebody else. Both tidy the notes the
# technician cannot open any more; the removal did so before it asked for the visits, and the two waited for each other (0109). The first session holds
# the visit alone, as "Assign" does, and gives it away only when the removal is already waiting
rm -f "${T:?}"/*.pid; onteam
q "set session_replication_role = replica; insert into public.company_members (company_id, profile_id, role) values ('$CO', '$TECH2', 'technician') on conflict do nothing; update public.pros set company_id = '$CO', status = 'verified' where id = '$TECH2'; delete from public.bookings where pro_id in ('$TECH', '$TECH2') and starts_at > now() and status <> 'done';" >/dev/null
B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, company_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UD', '$CO', '$TECH', 'faucet-replacement', 'confirmed', 'office', 350, '62 Race St, San Mateo, CA 94401', $(at 8 10)) returning id;")
[ -n "$B" ] || fail "could not make the visit for case 62"
q "insert into public.notifications (user_id, body, link) values ('$TECH', 'About the visit of case 62', '/orders/$B');" >/dev/null
{ me a; echo "begin; select 1 from public.pros where id = '$TECH2' for share; select 1 from public.bookings where id = '$B' for update; select pg_sleep(3);"; as "$OWNER"; echo "select public.office_assign('$B', '$TECH2', null, $(at 8 10)); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$OWNER"; echo "select public.company_remove_member('$CO', '$TECH');"; } | $P >/dev/null 2>"$T/x" &
waited a b "the removal did not wait for the visit:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled \"Assign\" or the removal as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" "$T/x" && fail "\"Assign\" or the removal failed: $(cat "$T/w" "$T/x")"
[ "$(q "select (select status || ',' || (pro_id = '$TECH2') from public.bookings where id = '$B') || ',' || (select count(*) from public.company_members where company_id = '$CO' and profile_id = '$TECH') || ',' || (select count(*) from public.notifications where user_id = '$TECH' and link = '/orders/$B')")" = 'confirmed,true,0,0' ] \
  || fail "the visit, the team or the notes are not as they should be: $(q "select (select status || ',' || coalesce(pro_id::text, 'nobody') from public.bookings where id = '$B') || ',' || (select count(*) from public.company_members where company_id = '$CO' and profile_id = '$TECH') || ',' || (select count(*) from public.notifications where user_id = '$TECH' and link = '/orders/$B')")"
echo "ok  a technician is taken off the team at the moment their visit goes to somebody else: the removal waits, both finish, and no note leads to that visit (0109)"

# 63) a pro opens the personal link of a colleague at the moment that colleague presses "Add as a friend" on their page. The link wrote one side of the
# friendship and then wanted the lock the request held, while the request waited for that very row: the database cancelled one of the two as a deadlock.
# Now the link takes the lock of the pair first (0111). A third session holds the row of the colleague, so that the link stands still behind its first side
# (the "yes" to the link is there already, from before the check, so that nothing else asks for that row earlier)
rm -f "${T:?}"/*.pid
q "set session_replication_role = replica; update public.pros set status = 'verified' where id in ($F60); delete from public.pro_contacts where pro_id in ($F60) and colleague_id in ($F60); delete from public.friend_asks where from_id in ($F60) and to_id in ($F60); delete from public.user_blocks where user_id in ($F60) and blocked_id in ($F60); delete from public.pro_link_yes where pro_id in ($F60) and by_id in ($F60); insert into public.pro_links (pro_id, code) values ('$MIKE', 'RACEBANK63') on conflict (pro_id) do update set code = 'RACEBANK63'; insert into public.pro_link_yes (pro_id, by_id) values ('$HOST', '$MIKE');" >/dev/null
{ me a; echo "begin; select 1 from public.pros where id = '$MIKE' for update; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$HOST"; echo "select public.accept_pro_link('RACEBANK63');"; } | $P >"$T/z" 2>"$T/x" &
waited a b "the link did not wait for the row of the colleague:" "$T/x"
{ me c; mid a; as "$MIKE"; echo "insert into public.pro_contacts (pro_id, colleague_id) values ('$MIKE', '$HOST') on conflict do nothing;"; } | $P >/dev/null 2>"$T/y" &
waited b c "\"Add as a friend\" did not wait for the link:" "$T/y"
wait || true
grep -q 'NO OVERLAP' "$T/x" "$T/y" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" "$T/y" && fail "the database cancelled the link or the request as a deadlock: $(cat "$T/w" "$T/x" "$T/y")"
grep -q 'ERROR' "$T/w" "$T/x" "$T/y" && fail "the link or the request failed: $(cat "$T/w" "$T/x" "$T/y")"
[ "$(friends60),$(q "select count(*) from public.pro_link_yes where pro_id = '$HOST' and by_id = '$MIKE' and done_at is not null")" = 'asked accepted,1' ] || fail "the two are not friends, or the link is not done: $(friends60)"
q "set session_replication_role = replica; delete from public.pro_contacts where pro_id in ($F60) and colleague_id in ($F60); delete from public.friend_asks where from_id in ($F60) and to_id in ($F60); delete from public.pro_link_yes where pro_id in ($F60) and by_id in ($F60);" >/dev/null
echo "ok  a personal link and \"Add as a friend\" of the same moment: the request waits, the two are friends, no deadlock (0111)"

# 64) one license number stands on two cards, and the administrator confirms both at the same moment, in two windows. Each asked whether another checked
# page has the number before either had it, so both were confirmed and nobody was told. Now the second one waits, sees the first, and is not confirmed (0112)
rm -f "${T:?}"/*.pid
q "set session_replication_role = replica; update public.pros set status = 'verified', license_no = '1000064', license_status = 'pending' where id in ('$MIKE', '$HOST'); update public.pros set license_no = null, license_status = 'none' where license_no in ('1000064', '01000064') and id not in ('$MIKE', '$HOST');" >/dev/null
{ me a; as "$UE"; echo "begin; select public.license_answer('$MIKE', '1000064', true, null, '{}'); select pg_sleep(3); commit;"; } | $P >"$T/v" 2>"$T/w" &
held a
{ me b; mid a; as "$UE"; echo "select 'said ' || (public.license_answer('$HOST', '1000064', true, null, '{}') ->> 'said');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the second confirmation did not wait for the first:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "one of the two confirmations failed: $(cat "$T/w" "$T/x")"
grep -q '^said twin$' "$T/y" || fail "the second card did not hear of the first page: $(cat "$T/y")"
[ "$(q "select (select license_status from public.pros where id = '$MIKE') || ',' || (select license_status from public.pros where id = '$HOST')")" = 'verified,pending' ] || fail "the two pages are not as they should be: $(q "select (select license_status from public.pros where id = '$MIKE') || ',' || (select license_status from public.pros where id = '$HOST')")"
q "set session_replication_role = replica; update public.pros set license_no = '1000044', license_status = 'verified' where id = '$MIKE'; update public.pros set license_no = null, license_status = 'none' where id = '$HOST';" >/dev/null
echo "ok  one license number on two cards, confirmed at the same moment in two windows: the second waits, is not confirmed, and names the first page (0112)"

# 65) a technician names the sum at the client's door at the moment the page of the company is being stopped. The stop holds the company and then its
# visits; the sum held the visit and then asked for the company, so the database cancelled one of the two as a deadlock (0109). The first session holds the
# company alone, as the first step of the stop does, and asks for the visit only when the sum is already waiting
rm -f "${T:?}"/*.pid; onteam
q "set session_replication_role = replica; update public.companies set status = 'verified' where id = '$CO'; delete from public.bookings where pro_id = '$TECH' and starts_at > now() and status <> 'done'; delete from public.quotes where pro_id = '$TECH' and title = 'Case 65';" >/dev/null
B=$(q "set session_replication_role = replica; insert into public.bookings (client_id, company_id, pro_id, service_id, status, chosen_by, price_estimate, address, starts_at) values ('$UD', '$CO', '$TECH', 'faucet-replacement', 'confirmed', 'office', 150, '65 Race St, San Mateo, CA 94401', $(at 9 10)) returning id;")
[ -n "$B" ] || fail "could not make the visit for case 65"
{ me a; echo "begin; select 1 from public.companies where id = '$CO' for no key update; select pg_sleep(3); select 1 from public.bookings where id = '$B' for update; commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$TECH"; echo "select public.send_agreed_sum('$B', 'Case 65', 180, gen_random_uuid());"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the sum did not wait for the company that is being stopped:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -qi 'deadlock' "$T/w" "$T/x" && fail "the database cancelled the stop or the sum as a deadlock: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the stop or the sum failed: $(cat "$T/w" "$T/x")"
[ "$(q "select count(*) from public.quotes where booking_id = '$B' and status = 'sent' and total = 180 and company_id = '$CO'")" = 1 ] || fail "the sum did not go out after the wait"
q "set session_replication_role = replica; delete from public.quotes where booking_id = '$B'; delete from public.bookings where id = '$B';" >/dev/null
echo "ok  a sum named at the door while the page of the company is being stopped: it waits for the company before it holds the visit, no deadlock (0109)"

# 66) a client says yes to the quote of a pro on their own at the moment that pro joins a company. The yes made the job one of the company: its office read
# the job of a client who had never heard of it (0109). The join first: the yes waits and is refused; the yes first: the join waits, and the job stays private
P66=00000000-0000-0000-0000-000000000b66; C66=40000000-0000-0000-0000-000000000b66
q "insert into auth.users (id, email) values ('$P66', 'case66@x'), ('$UD', 'ud62@t.co') on conflict do nothing;" >/dev/null
alone66() { q "set session_replication_role = replica; insert into public.pros (id, slug, display_name, trade, status, license_status) values ('$P66', 'case-sixty-six', 'Case Sixtysix', 'plumbing', 'verified', 'none') on conflict do nothing; update public.pros set company_id = null, status = 'verified' where id = '$P66'; delete from public.company_members where profile_id = '$P66'; delete from public.quotes where pro_id = '$P66'; delete from public.bookings where pro_id = '$P66'; delete from public.company_invites where code = 'case-66'; insert into public.company_invites (code, company_id, role) values ('case-66', '$CO', 'technician'); insert into public.conversations (id, client_id, pro_id) values ('$C66', '$UD', '$P66') on conflict do nothing;" >/dev/null
  { as "$P66"; echo "select 'quote ' || public.send_quote('$C66', 'Case 66', '[{\"kind\":\"labor\",\"label\":\"Work\",\"amount\":180}]');"; } | $P | sed -n 's/^quote //p'; }
rm -f "${T:?}"/*.pid; Q66=$(alone66); [ -n "$Q66" ] || fail "could not make the quote for case 66"
{ me a; as "$P66"; echo "begin; select public.accept_invite('case-66'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$UD"; echo "select public.accept_quote('$Q66');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the yes did not wait for the pro who joins a company:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the pro could not join: $(cat "$T/w")"
grep -q 'quote is no longer open' "$T/x" || fail "the quote of a pro on their own became a job of the company: $(cat "$T/x")"
[ "$(q "select status || ',' || closed_why || ',' || (select count(*) from public.bookings where pro_id = '$P66') from public.quotes where id = '$Q66'")" = 'closed,joined,0' ] || fail "the quote is not closed as it should be: $(q "select status || ',' || coalesce(closed_why, '-') from public.quotes where id = '$Q66'")"
rm -f "${T:?}"/*.pid; Q66=$(alone66)
{ me a; as "$UD"; echo "begin; select public.accept_quote('$Q66'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$P66"; echo "select public.accept_invite('case-66');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the pro who joins did not wait for the yes:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the yes or the join failed: $(cat "$T/w" "$T/x")"
[ "$(q "select (select status from public.quotes where id = '$Q66') || ',' || (select coalesce(company_id::text, 'private') from public.bookings where pro_id = '$P66') || ',' || (select company_id from public.pros where id = '$P66')")" = "accepted,private,$CO" ] \
  || fail "the job of the yes is not the pro's own: $(q "select coalesce(company_id::text, 'private') from public.bookings where pro_id = '$P66'")"
q "set session_replication_role = replica; delete from public.company_members where profile_id = '$P66'; update public.pros set company_id = null where id = '$P66'; update public.bookings set status = 'done' where pro_id = '$P66';" >/dev/null
echo "ok  a yes to the quote of a pro on their own at the moment the pro joins a company: the yes waits and is refused, or the join waits and the job stays private (0109)"

# 67) a client closes the account in one tab and says yes to a quote, or orders a visit, in another at the same moment. The closing had looked for open
# orders before the yes wrote one, and somebody who was gone had a visit ahead (0109). The closing first: the yes and the request are refused; the yes
# first: the closing waits, finds the open order and is refused. And a quote sent at that moment does not wait for the yes of nobody
X67=00000000-0000-0000-0000-000000000c67; Y67=00000000-0000-0000-0000-000000000d67; CX67=40000000-0000-0000-0000-000000000c67; CY67=40000000-0000-0000-0000-000000000d67
q "insert into auth.users (id, email, raw_user_meta_data) values ('$X67', 'x67@t.co', '{\"full_name\":\"Xen Close\"}'), ('$Y67', 'y67@t.co', '{\"full_name\":\"Yan Close\"}') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; update public.pros set status = 'verified', accepting = true where id = '$MIKE'; delete from public.refusals where pro_id = '$MIKE'; insert into public.conversations (id, client_id, pro_id) values ('$CX67', '$X67', '$MIKE'), ('$CY67', '$Y67', '$MIKE') on conflict do nothing;" >/dev/null
send67() { { as "$MIKE"; echo "select 'quote ' || public.send_quote('$1', 'Case 67', '[{\"kind\":\"labor\",\"label\":\"Work\",\"amount\":180}]');"; } | $P | sed -n 's/^quote //p'; }
QX=$(send67 "$CX67"); QY=$(send67 "$CY67"); [ -n "$QX" ] && [ -n "$QY" ] || fail "could not make the quotes for case 67"
rm -f "${T:?}"/*.pid
{ me a; as "$X67"; echo "begin; select public.delete_my_account(); select pg_sleep(4); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$X67"; echo "select public.accept_quote('$QX');"; } | $P >"$T/y" 2>"$T/x" &
{ me c; mid a; as "$X67"; echo "insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, starts_at, address) values ('$X67', '$MIKE', 'faucet-replacement', 'requested', 'client', $(at 11 10), '67 Race St, San Mateo, CA 94401');"; } | $P >"$T/y2" 2>"$T/x2" &
{ me d; mid a; as "$MIKE"; echo "select public.send_quote('$CX67', 'Case 67 more', '[{\"kind\":\"labor\",\"label\":\"Work\",\"amount\":190}]', separate => true);"; } | $P >"$T/y3" 2>"$T/x3" &
waited a b "the yes did not wait for the account that is being closed:" "$T/x"
wait || true
cat "$T/x" "$T/x2" "$T/x3" | grep -q 'NO OVERLAP' && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the account could not be closed: $(cat "$T/w")"
grep -q 'not your quote' "$T/x" || fail "a closed account said yes to a quote: $(cat "$T/x")"
grep -q 'account closed' "$T/x2" || fail "a closed account ordered a visit: $(cat "$T/x2")"
grep -q 'account closed' "$T/x3" || fail "a quote went to an account that was being closed: $(cat "$T/x3")"
[ "$(q "select (select count(*) from public.bookings where client_id = '$X67') || ',' || (select count(*) from public.quotes where client_id = '$X67' and status = 'sent') || ',' || (select closed_why from public.quotes where id = '$QX')")" = '0,0,account' ] || fail "something of a closed account is still open"
rm -f "${T:?}"/*.pid
{ me a; as "$Y67"; echo "begin; select public.accept_quote('$QY'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$Y67"; echo "select public.delete_my_account();"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the closing did not wait for the yes:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the yes failed: $(cat "$T/w")"
grep -q 'account: open orders' "$T/x" || fail "an account was closed over a visit that had just been agreed: $(cat "$T/x")"
q "set session_replication_role = replica; update public.bookings set status = 'cancelled' where client_id = '$Y67';" >/dev/null
echo "ok  an account closed in one tab and a yes, a request or a new quote in another at the same moment: one waits for the other, and nobody who is gone has an open order (0109)"

# 68) a pro sends a bill at the moment its client closes the account in another tab. The closing had looked for unpaid bills before the bill was there, and it
# stood unpaid, sent to somebody who was gone, while the office read that it went out (0109). The bill first: the closing waits, finds it and is refused; the
# closing first: the bill waits, is issued, and the office reads that nothing went out
X68=00000000-0000-0000-0000-000000000c68; Y68=00000000-0000-0000-0000-000000000d68; BX68=50000000-0000-0000-0000-000000000c68; BY68=50000000-0000-0000-0000-000000000d68
IX68=60000000-0000-0000-0000-000000000c68; IY68=60000000-0000-0000-0000-000000000d68
q "insert into auth.users (id, email, raw_user_meta_data) values ('$X68', 'x68@t.co', '{\"full_name\":\"Xen Bill\"}'), ('$Y68', 'y68@t.co', '{\"full_name\":\"Yan Bill\"}') on conflict do nothing;" >/dev/null
onteam "$TECH"
q "set session_replication_role = replica; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, started_at, done_at, hours, address) values
 ('$BX68', '$X68', '$TECH', '$CO', 'faucet-replacement', 'done', 'client', now() - interval '2 days', now() - interval '2 days', now() - interval '47 hours', 2, '68 Race St, San Mateo, CA 94401'),
 ('$BY68', '$Y68', '$TECH', '$CO', 'faucet-replacement', 'done', 'client', now() - interval '2 days', now() - interval '2 days', now() - interval '47 hours', 2, '68 Race St, San Mateo, CA 94401') on conflict do nothing;" >/dev/null
draft68() { { as "$TECH"; echo "insert into public.invoices (id, booking_id, created_by, status, items) values ('$1', '$2', auth.uid(), 'draft', '[{\"kind\": \"labor\", \"description\": \"Faucet\", \"qty\": 1, \"price\": 120}]');"; } | $P >/dev/null 2>"$T/x" || fail "could not write the bill for case 68: $(cat "$T/x")"; }
draft68 "$IX68" "$BX68"; draft68 "$IY68" "$BY68"
q "delete from public.notifications where user_id = '$OWNER';" >/dev/null
rm -f "${T:?}"/*.pid
{ me a; as "$X68"; echo "begin; select public.delete_my_account(); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$TECH"; echo "update public.invoices set status = 'sent' where id = '$IX68';"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the bill did not wait for the account that is being closed:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the closing or the bill failed: $(cat "$T/w" "$T/x")"
[ "$(q "select (select status from public.invoices where id = '$IX68') || ',' || (select count(*) from public.notifications where user_id = '$X68') || ',' || (select count(*) from public.notifications where user_id = '$OWNER' and body like '% issued invoice % so nothing went out%') || ',' || (select count(*) from public.notifications where user_id = '$OWNER' and body like '% sent invoice %')")" = 'sent,0,1,0' ] \
  || fail "the office read that a bill went to a closed account: $(q "select string_agg(body, ' / ') from public.notifications where user_id = '$OWNER'")"
rm -f "${T:?}"/*.pid
{ me a; as "$TECH"; echo "begin; update public.invoices set status = 'sent' where id = '$IY68'; select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$Y68"; echo "select public.delete_my_account();"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the closing did not wait for the bill:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the bill failed: $(cat "$T/w")"
grep -q 'account: unpaid bills' "$T/x" || fail "an account was closed over a bill that had just been sent: $(cat "$T/x")"
q "set session_replication_role = replica; delete from public.invoices where booking_id in ('$BX68', '$BY68'); delete from public.notifications where user_id in ('$OWNER', '$Y68'); delete from public.bookings where id in ('$BX68', '$BY68');" >/dev/null
echo "ok  a bill sent at the moment its client closes the account: the closing waits and is refused, or the bill waits and the office reads that nothing went out (0109)"

# 69) a pro rates a client at the moment the client closes the account in another tab. The closing had taken away the marks that were there, and the new one stood about
# "Former client" for good (0109). The closing first: the rating waits and is refused; the rating first: the closing waits and takes it away with the others
X69=00000000-0000-0000-0000-000000000c69; Y69=00000000-0000-0000-0000-000000000d69; BX69=50000000-0000-0000-0000-000000000c69; BY69=50000000-0000-0000-0000-000000000d69
q "insert into auth.users (id, email, raw_user_meta_data) values ('$X69', 'x69@t.co', '{\"full_name\":\"Xia Rated\"}'), ('$Y69', 'y69@t.co', '{\"full_name\":\"Yul Rated\"}') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; update public.pros set status = 'verified' where id = '$MIKE'; insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, started_at, done_at, client_confirmed_at, hours, address) values
 ('$BX69', '$X69', '$MIKE', 'faucet-replacement', 'done', 'client', now() - interval '2 days', now() - interval '2 days', now() - interval '47 hours', now() - interval '46 hours', 2, '69 Race St, San Mateo, CA 94401'),
 ('$BY69', '$Y69', '$MIKE', 'faucet-replacement', 'done', 'client', now() - interval '2 days', now() - interval '2 days', now() - interval '47 hours', now() - interval '46 hours', 2, '69 Race St, San Mateo, CA 94401') on conflict do nothing;" >/dev/null
rate69() { echo "insert into public.client_ratings (booking_id, pro_id, client_id, agreements, access, payment) values ('$1', auth.uid(), '$2', 2, 2, 2);"; }
rm -f "${T:?}"/*.pid
{ me a; as "$X69"; echo "begin; select public.delete_my_account(); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; rate69 "$BX69" "$X69"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the rating did not wait for the account that is being closed:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the closing failed: $(cat "$T/w")"
grep -q 'account closed: this client closed the account' "$T/x" || fail "an account that is closed was rated: $(cat "$T/x")"
rm -f "${T:?}"/*.pid
{ me a; as "$MIKE"; echo "begin; $(rate69 "$BY69" "$Y69") select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$Y69"; echo "select public.delete_my_account();"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the closing did not wait for the rating:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the rating or the closing failed: $(cat "$T/w" "$T/x")"
[ "$(q "select count(*) from public.client_ratings where client_id in ('$X69', '$Y69')")" = 0 ] || fail "a mark about a closed account stayed"
q "set session_replication_role = replica; delete from public.bookings where id in ('$BX69', '$BY69');" >/dev/null
echo "ok  a rating of a client at the moment they close the account: it waits and is refused, or it goes with the account (0109)"

# 70) a pro deletes a photo of a job at the moment its client agrees to show it, or reports a problem of the job. The page had asked about both when it was drawn, and nobody asked
# again (0109). The client first: the deletion waits and is refused; the deletion first: the client's yes waits and is told that the photos changed
X70=00000000-0000-0000-0000-000000000c70; BX70=50000000-0000-0000-0000-000000000c70; BY70=50000000-0000-0000-0000-000000000d70; BZ70=50000000-0000-0000-0000-000000000e70
PX70=60000000-0000-0000-0000-000000000c70; PY70=60000000-0000-0000-0000-000000000d70; PZ70=60000000-0000-0000-0000-000000000e70
q "insert into auth.users (id, email, raw_user_meta_data) values ('$X70', 'x70@t.co', '{\"full_name\":\"Xara Home\"}') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; update public.pros set status = 'verified' where id = '$MIKE'; insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, started_at, done_at, hours, address, photos_asked_at) values
 ('$BX70', '$X70', '$MIKE', 'faucet-replacement', 'done', 'client', now() - interval '2 days', now() - interval '2 days', now() - interval '47 hours', 2, '70 Race St, San Mateo, CA 94401', now() - interval '1 hour'),
 ('$BY70', '$X70', '$MIKE', 'faucet-replacement', 'done', 'client', now() - interval '3 days', now() - interval '3 days', now() - interval '71 hours', 2, '70 Race St, San Mateo, CA 94401', now() - interval '1 hour'),
 ('$BZ70', '$X70', '$MIKE', 'faucet-replacement', 'done', 'client', now() - interval '4 days', now() - interval '4 days', now() - interval '95 hours', 2, '70 Race St, San Mateo, CA 94401', now() - interval '1 hour') on conflict do nothing;
 insert into public.pro_photos (id, pro_id, booking_id, url, kind, public) values ('$PX70', '$MIKE', '$BX70', '/x70.jpg', 'after', false), ('$PY70', '$MIKE', '$BY70', '/y70.jpg', 'after', false), ('$PZ70', '$MIKE', '$BZ70', '/z70.jpg', 'after', false) on conflict do nothing;" >/dev/null
pic70() { q "select count(*) || ',' || coalesce(bool_or(agreed)::text, '-') from public.pro_photos where id = '$1'"; }
rm -f "${T:?}"/*.pid
{ me a; as "$X70"; echo "begin; select public.answer_job_photos('$BX70', true, array['$PX70'::uuid]); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; echo "select public.delete_job_photo('$PX70');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the deletion did not wait for the client's yes:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the client's yes failed: $(cat "$T/w")"
grep -q 'photo stays: the client agreed to show it' "$T/x" || fail "a photo the client had just agreed to show was deleted: $(cat "$T/x" "$T/y")"
[ "$(pic70 "$PX70")" = '1,true' ] || fail "the photo the client agreed to is not there: $(pic70 "$PX70")"
rm -f "${T:?}"/*.pid
{ me a; as "$X70"; echo "begin; insert into public.problems (booking_id, reporter_id, kind, body) values ('$BY70', auth.uid(), 'quality', 'The new faucet drips'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; echo "select public.delete_job_photo('$PY70');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the deletion did not wait for the client's report:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the client's report failed: $(cat "$T/w")"
grep -q 'photo stays: a problem of the job is open' "$T/x" || fail "a photo of a job with a new problem was deleted: $(cat "$T/x" "$T/y")"
[ "$(pic70 "$PY70")" = '1,false' ] || fail "the photo of the job with a problem is not there: $(pic70 "$PY70")"
rm -f "${T:?}"/*.pid
{ me a; as "$MIKE"; echo "begin; select public.delete_job_photo('$PZ70'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$X70"; echo "select public.answer_job_photos('$BZ70', true, array['$PZ70'::uuid]);"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the client's yes did not wait for the deletion:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the deletion failed: $(cat "$T/w")"
grep -q 'photos: ' "$T/x" || fail "a yes to a photo that was gone was taken: $(cat "$T/x" "$T/y")"
[ "$(pic70 "$PZ70"),$(q "select (photos_asked_at is null)::text || ',' || coalesce(photos_ok::text, 'none') from public.bookings where id = '$BZ70'")" = '0,-,true,none' ] || fail "the question about a deleted photo stands: $(pic70 "$PZ70")"
q "set session_replication_role = replica; delete from public.problems where booking_id = '$BY70'; delete from public.pro_photos where id in ('$PX70', '$PY70', '$PZ70'); delete from public.job_photo_files where booking_id in ('$BX70', '$BY70', '$BZ70'); delete from public.bookings where id in ('$BX70', '$BY70', '$BZ70');" >/dev/null
echo "ok  a job photo deleted at the moment the client agrees to show it or reports a problem: it waits and stays, or the client's yes waits and is told (0109)"

# 71) a pro puts a job on their list at the moment a visit of that very kind is being finished: the visit was counted by neither of the two (0109). Now one waits for the other, and
# the number on the list is that of the finished visits, whichever came first
X71=00000000-0000-0000-0000-000000000c71; BX71=50000000-0000-0000-0000-000000000c71; BY71=50000000-0000-0000-0000-000000000d71
q "insert into auth.users (id, email, raw_user_meta_data) values ('$X71', 'x71@t.co', '{\"full_name\":\"Xena Home\"}') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; update public.pros set status = 'verified' where id = '$MIKE'; delete from public.pro_services where pro_id = '$MIKE' and service_id in ('toilet-reseal-wax-ring', 'running-toilet-repair'); insert into public.bookings (id, client_id, pro_id, service_id, status, chosen_by, starts_at, started_at, hours, address) values
 ('$BX71', '$X71', '$MIKE', 'toilet-reseal-wax-ring', 'in_progress', 'client', now() - interval '2 hours', now() - interval '2 hours', 2, '71 Race St, San Mateo, CA 94401'),
 ('$BY71', '$X71', '$MIKE', 'running-toilet-repair', 'in_progress', 'client', now() - interval '6 hours', now() - interval '6 hours', 2, '71 Race St, San Mateo, CA 94401') on conflict do nothing;" >/dev/null
count71() { q "select coalesce((select jobs_count from public.pro_services where pro_id = '$MIKE' and service_id = '$1'), -1) || ',' || (select count(*) from public.bookings where pro_id = '$MIKE' and service_id = '$1' and status = 'done')"; }
rm -f "${T:?}"/*.pid
{ me a; as "$MIKE"; echo "begin; select public.set_booking_status('$BX71', 'done'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; echo "insert into public.pro_services (pro_id, service_id) values (auth.uid(), 'toilet-reseal-wax-ring');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the new job on the list did not wait for the visit that was being finished:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the end of the visit or the new job failed: $(cat "$T/w" "$T/x")"
C71=$(count71 toilet-reseal-wax-ring); [ "${C71%,*}" = "${C71#*,}" ] && [ "${C71%,*}" -ge 1 ] || fail "a visit finished beside the new job on the list is not counted (on the list, finished): $C71"
rm -f "${T:?}"/*.pid
{ me a; as "$MIKE"; echo "begin; insert into public.pro_services (pro_id, service_id) values (auth.uid(), 'running-toilet-repair'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; echo "select public.set_booking_status('$BY71', 'done');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the end of the visit did not wait for the new job on the list:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the new job or the end of the visit failed: $(cat "$T/w" "$T/x")"
C71=$(count71 running-toilet-repair); [ "${C71%,*}" = "${C71#*,}" ] && [ "${C71%,*}" -ge 1 ] || fail "a visit finished right after its job was put on the list is not counted (on the list, finished): $C71"
q "set session_replication_role = replica; delete from public.pro_services where pro_id = '$MIKE' and service_id in ('toilet-reseal-wax-ring', 'running-toilet-repair'); delete from public.booking_events where booking_id in ('$BX71', '$BY71'); delete from public.bookings where id in ('$BX71', '$BY71');" >/dev/null
echo "ok  a job put on the list at the moment a visit of its kind is finished: counted once, whichever came first (0109)"

# 72) the office asks a client about another technician at the very moment one of the two blocks the other: the question was seen by neither, and stood beside the block, where a yes is
# refused (0109). The question first: the block waits, finds it and ends it; the block first: the office waits and is refused
UQ=00000000-0000-0000-0000-000000000c72; BX72=50000000-0000-0000-0000-000000000c72; BY72=50000000-0000-0000-0000-000000000d72
q "insert into auth.users (id, email, raw_user_meta_data) values ('$UQ', 'x72@t.co', '{\"full_name\":\"Xoe Home\"}') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; delete from public.user_blocks where user_id = '$UQ' or blocked_id = '$UQ'; insert into public.company_members (company_id, profile_id, role) values ('$CO', '$TECH', 'technician'), ('$CO', '$TECH2', 'technician'), ('$CO', '$OWNER', 'owner') on conflict do nothing;
 update public.pros set company_id = '$CO', status = 'verified' where id in ('$TECH', '$TECH2'); update public.companies set status = 'verified' where id = '$CO';
 insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, hours, address) values
 ('$BX72', '$UQ', '$TECH', '$CO', 'faucet-replacement', 'confirmed', 'client', $(at 11 10), 2, '72 Race St, San Mateo, CA 94401'), ('$BY72', '$UQ', '$TECH', '$CO', 'faucet-replacement', 'confirmed', 'client', $(at 12 10), 2, '72 Race St, San Mateo, CA 94401') on conflict do nothing;" >/dev/null
ask72() { echo "select public.office_assign('$1', '$TECH2', null, (select starts_at from public.bookings where id = '$1'), '$TECH');"; }
state72() { q "select coalesce(b.swap_proposed_pro::text, 'nobody') || ',' || (select count(*) from public.booking_events e where e.booking_id = b.id and e.type = 'swap_off') || ',' || (select count(*) from public.notifications n where n.user_id = b.client_id and n.link = '/orders/' || b.id and n.body like '%no longer asks to change your technician.%') from public.bookings b where b.id = '$1'"; }
rm -f "${T:?}"/*.pid
{ me a; as "$OWNER"; echo "begin; $(ask72 "$BX72") select pg_sleep(3); commit;"; } | $P >"$T/v" 2>"$T/w" &
held a
{ me b; mid a; as "$UQ"; echo "insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), '$TECH2');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the block did not wait for the question of the office:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the question or the block failed: $(cat "$T/w" "$T/x")"
[ "$(state72 "$BX72")" = 'nobody,1,1' ] || fail "a question about a technician stands beside a block of the same moment (asked about, ended, client told): $(state72 "$BX72")"
q "delete from public.user_blocks where user_id = '$UQ';" >/dev/null
rm -f "${T:?}"/*.pid
{ me a; as "$TECH2"; echo "begin; insert into public.user_blocks (user_id, blocked_id) values (auth.uid(), '$UQ'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$OWNER"; ask72 "$BY72"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the question of the office did not wait for the block:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the block failed: $(cat "$T/w")"
grep -q 'technician barred: ' "$T/x" && [ "$(state72 "$BY72")" = 'nobody,0,0' ] || fail "the office asked about a technician who was blocking the client: $(cat "$T/x") $(state72 "$BY72")"
q "set session_replication_role = replica; delete from public.user_blocks where user_id in ('$UQ', '$TECH2') and blocked_id in ('$UQ', '$TECH2'); delete from public.booking_events where booking_id in ('$BX72', '$BY72'); delete from public.bookings where id in ('$BX72', '$BY72');" >/dev/null
echo "ok  the office asks about a technician at the moment of a block between them and the client: the question goes, or is not asked (0109)"

# 73) the office takes a technician off the team at the moment they finish the visit they are on, with a question about its photos open: each of the two saw the other as it was before, and
# the client's unread note led to an order that asks nothing (0109). Now one waits for the other, and the question goes either way
UF=00000000-0000-0000-0000-000000000c73; BX73=50000000-0000-0000-0000-000000000c73; BY73=50000000-0000-0000-0000-000000000d73
q "insert into auth.users (id, email, raw_user_meta_data) values ('$UF', 'x73@t.co', '{\"full_name\":\"Xiu Home\"}') on conflict do nothing;" >/dev/null
job73() { onteam; q "set session_replication_role = replica; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, started_at, hours, address, photos_asked_at) values
 ('$1', '$UF', '$TECH', '$CO', 'faucet-replacement', 'in_progress', 'client', now() - interval '2 hours', now() - interval '2 hours', 2, '73 Race St, San Mateo, CA 94401', now() - interval '10 minutes') on conflict do nothing;
 insert into public.notifications (user_id, body, link) values ('$UF', 'Race Tech asks to show the photos of your job on their page. You decide.', '/orders/$1#photos');" >/dev/null; }
left73() { q "select b.status || ',' || (select count(*) from public.notifications n where n.user_id = b.client_id and n.read_at is null and n.link = '/orders/' || b.id || '#photos') || ',' || (select count(*) from public.company_members m where m.company_id = b.company_id and m.profile_id = b.pro_id) || case when b.photos_asked_at is null then '' else ',asked' end from public.bookings b where b.id = '$1'"; }
job73 "$BX73"; rm -f "${T:?}"/*.pid
{ me a; as "$OWNER"; echo "begin; select public.company_remove_member('$CO', '$TECH'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$TECH"; echo "select public.set_booking_status('$BX73', 'done');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the end of the visit did not wait for the removal from the team:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the removal or the end of the visit failed: $(cat "$T/w" "$T/x")"
[ "$(left73 "$BX73")" = 'done,0,0' ] || fail "the question about photos stands after a removal beside the end of the visit (status, notes, on the team): $(left73 "$BX73")"
job73 "$BY73"; rm -f "${T:?}"/*.pid
{ me a; as "$TECH"; echo "begin; select public.set_booking_status('$BY73', 'done'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$OWNER"; echo "select public.company_remove_member('$CO', '$TECH');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the removal from the team did not wait for the end of the visit:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the end of the visit or the removal failed: $(cat "$T/w" "$T/x")"
[ "$(left73 "$BY73")" = 'done,0,0' ] || fail "the question about photos stands after the end of a visit beside a removal (status, notes, on the team): $(left73 "$BY73")"
q "set session_replication_role = replica; delete from public.notifications where user_id = '$UF'; delete from public.booking_events where booking_id in ('$BX73', '$BY73'); delete from public.bookings where id in ('$BX73', '$BY73');" >/dev/null; onteam
echo "ok  a technician taken off the team at the moment they finish their visit: their question about its photos goes, whichever came first (0109)"

# 74) a row of a pro's list is changed into another job (past the pages) at the moment a visit of the old job is being finished: the end of the visit held the count and waited for the row,
# the change held the row and waited for the count (0109). Now the change is refused at once, and the visit is finished
q "set session_replication_role = replica; delete from public.pro_services where pro_id = '$MIKE' and service_id in ('toilet-reseal-wax-ring', 'running-toilet-repair'); insert into public.pro_services (pro_id, service_id) values ('$MIKE', 'toilet-reseal-wax-ring');" >/dev/null
rm -f "${T:?}"/*.pid
{ me a; echo "begin; select pg_advisory_xact_lock(hashtextextended('nf_jobs:' || '$MIKE', 0)); select pg_sleep(2); update public.pro_services set price = 74 where pro_id = '$MIKE' and service_id = 'toilet-reseal-wax-ring'; commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$MIKE"; echo "update public.pro_services set service_id = 'running-toilet-repair' where pro_id = auth.uid() and service_id = 'toilet-reseal-wax-ring';"; } | $P >"$T/y" 2>"$T/x" &
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'deadlock' "$T/w" "$T/x" && fail "the end of a visit and a change of the list stopped one another: $(cat "$T/w" "$T/x")"
grep -q 'ERROR' "$T/w" && fail "the end of the visit failed: $(cat "$T/w")"
grep -q 'busy: ' "$T/x" || fail "the change of the list did not say that it is busy: $(cat "$T/x" "$T/y")"
[ "$(q "select string_agg(service_id || ' ' || price::int, ',') from public.pro_services where pro_id = '$MIKE' and service_id in ('toilet-reseal-wax-ring', 'running-toilet-repair')")" = 'toilet-reseal-wax-ring 74' ] || fail "the pro's list is not as the finished visit left it"
q "set session_replication_role = replica; delete from public.pro_services where pro_id = '$MIKE' and service_id in ('toilet-reseal-wax-ring', 'running-toilet-repair');" >/dev/null
echo "ok  a row of a pro's list changed into another job while a visit of the old one is finished: refused at once, nobody stops the other (0109)"

# 75) a technician asks the client about the photos of a finished job at the moment the office takes them off the team: the removal did not see the new question, and the client had one that
# no yes could answer (0109). The question first: the removal waits and ends it; the removal first: the technician waits and is refused
UG=00000000-0000-0000-0000-000000000c75; BX75=50000000-0000-0000-0000-000000000c75; BY75=50000000-0000-0000-0000-000000000d75; PX75=60000000-0000-0000-0000-000000000c75; PY75=60000000-0000-0000-0000-000000000d75
q "insert into auth.users (id, email, raw_user_meta_data) values ('$UG', 'x75@t.co', '{\"full_name\":\"Xio Home\"}') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, started_at, done_at, client_confirmed_at, hours, address) values
 ('$BX75', '$UG', '$TECH', '$CO', 'faucet-replacement', 'done', 'client', now() - interval '3 days', now() - interval '3 days', now() - interval '70 hours', now() - interval '69 hours', 2, '75 Race St, San Mateo, CA 94401'),
 ('$BY75', '$UG', '$TECH', '$CO', 'faucet-replacement', 'done', 'client', now() - interval '4 days', now() - interval '4 days', now() - interval '94 hours', now() - interval '93 hours', 2, '75 Race St, San Mateo, CA 94401') on conflict do nothing;
 insert into public.pro_photos (id, pro_id, booking_id, url, kind, public) values ('$PX75', '$TECH', '$BX75', '/x75.jpg', 'after', false), ('$PY75', '$TECH', '$BY75', '/y75.jpg', 'after', false) on conflict do nothing;" >/dev/null
asked75() { q "select (b.photos_asked_at is not null)::text || ',' || (select count(*) from public.notifications n where n.user_id = b.client_id and n.read_at is null and n.link = '/orders/' || b.id || '#photos') || ',' || (select count(*) from public.company_members m where m.company_id = b.company_id and m.profile_id = b.pro_id) from public.bookings b where b.id = '$1'"; }
onteam; rm -f "${T:?}"/*.pid
{ me a; as "$TECH"; echo "begin; select public.ask_job_photos('$BX75'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$OWNER"; echo "select public.company_remove_member('$CO', '$TECH');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the removal from the team did not wait for the question about the photos:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" "$T/x" && fail "the question or the removal failed: $(cat "$T/w" "$T/x")"
[ "$(asked75 "$BX75")" = 'false,0,0' ] || fail "a question that nobody may answer with yes stands after the removal (asked, notes, on the team): $(asked75 "$BX75")"
onteam; rm -f "${T:?}"/*.pid
{ me a; as "$OWNER"; echo "begin; select public.company_remove_member('$CO', '$TECH'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$TECH"; echo "select public.ask_job_photos('$BY75');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the question about the photos did not wait for the removal from the team:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the removal failed: $(cat "$T/w")"
grep -q 'not your job' "$T/x" && [ "$(asked75 "$BY75")" = 'false,0,0' ] || fail "who was being taken off the team could still ask the client: $(cat "$T/x") $(asked75 "$BY75")"
q "set session_replication_role = replica; delete from public.notifications where user_id = '$UG'; delete from public.pro_photos where id in ('$PX75', '$PY75'); delete from public.job_photo_files where booking_id in ('$BX75', '$BY75'); delete from public.bookings where id in ('$BX75', '$BY75');" >/dev/null; onteam
echo "ok  a technician asks about photos of a finished job at the moment they are taken off the team: the question goes, or is not asked (0109)"

# 76) a client closes the account at the moment the office takes the technician off the team who has a question about photos and an open quote with this client: the closing held the quote
# and waited for the visit, the removal held the visit and waited for the quote (0109). A third session holds the quote for a while, so that both are on their way at the same time
UH=00000000-0000-0000-0000-000000000c76; BX76=50000000-0000-0000-0000-000000000c76; CX76=40000000-0000-0000-0000-000000000c76; QX76=70000000-0000-0000-0000-000000000c76
q "insert into auth.users (id, email, raw_user_meta_data) values ('$UH', 'x76@t.co', '{\"full_name\":\"Xander Home\"}') on conflict do nothing;" >/dev/null
q "set session_replication_role = replica; insert into public.bookings (id, client_id, pro_id, company_id, service_id, status, chosen_by, starts_at, started_at, done_at, client_confirmed_at, hours, address, photos, photos_asked_at) values
 ('$BX76', '$UH', '$TECH', '$CO', 'faucet-replacement', 'done', 'client', now() - interval '3 days', now() - interval '3 days', now() - interval '70 hours', now() - interval '69 hours', 2, '76 Race St, San Mateo, CA 94401', '{/x76.jpg}', now() - interval '1 hour') on conflict do nothing;
 insert into public.conversations (id, client_id, pro_id) values ('$CX76', '$UH', '$TECH') on conflict do nothing;
 insert into public.quotes (id, conversation_id, pro_id, client_id, title, lines, total, status, company_id) values ('$QX76', '$CX76', '$TECH', '$UH', 'New sink', '[{\"text\":\"Sink\",\"qty\":1,\"price\":300}]', 300, 'sent', '$CO') on conflict do nothing;" >/dev/null
onteam; rm -f "${T:?}"/*.pid
{ me a; echo "begin; select 1 from public.quotes where id = '$QX76' for update; select pg_sleep(4); commit;"; } | $P >/dev/null 2>"$T/v" &
held a
{ me b; mid a; as "$UH"; echo "select public.delete_my_account();"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the closing of the account did not wait for the quote:" "$T/x"
{ me c; as "$OWNER"; echo "select public.company_remove_member('$CO', '$TECH');"; } | $P >"$T/z" 2>"$T/w" &
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'deadlock' "$T/x" "$T/w" && fail "the closing of an account and a removal from the team stopped one another: $(cat "$T/x" "$T/w")"
grep -q 'ERROR' "$T/x" "$T/w" && fail "the closing or the removal failed: $(cat "$T/x" "$T/w")"
[ "$(q "select (select email like 'deleted-%' from auth.users where id = '$UH')::text || ',' || (select status || ' ' || coalesce(closed_why, '-') from public.quotes where id = '$QX76') || ',' || (select photos::text || ' ' || (photos_asked_at is not null)::text from public.bookings where id = '$BX76') || ',' || (select count(*) from public.company_members where company_id = '$CO' and profile_id = '$TECH')")" = 'true,closed account,{} false,0' ] || fail "the closed account or the removal is not whole"
q "set session_replication_role = replica; delete from public.quotes where id = '$QX76'; delete from public.conversations where id = '$CX76'; delete from public.bookings where id = '$BX76';" >/dev/null; onteam
echo "ok  a client closes the account at the moment the technician with an open quote for them is taken off the team: both are done, one after the other (0109)"

# 77) one person sends the form of a new company in two tabs at the same moment: both looked, both found none, and two companies stood in the administrator's queue, the second one with nobody
# in its team (0109). Now the second one waits for the first and is refused, and the owner is in the team of the one that stands
UI=00000000-0000-0000-0000-000000000c77
q "insert into auth.users (id, email, raw_user_meta_data) values ('$UI', 'x77@t.co', '{\"full_name\":\"Xena Owner\"}') on conflict do nothing;" >/dev/null
rm -f "${T:?}"/*.pid
{ me a; as "$UI"; echo "begin; insert into public.companies (slug, name, trade, status, owner_id, license_no) values ('race-77a', 'Race One Plumbing', 'plumbing', 'pending', '$UI', '1045771'); select pg_sleep(3); commit;"; } | $P >/dev/null 2>"$T/w" &
held a
{ me b; mid a; as "$UI"; echo "insert into public.companies (slug, name, trade, status, owner_id, license_no) values ('race-77b', 'Race Two Plumbing', 'plumbing', 'pending', '$UI', '1045772');"; } | $P >"$T/y" 2>"$T/x" &
waited a b "the second company did not wait for the first one of the same person:" "$T/x"
wait || true
grep -q 'NO OVERLAP' "$T/x" && fail "the two sessions did not overlap (machine too slow?), so this case tested nothing"
grep -q 'ERROR' "$T/w" && fail "the first company was refused: $(cat "$T/w")"
grep -q 'companies_one_owner' "$T/x" || fail "the second company of the same person was not refused: $(cat "$T/x")"
[ "$(q "select string_agg(c.slug || ':' || (select count(*) from public.company_members m where m.company_id = c.id and m.profile_id = c.owner_id and m.role = 'owner'), ',') from public.companies c where c.owner_id = '$UI'")" = 'race-77a:1' ] || fail "two companies of one person, or one without its owner: $(q "select string_agg(slug, ',') from public.companies where owner_id = '$UI'")"
q "set session_replication_role = replica; delete from public.company_members where profile_id = '$UI'; delete from public.companies where owner_id = '$UI';" >/dev/null
echo "ok  two registrations of a company by one person at the same moment: one company, with its owner in the team (0109)"
