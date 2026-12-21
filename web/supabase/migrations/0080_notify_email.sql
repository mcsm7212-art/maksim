-- Part 6, package 5: notifications by email (test copy first; live only after the owner's yes).
--  1. Only chat-message emails share the "one email per chat in 15 minutes" limit. Quotes, invoices, declines and job
--     steps are always emailed, even right after a chat email, and they do not use up the chat's limit.
--  2. The limit counts only emails that went out: pg_net answered 2xx, or the request is still on its way (one minute).
--     An email that failed does not stop the next one.
--  3. Quiet hours delay emails instead of dropping them: the notes wait, and when the quiet hours end the 15-minute
--     upkeep sends one summary email (one line per chat, then the rest; notes already read on the site are left out, and
--     so is a chat whose newer message was already emailed on its own after the quiet hours, or a note about a job, an
--     invoice or a quote whose newer note about the same page was: "Visit confirmed" never comes after "Visit
--     cancelled", Codex Part 6 review 13). Only a page about one thing counts as the same page (a chat, a job, an
--     invoice): two requests to the office, or two reviews, share a page that lists many things, and one never stands
--     in for the other (Codex Part 6 review 14). An email right away and the summary (or an email sent again) are
--     never made for the same person at the same moment (a lock both only try: the note waits for the next summary,
--     so an older note never comes after a newer one, Codex Part 6 review 14; the summary skips the person this run).
--  4. An email the site could not send (it answered with an error: the mail service refused it or was down) is sent
--     again by the same upkeep, three times at most: on its own and as it was (the same notes, so the site gives the
--     mail service the same key, made from the person and the numbers of its notes: an email the service took although
--     the answer said otherwise is not delivered twice), never joined to a summary, and within 23 hours of its first try
--     (the service keeps a key for a day from then) (Codex Part 6 review 14). The error is marked on its notes by the
--     next run, whatever the hour, as pg_net keeps its answers only 6 hours: one that failed just before the person's
--     quiet hours still goes after them. Only while each of its notes is unread and still worth an email (none
--     overtaken by a newer note about the same page that went out or waits: that one brings them
--     to the page, which shows where things stand now, no "New invoice" after "Invoice cancelled"). One with no answer
--     at all is not sent again (it may have gone out, and a second copy is worse than a late one), nor one the site
--     sent on without an answer from the mail service (the site answers 504). pg_net waits 15 seconds for the site's
--     answer (the site waits 8 for the mail service), so an answer is not lost to a shorter wait (Codex Part 6 review
--     12). An email pg_net did not even take (the request was refused on the spot) waits for the next summary, like a
--     summary that could not be handed over.
-- The email itself is written by the site (app/api/notify), which now also takes a list of notes for the summary.

alter table public.notifications add column if not exists email_req bigint;
alter table public.notifications add column if not exists email_wait boolean not null default false;
alter table public.notifications add column if not exists email_tries smallint not null default 0;
-- When the note's email last went out (or was handed over): a retry or the summary after quiet hours goes out later than
-- the note was written, and the 15-minute chat limit and the "still on its way" minute count from then.
alter table public.notifications add column if not exists email_at timestamptz;
-- When the email with these notes was first handed over: the mail service keeps its key for a day from then, so it is
-- sent again only within 23 hours of it (an email sent again keeps this time).
alter table public.notifications add column if not exists email_first timestamptz;
-- The site answered this note's email with an error, so it is to be sent again (item 4 above). Kept on the note, as
-- pg_net keeps its answers only 6 hours: an email that failed just before the person's quiet hours still goes after them.
alter table public.notifications add column if not exists email_redo boolean not null default false;
-- The email with this note also carried a note that has gone since (its person could no longer open it:
-- member_left_tidy_notes below): it is not sent again, as the same email with fewer notes would be another email, with
-- another key, and the mail service may have delivered the first one (Codex Part 6 review 20).
alter table public.notifications add column if not exists email_cut boolean not null default false;
-- How many more notes a summary counted without listing them (it lists the newest 20 and says "And more on the site:
-- 5"), kept on the notes it listed: sent again, it says the same, as the same email (Codex Part 6 review 23).
alter table public.notifications add column if not exists email_more int not null default 0;
-- A note is written only by the database (notify): its reader marks it read and changes nothing else. Its words and
-- link are passed on as they are (the "I've paid" notes, 0076) and its email columns steer the upkeep below, so the
-- general table grant (0008) is narrowed to read_at.
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
-- The site marks a person's notes read through this function (all of them, or one chat's as it opens), not with an
-- update of the table: it first waits its turn with the removal of a manager (member_left_tidy_notes below, the same
-- lock on the person). The two then never each hold some of the person's notes while waiting for the others', a circle
-- the database would end by undoing one of them; nor when a note written meanwhile comes into view in between (Codex
-- Part 6 reviews 21, 22). A note opened from the bell is one note and is marked by itself.
create or replace function public.mark_notes_read(p_link text default null) returns int
language sql security invoker set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended('nf_notes:' || auth.uid()::text, 0));
  with r as (update public.notifications set read_at = now()
              where user_id = auth.uid() and read_at is null and (p_link is null or link = p_link) returning 1)
  select count(*)::int from r;
