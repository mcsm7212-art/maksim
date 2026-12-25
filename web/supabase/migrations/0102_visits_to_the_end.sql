-- 0102: a visit is followed to its end (the big check of the whole site, December 2026).
--
--  1. A visit whose day has passed is not forgotten. The next morning the pro (and the office of a company) is asked how it
--     went; they mark it done, or say that it did not take place, without pressing "On my way" first. A day later the client
--     is asked too and can close it. Nothing closes a visit by itself.
--  2. The words say what happened: "declined your request" when no visit was agreed yet, "it did not take place" when the day
--     has passed.
--  3. A price agreed on in a quote stays when the pro is late to confirm the visit: the client picks another time.
--  4. A request that waits for a technician and an agreed price without a time do not wait in silence: one is told to the
--     office again, the other to the client.
--  5. The other side of a reported problem answers it on the order; the office of a company hears about it; both sides hear
--     that the team answered.
--  6. Until a visit is confirmed the pro reads "Ken T.", the city and the ZIP. The full name, the street and the phone come
--     after that, in the calendar link too (the street already did, 0074).
--  7. The visit fee and the extra for an urgent visit, as the booking page named them, stay written on the job.
--  8. How other pros rated a client is shown, as an average, to the pro or the office that got this client's request; the
--     single marks stay with the pro who gave them and the NovaFides team.
--  9. What a person waits for goes out by email too: the office's asks, the answer of a check, a home reminder, a new pro.

-- 0102–0112 go out together, once: a second run by mistake would bring back older forms of functions that the later files changed. It stops here.
do $$ begin
  if to_regprocedure('public.cslb_finish(bigint, int, date, text[], boolean)') is not null then
    raise exception 'the changes 0102–0112 are in this database already';
  end if;
end $$;

-- 1. A visit nobody closed ----------------------------------------------------------------------------------------------------

-- Is the day of the visit over in the Bay Area (and `days` more days after it)?
create or replace function public.visit_day_passed(t timestamptz, days int default 0) returns boolean
language sql stable set search_path = public as $$
  select coalesce((t at time zone 'America/Los_Angeles')::date + days < (now() at time zone 'America/Los_Angeles')::date, false);
$$;
revoke all on function public.visit_day_passed(timestamptz, int) from public, anon, authenticated;