$$;
revoke execute on function public.mark_notes_read(text) from public, anon;
grant execute on function public.mark_notes_read(text) to authenticated;
create index if not exists notifications_email_wait on public.notifications (user_id) where email_wait;
create index if not exists notifications_email_redo on public.notifications (email_req) where email_redo;
-- The company a note to the office is about. A person runs one office at a time (company_members_one_office), so it is
-- the office they run when the note is written. Its email goes only while they still run that office: a manager taken
-- off the team does not get its news by email later, even as the manager of another company by then (Codex Part 6
-- reviews 16, 17). A note to the office for a person who runs none is not emailed (Codex Part 6 review 18), nor
-- written (review 19, below). Written by the database only, like the rest of the note (no grant above).
alter table public.notifications add column if not exists company_id uuid;

-- Can the note's person still open what it is about: a chat they are in (its client, its pro, the other side, or the
-- owner or a manager of its company), the office of the company the note was written for, or, for the client's "I've
-- paid", an invoice they can still mark paid (the job's pro, or an owner or a manager of the job's company). Asked as
-- the note is written (notifications_office below: a note that does not pass is not written, so a manager taken off the
-- team in that very moment gets neither the email nor the client's name in the bell, and a note to the office for a
-- person who runs none goes to no one; Codex Part 6 reviews 18, 19), again before a waiting note is emailed or an email
-- is sent again (note_still_due below: a manager taken off the team meanwhile gets no email after leaving, nor as the
-- manager of another company by then; reviews 16, 17), and as a manager leaves the team (member_left_tidy_notes below:
-- the notes that no longer pass go; review 19).
create or replace function public.note_reader_ok(nt public.notifications) returns boolean
language sql stable security definer set search_path = public as $$
  select case when nt.link ~ '^/messages/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then exists (
                select 1 from public.conversations c where c.id = substr(nt.link, 11)::uuid
                   and (c.client_id = nt.user_id or c.pro_id = nt.user_id or c.peer_id = nt.user_id
                        or (c.company_id is not null and exists (select 1 from public.company_members m
                              where m.company_id = c.company_id and m.profile_id = nt.user_id and m.role in ('owner', 'manager')))))
              when nt.link = '/business' or nt.link like '/business#%' then nt.company_id is not null and exists (
                select 1 from public.company_members m where m.profile_id = nt.user_id and m.company_id = nt.company_id
                   and m.role in ('owner', 'manager'))
              when nt.link ~ '^/invoice/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   and nt.body like '% says they paid invoice %' and nt.body not like 'New invoice %'
                   and nt.body not like 'Reminder: invoice %' then exists (
                select 1 from public.invoices i join public.bookings b on b.id = i.booking_id
                 where i.id = substr(nt.link, 10)::uuid
                   and (b.pro_id = nt.user_id or exists (select 1 from public.company_members m where m.company_id = b.company_id
                          and m.profile_id = nt.user_id and m.role in ('owner', 'manager'))))
              else true end;
$$;
revoke execute on function public.note_reader_ok(public.notifications) from public, anon, authenticated;

create or replace function public.notifications_office() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null and (new.link = '/business' or new.link like '/business#%') then
    new.company_id := (select m.company_id from public.company_members m
                        where m.profile_id = new.user_id and m.role in ('owner', 'manager'));
  end if;
  -- A note about a chat, an office or a client's "I've paid" that its person cannot open (note_reader_ok above) is not
  -- written at all: a manager taken off the team at this very moment gets neither the email nor the client's name in
  -- the bell (Codex Part 6 review 19).
  if not public.note_reader_ok(new) then return null; end if;
  return new;
end;
$$;
revoke execute on function public.notifications_office() from public, anon, authenticated;
drop trigger if exists notifications_office on public.notifications;
create trigger notifications_office before insert on public.notifications for each row execute function public.notifications_office();

-- A note about a new chat message (message_after, 0035).
create or replace function public.note_is_chat(body text) returns boolean
language sql immutable as $$
  select coalesce(body like 'New message from %' or body = 'You have a new message.', false);
$$;

-- The notes worth an email: chats, requests, quotes, orders, invoices, reviews and the admin queues (as in 0077).
create or replace function public.note_emailable(link text, body text) returns boolean
language sql immutable as $$
  select coalesce(link like '/messages/%' or link like '/orders/%' or link like '/invoice/%'
    or link in ('/admin', '/business', '/business#reviews', '/pro', '/account/reviews') or body = 'New booking request.', false);
$$;

-- A page about one thing: a chat, a job, an invoice. The office, the reviews page or the admin page list many things,
-- so a newer note there is about something else (another client's request, another review) (Codex Part 6 review 14).
create or replace function public.note_one_page(link text) returns boolean
language sql immutable as $$
  select coalesce(link like '/messages/%' or link like '/orders/%' or link like '/invoice/%', false);
$$;

-- A newer note to the same person about the same chat, job or invoice whose email went out or was tried, or that waits
-- for the summary: it brings them to that page, which shows where things stand now, so this one is not sent again
-- ("New invoice" after "Invoice cancelled", "Visit confirmed" after "Visit cancelled") (Codex Part 6 reviews 12, 14).
-- A note sent in the same email does not count; nor does a newer chat note held back by the 15-minute limit (it got
-- no email, so it carries nothing).
create or replace function public.note_overtaken(nt public.notifications) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.note_one_page(nt.link) and exists (
    select 1 from public.notifications m where m.user_id = nt.user_id and m.link = nt.link and m.id > nt.id
       and m.email_req is distinct from nt.email_req and (m.email_req is not null or m.email_wait)), false);
$$;
revoke execute on function public.note_overtaken(public.notifications) from public, anon, authenticated;

-- Is the note still worth an email? Not if its person can no longer open what it is about (above). Nor a new invoice or
-- a payment reminder, or the client's "I've paid", about an invoice that no longer waits for payment (paid, voided, or
-- the client said they paid) (Codex Part 6 review 12).
create or replace function public.note_still_due(nt public.notifications) returns boolean
language sql stable security definer set search_path = public as $$
  select public.note_reader_ok(nt)
     and coalesce(not (nt.link like '/invoice/%'
    and (nt.body like 'New invoice %' or nt.body like 'Reminder: invoice %' or nt.body like '% says they paid invoice %')
    and not exists (select 1 from public.invoices i
                     where i.id = case when substr(nt.link, 10) ~ '^[0-9a-f-]{36}$' then substr(nt.link, 10)::uuid end
                       and i.status = 'sent'
                       and (i.client_paid_at is null or (nt.body not like 'New invoice %' and nt.body not like 'Reminder: invoice %')))), true);
$$;
revoke execute on function public.note_still_due(public.notifications) from public, anon, authenticated;