-- The last text is 0088's.
create or replace function public.set_booking_status(b_id uuid, new_status text, seen_start timestamptz default null, eta_min int default null,
  seen_pro uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; who text; txt text; client_acts boolean; missed boolean; no_deal boolean;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null
     or not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))
          or (b.client_id = auth.uid() and new_status = 'cancelled'), false) then
    raise exception 'not allowed';
  end if;
  if new_status not in ('confirmed', 'on_the_way', 'in_progress', 'done', 'cancelled') then raise exception 'bad status'; end if;
  -- "On my way" may say when the pro arrives: 5 minutes to 3 hours from now.
  if eta_min is not null and (new_status <> 'on_the_way' or eta_min < 5 or eta_min > 180) then raise exception 'bad arrival time'; end if;
  -- A second tap on the same step changes nothing (also a second "done" or "cancel" from an old page: no error).
  if new_status = b.status then return; end if;
  -- A finished or cancelled job stays closed: it cannot be opened again, and "done" counts once in the pro's
  -- job count (marking it done again added another job every time).
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if b.status = 'needs_time' and new_status <> 'cancelled' then raise exception 'the client has not picked a time yet'; end if;
  client_acts := b.client_id = auth.uid() and not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id)), false);
  -- A visit whose day has passed and that nobody closed (0102): the pro or the office marks it done without pressing "On my
  -- way" first, and any side may say that it did not take place.
  missed := b.status in ('confirmed', 'on_the_way') and public.visit_day_passed(b.starts_at);
  -- The client cancels only before the work starts (an old open page could cancel a job already under way).
  if client_acts and b.status not in ('assigning', 'needs_time', 'requested', 'confirmed') and not missed then
    raise exception 'too late to cancel: the work has started';
  end if;
  -- A company's visit is cancelled by its office (owner or manager), not by the technician on it: the technician is the
  -- company's worker and tells the office "I can't make it" instead (cant_make_it). This covers declining a client's
  -- request to them too; the office decides.
  if new_status = 'cancelled' and not client_acts and b.company_id is not null and b.pro_id = auth.uid()
     and not public.is_company_staff(b.company_id) then
    raise exception 'office cancels: tell the office you can''t make it';
  end if;
  -- A step from a page that showed another technician on the visit (an old board: the office gave it to someone else
  -- meanwhile) changes nothing.
  if seen_pro is not null and b.pro_id is distinct from seen_pro then
    raise exception 'technician changed: another technician is on this visit now';
  end if;
  -- Each step follows the one before it: a button on an old open page cannot start or finish a visit that went back to
  -- waiting for a confirmation meanwhile (the client moved it).
  if (new_status = 'confirmed' and b.status <> 'requested')
     or (new_status = 'on_the_way' and b.status <> 'confirmed')
     or (new_status = 'in_progress' and b.status not in ('confirmed', 'on_the_way'))
     or (new_status = 'done' and b.status <> 'in_progress' and not missed) then
    raise exception 'step changed: the job is now %', b.status;
  end if;
  -- A profile that was not approved (suspended) takes no new visit and sets off to none: its page is hidden. Its open visits are
  -- closed when it is stopped (0103); work that was under way at that moment can still be marked done.
  if new_status in ('confirmed', 'on_the_way', 'in_progress') and exists (select 1 from public.pros p where p.id = b.pro_id and p.status = 'suspended') then
    raise exception 'technician unavailable: this profile cannot take new visits now';
  end if;
  if new_status = 'confirmed' and b.starts_at is not null then
    -- The confirm is for the time the pro saw: the client may have moved the visit meanwhile (a page from before this
    -- rule sends no time: it is sent back to look again).
    if seen_start is null then raise exception 'time changed: reload the page and confirm again'; end if;
    if b.starts_at <> seen_start then raise exception 'time changed: the client moved this visit'; end if;
    if b.starts_at < now() then raise exception 'visit time: the time has passed'; end if;
    -- The request closes an hour before the visit (both sides are told so): a confirm after that is too late.
    if b.starts_at <= now() + interval '1 hour' then raise exception 'too late to confirm: the request closed an hour before the visit'; end if;
  end if;
  -- "On my way" and "Start work" on the day of the visit (Bay Area time) or within 3 hours before it: pressed days
  -- early, they told the client the pro was on the way. (A visit with nobody on it is refused by its own rule, 0070.)
  if new_status in ('on_the_way', 'in_progress') and b.pro_id is not null and b.starts_at is not null and b.starts_at > now() + interval '3 hours'
     and (b.starts_at at time zone 'America/Los_Angeles')::date > (now() at time zone 'America/Los_Angeles')::date then
    raise exception 'too early: this visit is on %', public.pacific_stamp(b.starts_at);
  end if;
  update public.bookings set status = new_status, done_at = case when new_status = 'done' then now() else done_at end,
    -- when the technician set off and started (the office's day board shows them)
    on_way_at = case when new_status = 'on_the_way' then now() else on_way_at end,
    started_at = case when new_status = 'in_progress' then now() else started_at end,
    -- the arrival time the pro gave with "On my way" (the client's page shows it until the work starts)
    eta_at = case when new_status = 'on_the_way' and eta_min is not null then now() + make_interval(mins => eta_min)
                  when new_status in ('in_progress', 'done', 'cancelled') then null else eta_at end,
    -- an office's open proposal of another technician ends once the visit is under way (it can no longer be accepted)
    swap_proposed_pro = case when new_status in ('on_the_way', 'in_progress', 'done', 'cancelled') then null else swap_proposed_pro end
   where id = b_id;
  -- No visit was agreed yet: a "no" to the request, not a cancelled visit.
  no_deal := new_status = 'cancelled' and not client_acts and b.status in ('requested', 'assigning');
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status',
    jsonb_build_object('status', new_status) || case when eta_min is not null then jsonb_build_object('eta_min', eta_min) else '{}'::jsonb end
    || case when new_status = 'cancelled' and missed then '{"missed": true}'::jsonb when no_deal then '{"declined": true}'::jsonb else '{}'::jsonb end);
  -- this call moved the job (for the rest of this transaction only): decline_with_note sends its words only with a
  -- cancel it made itself (Codex Part 7 review 4)
  perform set_config('nf.status_set', b_id::text || ':' || new_status, true);
  if new_status = 'done' and b.service_id is not null and b.pro_id is not null then
    perform set_config('nf.trusted', '1', true);
    insert into public.pro_services (pro_id, service_id, jobs_count) values (b.pro_id, b.service_id, 1)
      on conflict (pro_id, service_id) do update set jobs_count = public.pro_services.jobs_count + 1;
    perform set_config('nf.trusted', '', true);
  end if;
  -- Who acted, as the other side should read it: the pro by name, an office by the company name.
  who := case when client_acts then public.public_name(b.client_id)
              when b.pro_id is not null and auth.uid() = b.pro_id then public.public_name(b.pro_id)
              else coalesce((select name from public.companies where id = b.company_id), public.public_name(auth.uid())) end;
  if new_status = 'confirmed' then
    perform public.notify(b.client_id, case when b.starts_at is null then format('%s confirmed your visit.', who)
      else format('%s confirmed your visit for %s.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
    -- the office confirmed it: the technician who has to come hears it too, with the client and the day
    if b.pro_id is not null and b.pro_id is distinct from auth.uid() then
      perform public.notify(b.pro_id, case when b.starts_at is null then format('%s confirmed your visit with %s.', who, public.public_name(b.client_id))
        else format('%s confirmed your visit with %s for %s.', who, public.public_name(b.client_id), public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
    end if;
  end if;
  if new_status = 'cancelled' then
    if client_acts then
      txt := case when missed then format('%s closed the visit for %s: it did not take place.', who, public.pacific_stamp(b.starts_at))
                  when b.starts_at is null then format('%s cancelled the request.', who)
                  else format('%s cancelled the visit for %s.', who, public.pacific_stamp(b.starts_at)) end;
      if b.pro_id is not null then perform public.notify(b.pro_id, txt, '/orders/' || b_id); end if;
      if b.company_id is not null then
        perform public.notify(m.profile_id, txt, '/business') from public.company_members m
          where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
      end if;
    elsif b.company_id is not null then
      -- The office cancelled a company visit: the client can ask the office for another time or technician (or book
      -- someone else), and the technician on it hears it too.
      perform public.notify(b.client_id, case
        when missed then format('%s closed your visit for %s: it did not take place. You can write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at))
        when no_deal and b.starts_at is null then format('%s declined your request. You can write to the office for another time or technician.', who)
        when no_deal then format('%s declined your request for %s. You can write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at))
        when b.starts_at is null then format('%s cancelled your request. You can write to the office for another time or technician.', who)
        else format('%s cancelled your visit for %s. You can write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
      if b.pro_id is not null and b.pro_id is distinct from auth.uid() then
        perform public.notify(b.pro_id, case when missed then format('%s closed your visit for %s: it did not take place.', who, public.pacific_stamp(b.starts_at))
          when b.starts_at is null then format('%s cancelled one of your jobs.', who)
          else format('%s cancelled your visit for %s.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
      end if;
    else
      perform public.notify(b.client_id, case
        when missed then format('%s closed your visit for %s: it did not take place. You can pick another time or another pro.', who, public.pacific_stamp(b.starts_at))
        when no_deal and b.starts_at is not null then format('%s declined your request for %s. You can pick another time or another pro.', who, public.pacific_stamp(b.starts_at))
        when b.starts_at is null then format('%s cancelled your request. You can pick another pro.', who)
        else format('%s cancelled your visit for %s. You can pick another pro.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
    end if;
  end if;
  -- with the arrival time when the pro gave one (the text the pro saw before sending it)
  if new_status = 'on_the_way' then
    perform public.notify(b.client_id, case when eta_min is null then 'Your pro is on the way.'
      else format('%s is on the way: arriving in about %s min, around %s.', who, eta_min, public.pacific_stamp(now() + make_interval(mins => eta_min))) end,
      '/orders/' || b_id);
  end if;
  if new_status = 'done' and b.pro_id is null then perform public.notify(b.client_id, 'The job is marked done. Please confirm.', '/orders/' || b_id); end if;
end;
$$;

-- The client's "the work is done" (last text: 0069). On a job the pro marked done, as before; and on a visit nobody closed for
-- a whole day after its day, so a finished job does not stay "Visit scheduled" for ever because the pro forgot a button.
create or replace function public.confirm_done(b_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; closes boolean;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  closes := b.status in ('confirmed', 'on_the_way', 'in_progress') and b.pro_id is not null and public.visit_day_passed(b.starts_at, 1);
  if b.status <> 'done' and not closes then raise exception 'the pro has not marked it done yet'; end if;
  if b.client_confirmed_at is not null then return; end if;
  update public.bookings set client_confirmed_at = now(), status = 'done', done_at = coalesce(done_at, now()),
         eta_at = case when closes then null else eta_at end, swap_proposed_pro = case when closes then null else swap_proposed_pro end
   where id = b_id;
  if closes then
    insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status', '{"status": "done", "by_client": true}');
    -- the job counts for the pro as one they marked done themselves (set_booking_status)
    if b.service_id is not null then
      perform set_config('nf.trusted', '1', true);
      insert into public.pro_services (pro_id, service_id, jobs_count) values (b.pro_id, b.service_id, 1)
        on conflict (pro_id, service_id) do update set jobs_count = public.pro_services.jobs_count + 1;
      perform set_config('nf.trusted', '', true);
    end if;
  end if;
  insert into public.booking_events (booking_id, actor_id, type) values (b_id, auth.uid(), 'client_confirmed');
  if closes then
    perform public.notify(b.pro_id, format('%s says the work is done: the visit for %s is closed as finished.', public.public_name(b.client_id), public.pacific_stamp(b.starts_at)), '/orders/' || b_id);
    if b.company_id is not null then
      perform public.notify(m.profile_id, format('%s says the work is done: the visit for %s is closed as finished.', public.public_name(b.client_id), public.pacific_stamp(b.starts_at)), '/orders/' || b_id)
        from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
    end if;
  elsif b.pro_id is not null then
    perform public.notify(b.pro_id, case when b.starts_at is null then format('%s confirmed the job is done.', public.public_name(b.client_id))
      else format('%s confirmed the job is done: the visit for %s.', public.public_name(b.client_id), public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
  end if;
end;
$$;

-- "Your pro marked the job done. Confirm it…" is for a client who did not just do that themselves (last text: 0045).
create or replace function public.booking_done_rate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' and new.pro_id is not null and auth.uid() is distinct from new.client_id then
    perform public.notify(new.client_id, 'Your pro marked the job done. Confirm it and rate your pro: one tap on a star is enough.', '/orders/' || new.id || '#rate');
  end if;
  return null;
end;
$$;

-- The last text is 0088's.
create or replace function public.cant_make_it(b_id uuid, note text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; words text := left(btrim(coalesce(note, '')), 500); who text; missed boolean;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null or b.pro_id is distinct from auth.uid() or b.company_id is null then
    raise exception 'not allowed';
  end if;
  if b.status not in ('needs_time', 'requested', 'confirmed', 'on_the_way') then
    raise exception 'step changed: the job is now %', b.status;
  end if;
  if exists (select 1 from public.office_requests r where r.booking_id = b_id and r.kind = 'cant_make' and r.closed_at is null) then
    return;
  end if;
  insert into public.office_requests (booking_id, company_id, kind, author_id, note) values (b_id, b.company_id, 'cant_make', auth.uid(), words);
  who := coalesce(public.public_name(auth.uid()), 'The technician');
  -- the day of the visit has passed: the technician says that it did not take place (0102)
  missed := b.status in ('confirmed', 'on_the_way') and public.visit_day_passed(b.starts_at);
  perform public.notify(m.profile_id, case
      when missed then format('%s says the visit for %s did not take place. Set a new time or close it.', who, public.pacific_stamp(b.starts_at))
      when b.starts_at is null
      then format('%s can''t make it to one of their jobs. Give it to another technician or cancel it.', who)
      else format('%s can''t make it to the visit for %s. Give it to another technician or cancel it.', who, public.pacific_stamp(b.starts_at)) end, '/business#jobs')
    from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid();
end;
$$;

-- Five days without an answer: the job counts as complete (last text: 0077). The site does it, not the client: no name stands
-- in the history of the visit. A pro's private report about how the client behaved does not hold the job open without a word
-- to the client; "no problem was reported" is said only when none was. The pro hears it too.
create or replace function public.auto_confirm_done() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  -- Job by job in id order, leaving out a job another step holds right now (the next run takes it): the payment
  -- reminders (0076, run at the same minute) lock jobs in id order too, so the two never wait for each other in a
  -- circle (Codex Part 6 review 9).
  for r in select b.id, b.client_id, b.pro_id from public.bookings b
            where b.status = 'done' and b.client_confirmed_at is null and b.done_at < now() - interval '5 days'
              and not exists (select 1 from public.problems p where p.booking_id = b.id and p.status = 'open' and (p.kind <> 'behavior' or p.reporter_id = b.client_id))
            order by b.id for update of b skip locked loop
    -- The list above was read when the run began. A problem reported while the earlier jobs were being confirmed is
    -- seen here, once the job is held (from now on a new report on it waits for this run): the job is left as it is
    -- (Codex Part 6 review 10).
    if exists (select 1 from public.problems p where p.booking_id = r.id and p.status = 'open' and (p.kind <> 'behavior' or p.reporter_id = r.client_id)) then continue; end if;
    update public.bookings set client_confirmed_at = now(), auto_confirmed = true where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type) values (r.id, null, 'auto_confirmed');
    perform public.notify(r.client_id, format(case when exists (select 1 from public.problems p where p.booking_id = r.id and (p.kind <> 'behavior' or p.reporter_id = r.client_id))
        then 'Your job with %s now counts as complete: it was marked done 5 days ago. You can rate the work.'
        else 'Your job with %s now counts as complete: it was marked done 5 days ago and no problem was reported. You can rate the work.' end,
      coalesce(public.public_name(r.pro_id), 'your pro')), '/orders/' || r.id);
    if r.pro_id is not null then
      perform public.notify(r.pro_id, format('The job with %s now counts as complete: the client did not answer for 5 days.', public.public_name(r.client_id)), '/orders/' || r.id);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- 3, 4. What waits ----------------------------------------------------------------------------------------------------------

-- The last text is 0088's.
create or replace function public.booking_upkeep() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; since timestamptz; kept boolean; sent int; co text;
begin
  perform public.auto_confirm_done();
  -- Not confirmed an hour before its time: the request closes, both sides hear it and the time is free again. A job with an
  -- accepted quote does not close: the price the two agreed on stays, and the client picks another time (0102).
  for r in select b.id, b.client_id, b.pro_id, b.company_id, b.starts_at, b.quote_id from public.bookings b
            where b.status = 'requested' and b.starts_at is not null and b.starts_at <= now() + interval '1 hour'
            for update skip locked loop
    kept := r.quote_id is not null and r.pro_id is not null;
    update public.bookings set status = case when kept then 'needs_time' else 'cancelled' end,
      starts_at = case when kept then null else starts_at end, swap_proposed_pro = null where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'expired',
      jsonb_build_object('starts_at', r.starts_at) || case when kept then '{"kept": true}'::jsonb else '{}'::jsonb end);
    perform public.notify(r.client_id, format(case when kept then '%s did not confirm the visit for %s in time. The price you agreed on stays: pick another time.'
        else '%s did not confirm the visit for %s in time, so the request was closed. You can pick another time or another pro.' end,
      coalesce(public.public_name(r.pro_id), 'The pro'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    if r.pro_id is not null then
      perform public.notify(r.pro_id, format(case when kept then 'The visit with %s for %s was not confirmed in time. The agreed price stays, and the client picks another time.'
          else 'The request from %s for %s closed: it was not confirmed in time.' end,
        public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    end if;
    -- the office of a company hears it too (0102)
    if r.company_id is not null then
      perform public.notify(m.profile_id, format('%s did not confirm the visit of %s for %s in time.', coalesce(public.public_name(r.pro_id), 'The technician'),
          public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id)
        from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from r.pro_id;
    end if;
    n := n + 1;
  end loop;
  -- One reminder to the pro when a request (or its new time) has waited 3 hours. The rows are locked: a confirm at this
  -- moment gets no reminder, and two runs at once send one.
  for r in select b.id, b.client_id, b.pro_id, b.company_id, b.starts_at, b.created_at from public.bookings b
            where b.status = 'requested' and b.pro_id is not null and b.starts_at > now() + interval '1 hour'
            for update of b skip locked loop
    since := coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = r.id and e.type in ('created', 'rescheduled', 'time_set')), r.created_at);
    if since < now() - interval '3 hours'
       and not exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'reminded' and e.created_at >= since) then
      insert into public.booking_events (booking_id, actor_id, type) values (r.id, null, 'reminded');
      perform public.notify(r.pro_id, format('Reminder: %s is waiting for your answer about the visit on %s.',
        public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
      if r.company_id is not null then -- the office may confirm it too (0102)
        perform public.notify(m.profile_id, format('Reminder: %s is waiting for your answer about the visit on %s.', public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id)
          from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from r.pro_id;
      end if;
    end if;
  end loop;
  -- A visit whose technician left the team (company_remove_member) and that nobody took over in time: its time is free again,
  -- the client and the office hear it, and the request goes on waiting for a technician and a new time (0102).
  for r in select b.id, b.client_id, b.company_id, b.starts_at from public.bookings b
            where b.status = 'assigning' and b.company_id is not null and b.starts_at is not null and b.starts_at <= now()
            for update skip locked loop
    select coalesce(name, 'The office') into co from public.companies where id = r.company_id;
    update public.bookings set starts_at = null, swap_proposed_pro = null where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'expired', jsonb_build_object('starts_at', r.starts_at, 'nobody', true));
    perform public.notify(r.client_id, format('%s did not find a technician for your visit on %s in time. The office will offer another time. You can also cancel the visit.',
      co, public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    perform public.notify(m.profile_id, format('No technician was assigned to the visit of %s for %s. Offer another time or close the request.',
        public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/business#jobs')
      from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager');
  end loop;
  -- A request that waits for a technician: the office is reminded after 3 hours and once more after a day (0102). It never
  -- closes by itself: the office or the client closes it.
  for r in select b.id, b.client_id, b.company_id, b.created_at from public.bookings b
            where b.status = 'assigning' and b.company_id is not null and b.created_at < now() - interval '3 hours'
            for update of b skip locked loop
    since := coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = r.id and e.type in ('created', 'tech_left', 'expired')), r.created_at);
    sent := (select count(*) from public.booking_events e where e.booking_id = r.id and e.type = 'reminded' and e.created_at >= since);
    if (sent = 0 and since < now() - interval '3 hours') or (sent = 1 and since < now() - interval '24 hours') then
      insert into public.booking_events (booking_id, actor_id, type) values (r.id, null, 'reminded');
      perform public.notify(m.profile_id, format('Reminder: %s is waiting for a technician. The request was sent %s.',
          public.public_name(r.client_id), public.pacific_stamp(r.created_at)), '/business#jobs')
        from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager');
    end if;
  end loop;
  -- A price agreed on, and no time picked for a day: one reminder to the client (0102).
  for r in select b.id, b.client_id, b.pro_id, b.created_at from public.bookings b
            where b.status = 'needs_time' and b.pro_id is not null and b.created_at < now() - interval '24 hours'
            for update of b skip locked loop
    since := coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = r.id and e.type in ('created', 'quote_accepted', 'expired')), r.created_at);
    if since < now() - interval '24 hours'
       and not exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'reminded' and e.created_at >= since) then
      insert into public.booking_events (booking_id, actor_id, type) values (r.id, null, 'reminded');
      perform public.notify(r.client_id, format('Reminder: pick a time for your visit with %s. The price is agreed.', coalesce(public.public_name(r.pro_id), 'your pro')), '/orders/' || r.id);
    end if;
  end loop;
  -- A visit nobody closed (0102). From 8 in the morning after its day the pro (and the office of a company) is asked how it
  -- went, once per visit time; a day later, if nobody said it, the client is. Visits of the last week only: older ones stay
  -- on the lists, first among what waits, and nobody is written to about them.
  if extract(hour from now() at time zone 'America/Los_Angeles') >= 8 then
    for r in select b.id, b.client_id, b.pro_id, b.company_id, b.starts_at, b.status, public.visit_day_passed(b.starts_at, 1) as day_later from public.bookings b
              where b.status in ('confirmed', 'on_the_way', 'in_progress') and b.pro_id is not null
                and b.starts_at > now() - interval '7 days' and public.visit_day_passed(b.starts_at)
              for update of b skip locked loop
      if not exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'not_closed' and not coalesce((e.payload->>'client')::boolean, false)
                       and (e.payload->>'for')::timestamptz = r.starts_at) then
        insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'not_closed', jsonb_build_object('for', r.starts_at));
        perform public.notify(r.pro_id, format(case when r.status = 'in_progress' then 'The job with %s from %s is still marked as in progress. When the work is finished, press “Job done”.'
            else 'The visit with %s for %s is still open. Say if the work is done or the visit did not take place.' end,
          public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
        if r.company_id is not null then
          perform public.notify(m.profile_id, format('The visit of %s for %s is still open: nobody has said how it went.',
              coalesce(public.public_name(r.pro_id), 'The technician'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id)
            from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from r.pro_id;
        end if;
      elsif r.day_later and not exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'not_closed' and (e.payload->>'client')::boolean
                       and (e.payload->>'for')::timestamptz = r.starts_at)
            -- the pro heard it first: at least 20 hours ago
            and exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'not_closed' and e.created_at < now() - interval '20 hours'
                       and (e.payload->>'for')::timestamptz = r.starts_at) then
        insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'not_closed', jsonb_build_object('for', r.starts_at, 'client', true));
        perform public.notify(r.client_id, format('Is the work with %s finished? The visit was on %s. You can say so on the order.',
          coalesce(public.public_name(r.pro_id), 'your pro'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
      end if;
    end loop;
  end if;
  -- A company visit whose time passed 10 minutes ago with nobody on the way: the office hears it once per visit time
  -- (its day board marks the visit late too).
  for r in select b.id, b.company_id, b.pro_id, b.starts_at from public.bookings b
            where b.status = 'confirmed' and b.company_id is not null and b.pro_id is not null
              and b.starts_at <= now() - interval '10 minutes' and b.starts_at > now() - interval '3 hours'
              and not exists (select 1 from public.booking_events e where e.booking_id = b.id and e.type = 'late_start'
                                and (e.payload->>'for')::timestamptz = b.starts_at)
            for update of b skip locked loop
    -- checked again with the visit held (as the reminders above): an upkeep run at the same moment may have sent it
    -- after this run's list was made
    continue when exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'late_start'
                            and (e.payload->>'for')::timestamptz = r.starts_at);
    insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'late_start', jsonb_build_object('for', r.starts_at));
    perform public.notify(m.profile_id, format('%s has not set off for the visit at %s.', coalesce(public.public_name(r.pro_id), 'The technician'), public.pacific_stamp(r.starts_at)), '/business/board')
      from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from r.pro_id;
  end loop;
  return n;
end;
$$;

-- 5. A problem on a job: both sides are heard ------------------------------------------------------------------------------

alter table public.problems add column if not exists answer text check (char_length(answer) <= 2000),
  add column if not exists answered_by uuid references public.profiles(id) on delete set null,
  add column if not exists answered_at timestamptz;
-- What a pro reports about a visit: nobody at the address, the job not paid.
alter table public.problems drop constraint if exists problems_kind_check;
alter table public.problems add constraint problems_kind_check check (kind in ('no_show', 'quality', 'price', 'damage', 'behavior', 'no_access', 'unpaid', 'other'));

-- The last text is 0087's.
create or replace function public.problem_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; by_client boolean; who text; other text;
begin
  if tg_op = 'INSERT' then
    -- before the insert: five already sent in a day means this sixth one is refused
    if (select count(*) from public.problems where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'problem limit: 5 per day';
    end if;
    -- the answers are not the reporter's to write
    new.resolution := null; new.resolved_at := null; new.answer := null; new.answered_by := null; new.answered_at := null;
    select * into b from public.bookings where id = new.booking_id;
    by_client := new.reporter_id = b.client_id;
    -- the one who reports, as the other side knows them: the client by name, an office by the company's name, a pro by theirs
    who := case when by_client or new.reporter_id = b.pro_id then public.public_name(new.reporter_id)
                else coalesce((select name from public.companies where id = b.company_id), public.public_name(new.reporter_id)) end;
    perform public.notify(p.id, 'New problem report on a job.', '/admin') from public.profiles p where p.role = 'admin';
    -- the other side hears about a report on the job, but not about one on their behavior (only the team sees that)
    if new.kind <> 'behavior' then
      if by_client then
        if b.pro_id is not null then perform public.notify(b.pro_id, format('%s reported a problem on your job. You have 48 hours to answer on the order.', who), '/orders/' || new.booking_id); end if;
      else
        perform public.notify(b.client_id, format('%s reported a problem on your job. You have 48 hours to answer on the order.', who), '/orders/' || new.booking_id);
        -- the office reported: its technician knows about it
        if b.pro_id is distinct from new.reporter_id and b.pro_id is not null then
          perform public.notify(b.pro_id, format('%s reported a problem on your job with %s. The NovaFides team will help.', who, public.public_name(b.client_id)), '/orders/' || new.booking_id);
        end if;
      end if;
      -- the company answers for its job: the office hears about a report of the client, and of its own technician
      if b.company_id is not null then
        perform public.notify(m.profile_id, case when by_client then format('%s reported a problem on a job of your company. You have 48 hours to answer on the order.', who)
            else format('%s reported a problem on your company''s job with %s. The NovaFides team will help.', who, public.public_name(b.client_id)) end, '/orders/' || new.booking_id)
          from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id <> new.reporter_id and m.profile_id is distinct from b.pro_id;
      end if;
    end if;
  elsif new.status = 'resolved' and old.status = 'open' then
    new.resolved_at := now();
    select * into b from public.bookings where id = new.booking_id;
    -- each side reads the job by the other's name: the client by the pro's (or the company's), the others by the client's
    who := public.public_name(b.client_id);
    other := coalesce((select name from public.companies where id = b.company_id), public.public_name(b.pro_id));
    perform public.notify(new.reporter_id, format('The NovaFides team answered your problem report about the job with %s.', case when new.reporter_id = b.client_id then other else who end), '/orders/' || new.booking_id);
    -- the other side was told about the report, so it is told how it ended
    if new.kind <> 'behavior' then
      perform public.notify(x, format('The NovaFides team answered the problem report on your job with %s.', case when x = b.client_id then other else who end), '/orders/' || new.booking_id)
        from (select unnest(array[b.client_id, b.pro_id]) as x
              union select m.profile_id from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager')) o
        where x is not null and x is distinct from new.reporter_id;
    end if;
  end if;
  return new;
end;
$$;

-- The other side's answer to a report (/rules: "The other side sees it and has 48 hours to answer"). The client answers a report
-- of the pro or the office; the pro on the job or the office answers one of the client. Until the team has closed the report
-- the answer can be written again. A report about behavior is not shown to the other side, so nobody answers it.
create or replace function public.answer_problem(p_id uuid, words text) returns void
language plpgsql security definer set search_path = public as $$
declare p public.problems; b public.bookings; t text := btrim(coalesce(words, '')); mine boolean;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into p from public.problems where id = p_id for update;
  if p.id is null or p.kind = 'behavior' then raise exception 'not allowed'; end if;
  select * into b from public.bookings where id = p.booking_id;
  mine := case when p.reporter_id = b.client_id then b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))
               else b.client_id = auth.uid() end;
  if not coalesce(mine, false) then raise exception 'not allowed'; end if;
  if p.status <> 'open' then raise exception 'report closed: the team has answered it'; end if;
  if char_length(t) < 5 then raise exception 'answer: too short'; end if;
  update public.problems set answer = left(t, 2000), answered_by = auth.uid(), answered_at = now() where id = p_id;
  if p.answered_at is null then
    perform public.notify(x.id, 'The other side answered a problem report.', '/admin') from public.profiles x where x.role = 'admin';
    perform public.notify(p.reporter_id, 'The other side answered your problem report.', '/orders/' || p.booking_id);
  end if;
end;
$$;
revoke all on function public.answer_problem(uuid, text) from public, anon;
grant execute on function public.answer_problem(uuid, text) to authenticated;

-- 6. The name and the phone come with the confirmed visit --------------------------------------------------------------------

-- The phone a client gives with a visit stands in the last line of the request ("📞 (650) 555-0123", web/app/book/actions.ts).
create or replace function public.phone_line(notes text) returns text
language sql immutable set search_path = public as $$
  select btrim((regexp_match(coalesce(notes, ''), '(?:^|\n)📞 ?([^\n]{7,30})\s*$'))[1]);
$$;
create or replace function public.without_phone(notes text) returns text
language sql immutable set search_path = public as $$
  select nullif(btrim(regexp_replace(coalesce(notes, ''), '(^|\n)📞 ?[^\n]{7,30}\s*$', ''), E' \n'), '');
$$;
revoke all on function public.phone_line(text) from public, anon, authenticated;
revoke all on function public.without_phone(text) from public, anon, authenticated;

alter table public.booking_address add column if not exists phone text;

-- The last text is 0074's: the street of a visit that is not confirmed (or that was cancelled) is kept apart; now its phone is too.
create or replace function public.booking_secret_address() returns trigger
language plpgsql security definer set search_path = public as $$
declare hide boolean; ph text;
begin
  hide := (new.status in ('assigning', 'needs_time', 'requested')
           and (tg_op = 'INSERT' or new.address is distinct from old.address or old.status not in ('assigning', 'needs_time', 'requested')))
       or (tg_op = 'UPDATE' and new.status = 'cancelled' and old.status in ('confirmed', 'on_the_way', 'in_progress'));
  if not coalesce(hide, false) then return new; end if;
  if btrim(coalesce(new.address, '')) <> '' then
    insert into public.booking_address (booking_id, address) values (new.id, btrim(new.address))
      on conflict (booking_id) do update set address = excluded.address, updated_at = now();
    new.address := public.address_area(new.address);
  end if;
  ph := public.phone_line(new.notes);
  if ph is not null then
    insert into public.booking_address (booking_id, address, phone) values (new.id, '', ph)
      on conflict (booking_id) do update set phone = excluded.phone, updated_at = now();
    new.notes := public.without_phone(new.notes);
  end if;
  return new;
end;
$$;
create or replace function public.booking_reveal_address() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.booking_address;
begin
  if new.status in ('confirmed', 'on_the_way', 'in_progress', 'done') and old.status in ('assigning', 'needs_time', 'requested') then
    select * into a from public.booking_address x where x.booking_id = new.id;
    new.address := coalesce(nullif(a.address, ''), new.address);
    if coalesce(a.phone, '') <> '' and public.phone_line(new.notes) is null then
      new.notes := concat_ws(E'\n', nullif(new.notes, ''), '📞 ' || a.phone);
    end if;
  end if;
  return new;
end;
$$;
-- The visits there are: the phone of one that is not confirmed, or was cancelled, is moved the same way.
insert into public.booking_address (booking_id, address, phone)
  select b.id, coalesce(btrim(b.address), ''), public.phone_line(b.notes) from public.bookings b
   where b.status in ('assigning', 'needs_time', 'requested', 'cancelled') and public.phone_line(b.notes) is not null
  on conflict (booking_id) do update set phone = excluded.phone;
update public.bookings set notes = public.without_phone(notes)
 where status in ('assigning', 'needs_time', 'requested', 'cancelled') and public.phone_line(notes) is not null;

-- Whose row in `profiles` (the full name, the phone) a pro or an office reads: the client of a visit that is agreed, never of a
-- request, a chat or a visit that was called off (last text: 0004, which opened it for any of them).
create or replace function public.shares_booking(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b
    where b.client_id = other and b.status in ('confirmed', 'on_the_way', 'in_progress', 'done')
      and (b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))));
$$;

-- "Ken T." for the pages where the full name does not come: read as a column of the row (`select=*,client_name`), so only by who
-- may read that row.
create or replace function public.client_name(public.bookings) returns text
language sql stable security definer set search_path = public as $$ select nullif(public.public_name($1.client_id), 'NovaFides member') $$;
create or replace function public.client_name(public.conversations) returns text
language sql stable security definer set search_path = public as $$ select nullif(public.public_name($1.client_id), 'NovaFides member') $$;
create or replace function public.client_name(public.invoices) returns text
language sql stable security definer set search_path = public as $$ select nullif(public.public_name($1.client_id), 'NovaFides member') $$;
revoke all on function public.client_name(public.bookings), public.client_name(public.conversations), public.client_name(public.invoices) from public, anon;
grant execute on function public.client_name(public.bookings), public.client_name(public.conversations), public.client_name(public.invoices) to authenticated;

-- The link for the pro's own calendar (last text: 0097): a request that waits for an answer names the client as the site does.
create or replace function public.calendar_feed(token text)
returns table (id uuid, starts_at timestamptz, status text, service_id text, address text, notes text, client_name text, updated timestamptz, hours int, kind text)
language sql stable security definer set search_path = public as $$
  -- a visit is two hours long; with a helper, as long as the two agreed
  select b.id, b.starts_at, b.status, b.service_id, b.address, b.notes, case when b.status = 'requested' then public.public_name(b.client_id) else p.full_name end, b.created_at,
         greatest(2, (select ceil(extract(epoch from max(v.starts_at + make_interval(hours => v.hours)) - b.starts_at) / 3600)::int
                        from public.job_invites v where v.booking_id = b.id and v.from_id = b.pro_id and v.status = 'yes')), 'visit'
  from public.pro_private pp
  join public.bookings b on b.pro_id = pp.pro_id
  left join public.profiles p on p.id = b.client_id
  where pp.calendar_token = token and char_length(token) >= 24
    and b.starts_at is not null and b.starts_at > now() - interval '30 days'
    and b.status in ('requested', 'confirmed', 'on_the_way', 'in_progress', 'done')
  union all
  select v.id, v.starts_at, 'confirmed', null,
         case when v.from_id = pp.pro_id or v.starts_at + make_interval(hours => v.hours) > now() - interval '3 days'
              then coalesce(case when b.pro_id = v.from_id and b.status <> 'cancelled' then b.address end, l.address) end,
         v.task || E'\n' || v.pay, public.public_name(case when v.to_id = pp.pro_id then v.from_id else v.to_id end), v.created_at,
         v.hours::int, case when v.to_id = pp.pro_id then 'help' else 'host' end
  from public.pro_private pp
  join public.job_invites v on pp.pro_id = v.to_id or (pp.pro_id = v.from_id and v.booking_id is null)
  join public.job_invite_place l on l.invite_id = v.id
  left join public.bookings b on b.id = v.booking_id
  where pp.calendar_token = token and char_length(token) >= 24 and v.status = 'yes' and v.starts_at > now() - interval '30 days';
$$;

-- 7. The fees the booking page named ----------------------------------------------------------------------------------------

alter table public.bookings add column if not exists trip_fee numeric(10, 2), add column if not exists urgent_fee numeric(8, 2);
-- The last text is 0090's.
create or replace function public.booking_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare co uuid; est numeric; own numeric; least_job int; piece boolean := false;
begin
  -- Only an office proposes another technician (office_assign); a new request never carries one.
  new.swap_proposed_pro := null;
  -- The visit fee and the extra for an urgent visit are the pro's own, read below, whatever the request carries (0102).
  new.trip_fee := null; new.urgent_fee := null;
  -- Only accept_quote links a new booking to a quote (the client accepts it there, with its checks): a request
  -- cannot borrow an old, expired or still open quote to set its own price.
  if new.quote_id is not null and new.quote_id::text is distinct from current_setting('nf.accepting_quote', true) then
    new.quote_id := null;
  end if;
  -- What this pro's work photo said when the job was asked: it still counts if the pro edits or deletes the photo.
  if new.pro_id is not null and exists (select 1 from public.pro_photos ph where ph.id = new.ref_photo_id and ph.pro_id = new.pro_id) then
    new.ref_photo_permit := public.photo_needs_permit(new.ref_photo_id);
    new.ref_photo_license := public.photo_needs_license(new.ref_photo_id);
  else
    new.ref_photo_permit := null; new.ref_photo_license := null;
  end if;
  if new.pro_id is not null then
    -- The pro's team as it is now: the row is held (for share) until the job is written, so a move to another team
    -- (accept_invite holds the row from its start) finishes first and the job goes to the new team, or the move waits
    -- for the job and then gives it back to the old team's office with the pro's other open jobs.
    select company_id, min_job into co, least_job from public.pros where id = new.pro_id and status in ('verified', 'pending') for share;
    if not found then raise exception 'this pro is not available'; end if;
    -- What the booking page named: the visit fee (null: not set, 0: none) and, for a visit of today while the pro is online
    -- for urgent calls, the extra for it. They stay on the job when the pro changes them later. A quote has its own total.
    if new.quote_id is null then
      select p.trip_fee, case when p.accepting and p.urgent_ok and p.online_until > now() and p.urgent_fee > 0
               and (new.starts_at at time zone 'America/Los_Angeles')::date = (now() at time zone 'America/Los_Angeles')::date then p.urgent_fee end
        into new.trip_fee, new.urgent_fee from public.pros p where p.id = new.pro_id;
    end if;
    -- The office sees the job only when NovaFides checked the company.
    new.company_id := (select c.id from public.companies c where c.id = co and c.status = 'verified');
    -- The price of the job: the total of the quote the client is accepting now; else the pro's own price (on their photo
    -- of this same job, else in their list), not less than their smallest job. It is read here, once, whatever number the
    -- request carries: the pro may have set or changed the price since the page was opened. Without one the usual price of
    -- the area, never less, only serves the license rule: price_usual then keeps the pages from showing it (0090).
    own := (select ph.price from public.pro_photos ph where ph.id = new.ref_photo_id and ph.pro_id = new.pro_id and ph.service_id = new.service_id);
    if own is null then
      select ps.price, sv.unit not in ('job', 'visit') into own, piece
        from public.pro_services ps join public.services sv on sv.id = ps.service_id
       where ps.pro_id = new.pro_id and ps.service_id = new.service_id and ps.active;
    end if;
    if new.quote_id is not null and exists (select 1 from public.quotes q where q.id = new.quote_id
         and q.client_id = new.client_id and q.pro_id = new.pro_id and q.total = new.price_estimate) then
      est := new.price_estimate; new.price_usual := false;
    elsif own is not null then
      -- A price for an hour or for one piece stays what the pro set ("$80 per hour"): the smallest job is the least the whole
      -- job costs, it does not turn one hour into $300 (0102). The license rule below goes on counting the greater of the two.
      est := greatest(own, coalesce(least_job, 0)); new.price_estimate := case when piece then own else est end; new.price_usual := false;
    else
      est := greatest(coalesce(new.price_estimate, 0), public.booking_price_floor(new.pro_id, new.service_id, new.ref_photo_id));
      if est > coalesce(new.price_estimate, 0) then new.price_estimate := est; end if;
      new.price_usual := new.quote_id is null and new.service_id is not null;
    end if;
    if not public.pro_works_licensed(new.pro_id)
       and (public.job_needs_license(new.pro_id, new.service_id, est, new.ref_photo_id)
            or public.photo_needs_license(new.ref_photo_id)) then
      raise exception 'license needed: this job needs a CSLB license ($1,000 or more, or a permit)';
    end if;
  elsif not exists (select 1 from public.companies where id = new.company_id and status = 'verified') then
    raise exception 'this company is not available';
  else
    -- A company job: the usual price of the service at least (the booking page shows it), checked again when the
    -- office gives the job to a technician.
    est := public.booking_price_floor(null, new.service_id, null);
    if est > coalesce(new.price_estimate, 0) then new.price_estimate := est; end if;
    new.price_usual := new.quote_id is null and new.service_id is not null; -- nobody of the company named a price yet
  end if;
  return new;
end;
$function$;

-- The last text is 0088's.
create or replace function public.reschedule_booking(b_id uuid, starts timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; why text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status not in ('requested', 'confirmed') or b.pro_id is null then raise exception 'this visit cannot be moved now'; end if;
  if starts = b.starts_at then return; end if;
  why := public.visit_time_problem(b.pro_id, starts);
  if why is not null then raise exception 'visit time: %', why; end if;
  if not public.pro_works_licensed(b.pro_id) and public.booking_job_needs_license(b.pro_id, b) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  update public.bookings set starts_at = starts, status = 'requested',
    -- the extra for an urgent visit is for a visit of today only (0102)
    urgent_fee = case when (starts at time zone 'America/Los_Angeles')::date = (now() at time zone 'America/Los_Angeles')::date then urgent_fee end
   where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'rescheduled', jsonb_build_object('from', b.starts_at, 'to', starts));
  perform public.notify(b.pro_id, format('%s moved the visit from %s to %s. Please confirm the new time.', public.public_name(b.client_id),
    public.pacific_stamp(b.starts_at), public.pacific_stamp(starts)), '/orders/' || b_id);
  -- The office of a company visit hears it too (it used to hear only of a cancel).
  if b.company_id is not null then
    perform public.notify(m.profile_id, format('%s moved the visit with %s from %s to %s. The new time needs a confirmation.',
        public.public_name(b.client_id), coalesce(public.public_name(b.pro_id), 'the technician'), public.pacific_stamp(b.starts_at), public.pacific_stamp(starts)), '/business#jobs')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
  end if;
end;
$$;

-- 8. How other pros rated this client ----------------------------------------------------------------------------------------

-- The three marks of a client as an average with the number of jobs behind it, for the one who has this client's request or
-- visit to decide about (the pro on it, the office of the company) and the NovaFides team. Nothing when nobody rated the client.
create or replace function public.client_marks(b_id uuid) returns table (jobs int, agreements numeric, access numeric, payment numeric)
language sql stable security definer set search_path = public as $$
  select count(*)::int, round(avg(r.agreements), 1), round(avg(r.access), 1), round(avg(r.payment), 1)
    from public.bookings b join public.client_ratings r on r.client_id = b.client_id and r.booking_id <> b.id
   where b.id = b_id and b.status in ('assigning', 'needs_time', 'requested', 'confirmed', 'on_the_way', 'in_progress')
     and (b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id)) or public.is_admin())
  having count(*) > 0;
$$;
revoke all on function public.client_marks(uuid) from public, anon;
grant execute on function public.client_marks(uuid) to authenticated;
-- A single mark is read by the pro who gave it and by the team (0068 opened every mark of every client to every checked pro).
drop policy if exists client_ratings_read on public.client_ratings;
create policy client_ratings_read on public.client_ratings for select using (pro_id = auth.uid() or public.is_admin());

-- 9. Emails -----------------------------------------------------------------------------------------------------------------

-- Last text: 0097. Added: what the office of a company has to do (the technician can't make it, a visit moved, late or without
-- a technician, a manager to approve), the news of a check and of the team (on /account, at the license field, at the links to
-- other sites, a warning), what waits for the administrator, a project that waits for the pro's yes and the pro's answer to the
-- client, a friend request and its answer, a home reminder and the new pro a client asked to be told about. Each kind has its
-- switch (0100). What people say about records (comments, answers, posts) stays on the site.
create or replace function public.note_emailable(link text, body text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(link like '/messages/%' or link like '/orders/%' or link like '/invoice/%' or link like '/friends/job/%' or link like '/client/%'
    or link in ('/admin', '/business', '/business#reviews', '/business#jobs', '/business#team', '/business/board', '/pro', '/account/reviews', '/account/projects', '/my-home#reminders',
                '/account/profile#license', '/account/work#links', '/rules#limits')
    or link like '/admin#%'
    or (link = '/account' and public.note_kind(link, body) is null)
    or link like '/friends?tab=friends%' or public.note_kind(link, body) = 'newpros' or body = 'New booking request.', false);
$$;

-- The day board's notes (a technician runs late, nobody has set off) are the office's too: like its other notes they go only to
-- its owner and managers of now, and are taken from a manager who leaves (last texts: 0080, 0100).
create or replace function public.note_reader_ok(nt public.notifications) returns boolean
language sql stable security definer set search_path = public as $$
  select case when nt.link ~ '^/messages/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then exists (
                select 1 from public.conversations c where c.id = substr(nt.link, 11)::uuid
                   and (c.client_id = nt.user_id or c.pro_id = nt.user_id or c.peer_id = nt.user_id
                        or (c.company_id is not null and exists (select 1 from public.company_members m
                              where m.company_id = c.company_id and m.profile_id = nt.user_id and m.role in ('owner', 'manager')))))
              -- an order: its client, the pro on it, the owner and managers of its company, the team
              when nt.link ~ '^/orders/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(#|$)' then
                exists (select 1 from public.profiles a where a.id = nt.user_id and a.role = 'admin')
                or not exists (select 1 from public.bookings b where b.id = substr(nt.link, 9, 36)::uuid)
                or exists (select 1 from public.bookings b where b.id = substr(nt.link, 9, 36)::uuid
                   and (b.client_id = nt.user_id or b.pro_id = nt.user_id
                        or exists (select 1 from public.company_members m where m.company_id = b.company_id and m.profile_id = nt.user_id and m.role in ('owner', 'manager'))))
              when nt.link in ('/business', '/business/board') or nt.link like '/business#%' then nt.company_id is not null and exists (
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
create or replace function public.notifications_office() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null and (new.link in ('/business', '/business/board') or new.link like '/business#%') then
    new.company_id := (select m.company_id from public.company_members m
                        where m.profile_id = new.user_id and m.role in ('owner', 'manager'));
  end if;
  -- A note about a chat, an office or a client's "I've paid" that its person cannot open (note_reader_ok above) is not
  -- written at all: a manager taken off the team at this very moment gets neither the email nor the client's name in
  -- the bell (Codex Part 6 review 19).
  if not public.note_reader_ok(new) then return null; end if;
  if public.note_off(new.user_id, new.link, new.body) then return null; end if;
  return new;
end;
$$;

-- Closing an account (last text: 0101): the phone given with a visit goes with it.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.pros where id = uid) or exists (select 1 from public.company_members where profile_id = uid)
     or exists (select 1 from public.companies where owner_id = uid) or exists (select 1 from public.profiles where id = uid and role in ('admin', 'pro', 'company')) then
    raise exception 'account: pro or company';
  end if;
  if exists (select 1 from public.bookings where client_id = uid and status not in ('done', 'cancelled')) then raise exception 'account: open orders'; end if;
  if exists (select 1 from public.invoices where client_id = uid and status = 'sent' and client_paid_at is null) then raise exception 'account: unpaid bills'; end if;

  -- what only this person needs: removed
  delete from public.pro_saves where user_id = uid;
  delete from public.pro_lists where user_id = uid;
  delete from public.home_reminders where user_id = uid;
  delete from public.notifications where user_id = uid;
  delete from public.saved_searches where user_id = uid;
  delete from public.neighbor_recs where user_id = uid;
  delete from public.neighbor_asks where user_id = uid;
  delete from public.neighbor_settings where user_id = uid;
  delete from public.day_counts where user_id = uid;
  delete from public.neighbor_blocks where user_id = uid or blocked_id = uid;
  delete from public.user_blocks where user_id = uid or blocked_id = uid;
  delete from public.answer_votes where user_id = uid;
  delete from public.post_likes where user_id = uid;
  delete from public.review_helpful where user_id = uid;
  delete from public.trade_requests where user_id = uid;
  delete from public.work_requests where client_id = uid;
  delete from public.client_projects where client_id = uid;
  -- the copies kept for reports and removed records
  update public.removed_things set body = '', photos = '{}', objection = null where author_id = uid;
  update public.user_reports set copy = null, photos = '{}' where target_id = uid;
  update public.user_reports set body = '' where reporter_id = uid;
  -- what pros wrote about this client for themselves (notes, how the client was to work with)
  delete from public.pro_client_notes where client_id = uid;
  delete from public.client_ratings where client_id = uid;
  -- the full address of each job (the client's own copy; a pro keeps what the job showed them)
  delete from public.booking_address a using public.bookings b where b.id = a.booking_id and b.client_id = uid;
  -- the request photos and question photos (the files themselves are removed by the site before this call)
  update public.bookings set photos = '{}' where client_id = uid and photos <> '{}';
  -- the phone given with a visit (the last line of its request, 0102)
  update public.bookings set notes = public.without_phone(notes) where client_id = uid and public.phone_line(notes) is not null;
  update public.questions set photos = '{}' where user_id = uid and photos <> '{}';

  -- words this person wrote for others stay, under "Former client" (honest reviews are never removed)
  update public.reviews set author_name = 'Former client' where client_id = uid;
  update public.outside_reviews set author_name = 'Former client' where client_id = uid;
  update public.questions set author_name = 'Former client' where user_id = uid;
  update public.post_comments set author_name = 'Former client', author_slug = null where user_id = uid;
  update public.profiles set full_name = 'Former client', phone = null, email_notify = false, quiet_from = null, quiet_to = null, notes_off = '{}' where id = uid;

  -- sign-in: no email or phone left, blocked for good, every session ended
  update auth.users set email = 'deleted-' || uid::text || '@deleted.novafides.invalid', phone = null, email_change = '', phone_change = '',
         raw_user_meta_data = '{}'::jsonb, banned_until = '2999-01-01 00:00:00+00' where id = uid;
  delete from auth.identities where user_id = uid;
  delete from auth.one_time_tokens where user_id = uid;
  delete from auth.refresh_tokens where user_id = uid::text;
  delete from auth.sessions where user_id = uid;
end;
$$;

notify pgrst, 'reload schema';