-- A manager or an owner taken off a company's team: their notes they can no longer open go (the office's news, its
-- chats, its clients' "I've paid", which member_left_paid_notes, 0076, passed on just before: triggers on the same event
-- run in name order). Their bell no longer shows the clients' names, nor counts these notes as unread (Codex Part 6
-- review 19), and an email that carried one of them is not sent again without it (email_cut above, review 20).
create or replace function public.member_left_tidy_notes() returns trigger
language plpgsql security definer set search_path = public as $$
declare cut bigint[];
begin
  if old.role in ('owner', 'manager') then
    -- one at a time with the person marking their notes read (mark_notes_read above, the same lock on the person)
    perform pg_advisory_xact_lock(hashtextextended('nf_notes:' || old.profile_id::text, 0));
    with gone as (delete from public.notifications n where n.user_id = old.profile_id and not public.note_reader_ok(n)
                  returning n.email_req)
    select coalesce(array_agg(distinct email_req) filter (where email_req is not null), '{}') into cut from gone;
    -- the emails that carried them are not sent again without them (email_cut above); a statement of its own, so it
    -- sees an email sent again by the upkeep that this step waited for
    update public.notifications set email_cut = true, email_redo = false
     where user_id = old.profile_id and email_req = any(cut);
  end if;
  return old;
end;
$$;
revoke execute on function public.member_left_tidy_notes() from public, anon, authenticated;
drop trigger if exists company_members_tidy_notes on public.company_members;
create trigger company_members_tidy_notes after delete on public.company_members
  for each row execute function public.member_left_tidy_notes();

-- The notes their person could already no longer open before this change (a manager who left a company earlier) go
-- now, as they would have on leaving (above); an old note to the office has no company and stays for a person who runs
-- an office (Codex Part 6 review 20).
do $$
declare cut bigint[];
begin
  with gone as (delete from public.notifications n
                 where not public.note_reader_ok(n)
                   and not (n.company_id is null and (n.link = '/business' or n.link like '/business#%')
                            and exists (select 1 from public.company_members m where m.profile_id = n.user_id
                                          and m.role in ('owner', 'manager')))
                returning n.email_req)
  select coalesce(array_agg(distinct email_req) filter (where email_req is not null), '{}') into cut from gone;
  update public.notifications set email_cut = true, email_redo = false where email_req = any(cut);
end $$;

-- Did this note's email go out? pg_net keeps each answer for hours; a request with no answer yet counts for a minute.
create or replace function public.note_email_went(n public.notifications) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare st int;
begin
  if n.email_req is null then return false; end if;
  select r.status_code into st from net._http_response r where r.id = n.email_req;
  -- 504: the site sent it on and the mail service did not answer: it may have gone out, so it counts as gone
  if found then return coalesce(st between 200 and 299 or st = 504, false); end if;
  return coalesce(n.email_at, n.created_at) > now() - interval '1 minute';
exception when others then
  return n.emailed; -- no pg_net here (a test database): trust the mark
end;
$$;
revoke execute on function public.note_email_went(public.notifications) from public, anon, authenticated;

create or replace function public.notifications_email() returns trigger
language plpgsql security definer set search_path = public as $$
declare url text; secret text; em text; p public.profiles; req bigint;
begin
  select value into url from public.app_config where key = 'notify_url';
  select value into secret from public.app_config where key = 'notify_secret';
  if url is null or secret is null then return null; end if;
  if not public.note_emailable(new.link, new.body) then return null; end if;
  select * into p from public.profiles where id = new.user_id;
  if p.id is null or not p.email_notify then return null; end if;
  -- quiet hours: the note waits for the summary at the end of them
  if public.in_quiet_hours(p.quiet_from, p.quiet_to) then
    update public.notifications set email_wait = true where id = new.id;
    return null;
  end if;
  -- The summary after quiet hours (or an email sent again) may be going to this person at this very moment
  -- (email_catchup holds this lock until it is done, and this note is not in it): the note then waits for the next
  -- summary. One email about a chat is enough, and a note never reaches the person before an older one that is on its
  -- way: "Visit cancelled" never comes before the "Visit confirmed" that summary carries (Codex Part 6 review 14). Both
  -- sides only try the lock, so a note is never held up by the summary, nor the summary by it.
  if not pg_try_advisory_xact_lock_shared(hashtextextended('nf_email:' || new.user_id::text, 0)) then
    update public.notifications set email_wait = true where id = new.id;
    return null;
  end if;
  -- a lively chat: one chat email per chat in 15 minutes, counting only chat emails that went out
  if public.note_is_chat(new.body) and exists (
       select 1 from public.notifications n
        where n.user_id = new.user_id and n.link = new.link and n.id <> new.id and n.email_req is not null
          and coalesce(n.email_at, n.created_at) > now() - interval '15 minutes' and public.note_is_chat(n.body) and public.note_email_went(n)) then
    return null;
  end if;
  select nullif(btrim(email), '') into em from auth.users where id = new.user_id;
  if em is null then return null; end if;
  begin
    req := net.http_post(url := url, headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret),
      body := jsonb_build_object('to', em, 'name', coalesce(p.full_name, ''), 'lang', p.lang, 'body', new.body, 'link', coalesce(new.link, '/account'),
                                 'ids', jsonb_build_array(new.id)),
      timeout_milliseconds := 15000);
    update public.notifications set emailed = true, email_req = req, email_at = now(), email_first = now(), email_tries = email_tries + 1
     where id = new.id;
  exception when others then
    -- Not handed over (pg_net refused the request): the note waits for the next summary run, as a summary that could
    -- not be handed over does (Codex Part 6 review 10). An email problem must never break the action behind the note.
    begin
      update public.notifications set email_wait = true where id = new.id;
    exception when others then null;
    end;
  end;
  return null;
end;
$$;

-- The summary after quiet hours: for each person whose quiet hours are over, the notes that waited and are still unread.
-- One line per chat (its newest note), every other note on its own, the newest 20 (the email says how many more).
-- Can this person get an email: emails on, and an address to send it to.
create or replace function public.note_mailbox(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p join auth.users u on u.id = p.id
                  where p.id = uid and p.email_notify and nullif(btrim(u.email), '') is not null);
$$;
revoke execute on function public.note_mailbox(uuid) from public, anon, authenticated;

-- First the emails to send again, each on its own, as it was.
create or replace function public.email_catchup() returns int
language plpgsql security definer set search_path = public as $$
declare url text; secret text; r record; g record; em text; items jsonb; ids bigint[]; cand bigint[]; held bigint[]; total int;
  n int := 0; req bigint; failed boolean; again bigint[] := '{}';
begin
  select value into url from public.app_config where key = 'notify_url';
  select value into secret from public.app_config where key = 'notify_secret';
  -- This upkeep takes a note only if no one holds it at this moment (its reader marking notes read holds them until
  -- done), and leaves one that is held for the next run; it changes no note it has not taken. So it never waits for a
  -- reader, and a reader who waits for it never holds a note it then needs: the two never block each other for good, a
  -- deadlock that would undo the whole run, other people's emails with it (Codex Part 6 review 15).
  -- notes that waited more than two days (quiet hours set around the clock) are not sent any more
  update public.notifications set email_wait = false
   where id in (select x.id from public.notifications x where x.email_wait and x.created_at < now() - interval '2 days'
                for update skip locked);
  if url is null or secret is null then return 0; end if;
  -- The emails the site answered with an error, to send again: each on its own and as it was, with the same notes, so
  -- the site gives the mail service the same key (an email the service took although the answer said otherwise is then
  -- not delivered twice); never joined to the summary, whose other notes would make it another email with another key
  -- (Codex Part 6 review 14). Within 23 hours of its first try (the service keeps a key for a day from then), three
  -- tries at most, and only while each of its notes is unread and still worth an email, none overtaken by a newer note
  -- about the same chat, job or invoice, and none gone (email_cut). No answer at all (a timeout), or a 504, is left.
  -- First the error is marked on the notes, every run and whatever the hour: pg_net keeps its answers only 6 hours,
  -- and the person may be in quiet hours longer than that. A note someone holds at this moment (its reader marks it
  -- read) is marked by the next run: the upkeep never waits for a reader, nor a reader for it.
  begin
    update public.notifications n set email_redo = true
     where n.id in (select x.id from public.notifications x
                     where not x.email_redo and not x.email_cut and x.emailed and not x.email_wait and x.email_tries < 3 and x.read_at is null
                       and coalesce(x.email_first, x.email_at) > now() - interval '23 hours' and public.note_mailbox(x.user_id)
                       and x.email_req in (select h.id from net._http_response h
                                            where h.status_code is not null and h.status_code not between 200 and 299 and h.status_code <> 504)
                     for update skip locked);
  exception when others then null; -- no pg_net here (a test database without it)
  end;
  select coalesce(array_agg(x.req), '{}') into again from (
    select nt.email_req as req from public.notifications nt
     where nt.email_req in (select m.email_req from public.notifications m where m.email_redo)
     group by nt.email_req
    having bool_and(nt.email_redo and nt.emailed and not nt.email_wait and nt.email_tries < 3 and nt.read_at is null
                    and coalesce(nt.email_first, nt.email_at) > now() - interval '23 hours'
                    and not public.note_overtaken(nt) and public.note_still_due(nt))
       -- not to someone who turned emails off meanwhile, or has no address: let go, so they are not picked first each
       -- run, ahead of the people still waiting for theirs (Codex Part 6 reviews 16, 17)
       and bool_and(public.note_mailbox(nt.user_id))) x;
  -- an email no longer to be sent again (read, overtaken, too old, emails turned off) is let go (one held at this
  -- moment, by the next run)
  update public.notifications set email_redo = false
   where id in (select x.id from public.notifications x where x.email_redo and not (x.email_req = any(again)) for update skip locked);
  for r in select p.id, p.full_name, p.lang, p.email_notify from public.profiles p
            where (exists (select 1 from public.notifications x where x.user_id = p.id and x.email_wait)
                   or exists (select 1 from public.notifications x where x.user_id = p.id and x.email_req = any(again)))
              and not public.in_quiet_hours(p.quiet_from, p.quiet_to)
            order by p.id limit 200 loop
    -- An email to this person may be on its way at this very moment (its note is not saved yet, so this run cannot see
    -- it): the person is left for the next run. From here until this run is done, a new note to them waits for the next
    -- run (notifications_email above), so the person never gets both at once, nor a newer note before an older one.
    if not pg_try_advisory_xact_lock(hashtextextended('nf_email:' || r.id::text, 0)) then continue; end if;
    -- this person's notes this run may change, taken now (one someone holds is left for the next run, see above)
    held := array(select x.id from public.notifications x where x.user_id = r.id and (x.email_wait or x.email_redo)
                   order by x.id for update skip locked);
    select nullif(btrim(email), '') into em from auth.users where id = r.id;
    -- The emails to send again, each on its own: the same notes in the same order (one note reads as an email of its
    -- own), and a summary with the same count of the notes it did not list (email_more above). Each is checked again
    -- now, with its notes taken: the list above was made before this person's turn, and meanwhile a newer note about
    -- the same job may have gone out ("Visit cancelled" after the failed "Visit confirmed"), or the person may have read
    -- it (Codex Part 6 review 15). One whose notes are not all taken waits.
    if r.email_notify and em is not null then
      for g in select x.email_req as req, array_agg(x.id order by x.created_at, x.id) as ids, max(x.email_more) as more
                 from public.notifications x
                where x.user_id = r.id and x.email_req in (select m.email_req from public.notifications m where m.id = any(held) and m.email_redo)
                group by x.email_req
               having bool_and(x.id = any(held) and x.email_redo and x.emailed and not x.email_wait and x.email_tries < 3
                               and x.read_at is null and coalesce(x.email_first, x.email_at) > now() - interval '23 hours'
                               and not public.note_overtaken(x) and public.note_still_due(x))
                order by min(x.id) loop
        select jsonb_agg(jsonb_build_object('body', body, 'link', coalesce(link, '/account')) order by created_at, id) into items
          from public.notifications where id = any(g.ids);
        begin
          req := net.http_post(url := url, headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret),
            body := jsonb_build_object('to', em, 'name', coalesce(r.full_name, ''), 'lang', r.lang, 'items', items, 'more', coalesce(g.more, 0),
                                       'body', items->-1->>'body', 'link', items->-1->>'link', 'ids', to_jsonb(g.ids)),
            timeout_milliseconds := 15000);
          update public.notifications set email_req = req, email_at = now(), email_tries = email_tries + 1, email_redo = false
           where id = any(g.ids);
          n := n + 1;
        exception when others then null; -- not handed over: the next run tries it again (within the 23 hours)
        end;
      end loop;
    else
      -- no email to this person any more (no address): their marks are let go, as above (Codex Part 6 review 16)
      update public.notifications set email_redo = false where id = any(held) and email_redo;
    end if;
    -- the notes waiting for this person now, taken above (one written while this runs, or held by someone at this
    -- moment, waits for the next run)
    select array_agg(id) into cand from public.notifications where id = any(held) and email_wait;
    if cand is null then continue; end if;
    select array_agg(id order by created_at, id), count(*) into ids, total from (
      select distinct on (case when public.note_is_chat(body) then link else id::text end) id, created_at
        from public.notifications nt
       where id = any(cand) and read_at is null
         -- a chat whose newer message already got its own email (one came in right after the quiet hours ended): that
         -- email brought the person to the chat, where these older messages are too
         and not (public.note_is_chat(nt.body) and exists (select 1 from public.notifications m where m.user_id = nt.user_id
                    and m.link is not distinct from nt.link and m.id > nt.id and public.note_is_chat(m.body)
                    and m.email_req is not null and not m.email_wait and public.note_email_went(m)))
         -- a note about a job, an invoice or a quote whose newer note about the same page already went out on its own (or
         -- was tried) after the quiet hours: that email brought the person to the page, which shows where things stand
         -- now, so the older one never comes after it ("Visit confirmed" after "Visit cancelled") (Codex Part 6 review
         -- 13). A page about one thing only: a request to the office or a review is not stood in for by another one
         -- (Codex Part 6 review 14).
         and not (not public.note_is_chat(nt.body) and public.note_one_page(nt.link)
                  and exists (select 1 from public.notifications m where m.user_id = nt.user_id
                    and m.link = nt.link and m.id > nt.id and not public.note_is_chat(m.body)
                    and m.email_req is not null and not m.email_wait))
         and public.note_still_due(nt)
       order by case when public.note_is_chat(body) then link else id::text end, created_at desc) s;
    if total > 20 then ids := ids[total - 19:total]; end if;
    select jsonb_agg(jsonb_build_object('body', body, 'link', coalesce(link, '/account')) order by created_at, id) into items
      from public.notifications where id = any(ids);
    req := null; failed := false;
    if r.email_notify and em is not null and items is not null then
      begin
        req := net.http_post(url := url, headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret),
          body := jsonb_build_object('to', em, 'name', coalesce(r.full_name, ''), 'lang', r.lang, 'items', items,
                                     'more', greatest(total - 20, 0), 'body', items->-1->>'body', 'link', items->-1->>'link',
                                     'ids', to_jsonb(ids)),
          timeout_milliseconds := 15000);
        n := n + 1;
      exception when others then req := null; failed := true;
      end;
    end if;
    -- A summary that could not be handed over stays waiting for the next run (notes older than two days stop, above).
    if not failed then
      update public.notifications set email_wait = false,
             emailed = emailed or (req is not null and id = any(ids)),
             email_req = case when req is not null and id = any(ids) then req else email_req end,
             email_at = case when req is not null and id = any(ids) then now() else email_at end,
             email_first = case when req is not null and id = any(ids) then now() else email_first end,
             email_tries = email_tries + case when req is not null and id = any(ids) then 1 else 0 end,
             email_more = case when req is not null and id = any(ids) then greatest(total - 20, 0) else email_more end
       where id = any(cand);
    end if;
  end loop;
  return n;
end;
$$;
revoke execute on function public.email_catchup() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'email-catchup';
  perform cron.schedule('email-catchup', '*/15 * * * *', 'select public.email_catchup()');
exception when others then raise notice 'pg_cron is not available here: run public.email_catchup() by hand';
end $$;
