begin;

-- Part 10: how a company works (the office, its technicians and their visits).
-- 1. A company's visits are cancelled by its office (the owner or a manager), not by the technician on them: the
--    technician works for the company. The technician tells the office "I can't make it" instead (with a reason the
--    office alone sees), and the office gives the visit to another technician or cancels it. When the office cancels,
--    the technician hears it too, and the client is told they can ask the office for another time or technician.
-- 2. The client of a company visit can ask the office for another technician (with a reason the office alone sees):
--    the office's next pick then applies at once.
-- 3. The office hears when its technician is running late, when nobody set off 10 minutes after a visit's time, and
--    when the client moves a visit or picks its time; the day board shows when the technician set off and started.
-- 4. "On my way" and "Start work" work on the day of the visit (or within 3 hours before it): pressed days early, they
--    told the client the pro was on the way.
-- 5. A visit given to another technician starts clean for them: no arrival time, steps or "seen" of the one before.
-- 6. The office sees whether the technician has opened a visit given to them (tech_seen_at).
-- 7. Old pages change nothing unseen: a new time from an office page that showed an old one, or a step pressed on an
--    old board for a visit that went to another technician, is refused.
-- 8. Invite links: who made each one is kept, an office member opening their own team's link does not count as the
--    invited person, and the link shows the company and who invites before sign-in (invite_preview).

-- 1. ----------------------------------------------------------------------------------------------------------------
-- What a company technician or a client asks of the office about a visit. Only the office (and the person who asked)
-- reads it: the reason a technician gives is not the client's business, and a client's wish for someone else is not
-- the technician's (the visit's own history, booking_events, is open to both sides, so nothing of this goes there).
-- Written only through the functions below.
create table if not exists public.office_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('cant_make', 'other_tech')),
  author_id uuid references public.profiles (id) on delete set null,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.profiles (id) on delete set null
);
create unique index if not exists office_requests_open on public.office_requests (booking_id, kind) where closed_at is null;
create index if not exists office_requests_company on public.office_requests (company_id) where closed_at is null;
alter table public.office_requests enable row level security;
drop policy if exists office_requests_read on public.office_requests;
create policy office_requests_read on public.office_requests for select
  using (public.is_company_staff(company_id) or author_id = auth.uid());
revoke insert, update, delete on public.office_requests from anon, authenticated;
grant select on public.office_requests to authenticated;

-- When the technician set off and started the work (the day board shows them), and when the technician first opened
-- a visit given to them (the office sees "seen").
alter table public.bookings add column if not exists on_way_at timestamptz;
alter table public.bookings add column if not exists started_at timestamptz;
alter table public.bookings add column if not exists tech_seen_at timestamptz;

-- The company technician on a visit tells the office they can't make it. The visit stays theirs until the office
-- decides (another technician, a new time, or a cancel); the office hears it at once. Once per visit until the office
-- acts (a second tap from another tab changes nothing).
create or replace function public.cant_make_it(b_id uuid, note text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; words text := left(btrim(coalesce(note, '')), 500); who text;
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
  perform public.notify(m.profile_id, case when b.starts_at is null
      then format('%s can''t make it to one of their jobs. Give it to another technician or cancel it.', who)
      else format('%s can''t make it to the visit for %s. Give it to another technician or cancel it.', who, public.pacific_stamp(b.starts_at)) end, '/business#jobs')
    from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid();
end;
$$;
revoke execute on function public.cant_make_it(uuid, text) from public, anon;
grant execute on function public.cant_make_it(uuid, text) to authenticated;

-- The client of a company visit asks the office for another technician, before the visit is under way. The office
-- hears it; its next pick of a technician for the visit applies at once (office_assign).
-- seen_pro: the technician the client's page showed. The office may have changed it meanwhile: the ask would then be
-- about a technician the client never saw, and it lets the office's next pick apply at once.
drop function if exists public.ask_other_tech(uuid, text);
create or replace function public.ask_other_tech(b_id uuid, note text, seen_pro uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; words text := left(btrim(coalesce(note, '')), 500); who text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null or b.client_id is distinct from auth.uid() or b.company_id is null then
    raise exception 'not allowed';
  end if;
  if b.pro_id is null then raise exception 'no technician yet: the office has not assigned one'; end if;
  if seen_pro is not null and b.pro_id is distinct from seen_pro then
    raise exception 'technician changed: the office gave the visit to another technician';
  end if;
  if b.status not in ('needs_time', 'requested', 'confirmed') then raise exception 'step changed: the job is now %', b.status; end if;
  if exists (select 1 from public.office_requests r where r.booking_id = b_id and r.kind = 'other_tech' and r.closed_at is null) then
    return;
  end if;
  insert into public.office_requests (booking_id, company_id, kind, author_id, note) values (b_id, b.company_id, 'other_tech', auth.uid(), words);
  who := coalesce(public.public_name(auth.uid()), 'The client');
  perform public.notify(m.profile_id, case when b.starts_at is null
      then format('%s asks for another technician for their job.', who)
      else format('%s asks for another technician for the visit on %s.', who, public.pacific_stamp(b.starts_at)) end, '/business#jobs')
    from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager');
end;
$$;
revoke execute on function public.ask_other_tech(uuid, text, uuid) from public, anon;
grant execute on function public.ask_other_tech(uuid, text, uuid) to authenticated;

-- The office settles a request without changing the visit (it talked to the technician, or keeps the technician the
-- client chose): the one who asked hears it.
create or replace function public.close_office_request(req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.office_requests; b public.bookings; co text; bid uuid; cid uuid;
begin
  select booking_id, company_id into bid, cid from public.office_requests where id = req;
  if bid is null or auth.uid() is null or not public.is_company_staff(cid) then raise exception 'not allowed'; end if;
  -- The visit's row first, then the request's: the order office_assign and the request triggers take them in. Another
  -- office user giving the visit to someone else at this moment finishes first and settles the request (this then
  -- changes nothing), or waits for this and sees no open ask (its pick is then a proposal to the client). Without it
  -- both went through: the client heard "kept your technician" and "your technician changed" at once.
  select * into b from public.bookings where id = bid for update;
  select * into r from public.office_requests where id = req for update;
  if r.closed_at is not null then return; end if;
  update public.office_requests set closed_at = now(), closed_by = auth.uid() where id = req;
  select coalesce(name, 'The office') into co from public.companies where id = r.company_id;
  if r.kind = 'cant_make' and b.pro_id = r.author_id and b.status not in ('done', 'cancelled') then
    perform public.notify(r.author_id, case when b.starts_at is null then format('%s keeps you on the job.', co)
      else format('%s keeps you on the visit for %s.', co, public.pacific_stamp(b.starts_at)) end, '/orders/' || b.id);
  elsif r.kind = 'other_tech' and b.client_id = r.author_id and b.status not in ('done', 'cancelled') then
    perform public.notify(r.author_id, format('%s kept your technician. You can write to the office about it.', co), '/orders/' || b.id);
  end if;
end;
$$;
revoke execute on function public.close_office_request(uuid) from public, anon;
grant execute on function public.close_office_request(uuid) to authenticated;

-- 2. ----------------------------------------------------------------------------------------------------------------
-- A request is settled by what the office does with the visit: another technician, a cancel, or the work going ahead
-- (on the way, started, done) settles both kinds; a new time from the office settles "can't make it" (one the client
-- moves or picks does not: the technician's problem is still open, and the office hears the move anyway).
create or replace function public.office_requests_settle() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pro_id is distinct from old.pro_id
     or (new.status is distinct from old.status and new.status in ('on_the_way', 'in_progress', 'done', 'cancelled')) then
    update public.office_requests set closed_at = now(), closed_by = auth.uid() where booking_id = new.id and closed_at is null;
  elsif new.starts_at is distinct from old.starts_at and auth.uid() is not null and new.company_id is not null
        and auth.uid() is distinct from new.client_id and public.is_company_staff(new.company_id) then
    update public.office_requests set closed_at = now(), closed_by = auth.uid() where booking_id = new.id and kind = 'cant_make' and closed_at is null;
  end if;
  return null;
end;
$$;
revoke execute on function public.office_requests_settle() from public, anon, authenticated;
drop trigger if exists bookings_office_requests on public.bookings;
create trigger bookings_office_requests after update of pro_id, status, starts_at on public.bookings
  for each row execute function public.office_requests_settle();

-- A visit given to another technician starts clean for them (5, 6): the arrival time the one before gave, their
-- steps and "seen" go (the client was shown the old technician's arrival time).
create or replace function public.bookings_tech_change() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.pro_id is distinct from old.pro_id then
    new.eta_at := null; new.on_way_at := null; new.started_at := null; new.tech_seen_at := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.bookings_tech_change() from public, anon, authenticated;
drop trigger if exists bookings_tech_change on public.bookings;
create trigger bookings_tech_change before update of pro_id on public.bookings for each row execute function public.bookings_tech_change();

-- 3. ----------------------------------------------------------------------------------------------------------------
-- The technician opened a visit given to them: the office sees "seen" (once; a new technician starts unseen).
create or replace function public.visit_seen(b_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.bookings set tech_seen_at = now()
   where id = b_id and pro_id = auth.uid() and tech_seen_at is null and status not in ('done', 'cancelled');
$$;
revoke execute on function public.visit_seen(uuid) from public, anon;
grant execute on function public.visit_seen(uuid) to authenticated;

-- 4. The steps of a job (0084) with the company rules (1, 3, 4, 7 above). Everything else is as in 0084.
drop function if exists public.set_booking_status(uuid, text, timestamptz, int);
create or replace function public.set_booking_status(b_id uuid, new_status text, seen_start timestamptz default null, eta_min int default null,
  seen_pro uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; who text; txt text; client_acts boolean;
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
  -- The client cancels only before the work starts (an old open page could cancel a job already under way).
  if client_acts and b.status not in ('assigning', 'needs_time', 'requested', 'confirmed') then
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
     or (new_status = 'done' and b.status <> 'in_progress') then
    raise exception 'step changed: the job is now %', b.status;
  end if;
  -- A profile that was not approved (suspended) takes no new visit: its page is hidden. The request closes by itself
  -- an hour before the visit, or a company office proposes another technician to the client.
  if new_status = 'confirmed' and exists (select 1 from public.pros p where p.id = b.pro_id and p.status = 'suspended') then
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
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status',
    jsonb_build_object('status', new_status) || case when eta_min is not null then jsonb_build_object('eta_min', eta_min) else '{}'::jsonb end);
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
  end if;
  if new_status = 'cancelled' then
    if client_acts then
      txt := case when b.starts_at is null then format('%s cancelled the request.', who)
                  else format('%s cancelled the visit for %s.', who, public.pacific_stamp(b.starts_at)) end;
      if b.pro_id is not null then perform public.notify(b.pro_id, txt, '/orders/' || b_id); end if;
      if b.company_id is not null then
        perform public.notify(m.profile_id, txt, '/business') from public.company_members m
          where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
      end if;
    elsif b.company_id is not null then
      -- The office cancelled a company visit: the client can ask the office for another time or technician (or book
      -- someone else), and the technician on it hears it too.
      perform public.notify(b.client_id, case when b.starts_at is null then format('%s cancelled your request. You can write to the office for another time or technician.', who)
        else format('%s cancelled your visit for %s. You can write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
      if b.pro_id is not null and b.pro_id is distinct from auth.uid() then
        perform public.notify(b.pro_id, case when b.starts_at is null then format('%s cancelled one of your jobs.', who)
          else format('%s cancelled your visit for %s.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
      end if;
    else
      perform public.notify(b.client_id, case when b.starts_at is null then format('%s cancelled your request. You can pick another pro.', who)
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

revoke execute on function public.set_booking_status(uuid, text, timestamptz, int, uuid) from public, anon;
grant execute on function public.set_booking_status(uuid, text, timestamptz, int, uuid) to authenticated, service_role;

-- 5. "Running late" (0084) also tells the office of a company visit.
create or replace function public.job_running_late(b_id uuid, minutes int) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare b public.bookings; eta timestamptz; who text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null
     or not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id)), false) then
    raise exception 'not allowed';
  end if;
  if b.status not in ('confirmed', 'on_the_way') then raise exception 'step changed: the job is now %', b.status; end if;
  if minutes is null or minutes < 5 or minutes > 180 then raise exception 'bad arrival time'; end if;
  -- five per visit time: each note keeps the visit time it was sent for, so a visit moved to another time (by the
  -- client, the pro or a company office) starts counting again (Codex Part 7 review 2)
  if (select count(*) from public.booking_events e where e.booking_id = b_id and e.type = 'late'
        and (e.payload->>'for')::timestamptz is not distinct from b.starts_at) >= 5 then
    raise exception 'too many late notes: write to the client in the chat';
  end if;
  if exists (select 1 from public.booking_events e where e.booking_id = b_id and e.type = 'late' and e.created_at > now() - interval '10 minutes') then
    raise exception 'too soon: one late note in 10 minutes';
  end if;
  eta := greatest(coalesce(b.eta_at, b.starts_at, now()), now()) + make_interval(mins => minutes);
  update public.bookings set eta_at = eta where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'late', jsonb_build_object('minutes', minutes, 'eta', eta, 'for', b.starts_at));
  who := case when b.pro_id is not null and auth.uid() = b.pro_id then public.public_name(b.pro_id)
              else coalesce((select name from public.companies where id = b.company_id), public.public_name(auth.uid())) end;
  perform public.notify(b.client_id, format('%s is running about %s min late: new arrival around %s.', who, minutes, public.pacific_stamp(eta)), '/orders/' || b_id);
  -- The office of a company visit hears it too: its technician's lateness is the office's business.
  if b.company_id is not null then
    perform public.notify(m.profile_id, format('%s is running about %s min late for the visit at %s: new arrival around %s.',
        coalesce(public.public_name(b.pro_id), 'The technician'), minutes, public.pacific_stamp(coalesce(b.starts_at, eta)), public.pacific_stamp(eta)), '/business/board')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid();
  end if;
  return eta;
end;
$$;


-- 6. The client's move (0074) and time pick (0074) also tell the office of a company visit.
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
  update public.bookings set starts_at = starts, status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'rescheduled', jsonb_build_object('from', b.starts_at, 'to', starts));
  perform public.notify(b.pro_id, 'The client moved the visit to another time. Please confirm the new time.', '/orders/' || b_id);
  -- The office of a company visit hears it too (it used to hear only of a cancel).
  if b.company_id is not null then
    perform public.notify(m.profile_id, format('%s moved the visit with %s from %s to %s. The new time needs a confirmation.',
        public.public_name(b.client_id), coalesce(public.public_name(b.pro_id), 'the technician'), public.pacific_stamp(b.starts_at), public.pacific_stamp(starts)), '/business#jobs')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
  end if;
end;
$$;

create or replace function public.set_booking_time(b_id uuid, starts timestamptz, addr text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; why text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status <> 'needs_time' then raise exception 'time already set'; end if;
  if char_length(coalesce(trim(addr), '')) < 5 then raise exception 'enter the job address'; end if;
  if b.pro_id is not null then
    why := public.visit_time_problem(b.pro_id, starts);
    if why is not null then raise exception 'visit time: %', why; end if;
  elsif starts is null or starts < now() + interval '1 hour' then
    raise exception 'visit time: pick a time in the future';
  end if;
  -- The license may have lapsed since the quote was accepted (or the technician left the company).
  if b.pro_id is not null and not public.pro_works_licensed(b.pro_id) and public.booking_job_needs_license(b.pro_id, b) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  update public.bookings set starts_at = starts, address = trim(addr), status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'time_set', jsonb_build_object('starts_at', starts));
  perform public.notify(b.pro_id, 'The client picked a time. Please confirm the visit.', '/orders/' || b_id);
  if b.company_id is not null then
    perform public.notify(m.profile_id, format('%s picked a time for the job: %s. The visit needs a confirmation.',
        public.public_name(b.client_id), public.pacific_stamp(starts)), '/business#jobs')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
  end if;
end;
$$;


-- 7. The office assigns or changes a technician (0074): the client's ask for another technician makes the office's
-- pick apply at once; a new time from a page that showed an old one is refused.
create or replace function public.office_assign(b_id uuid, new_pro uuid, new_start timestamptz, seen_start timestamptz default null,
  seen_pro text default null) returns text
language plpgsql security definer set search_path = public as $$
declare b public.bookings; tech_name text; old_name text; co text; waits boolean; same boolean; t timestamptz; asked boolean;
begin
  -- The technician's row is held first (for share), then the visit's, in the order company_remove_member takes them
  -- (the technician's row, then their visits): taking them off the team at this moment waits for this and then gives
  -- the job back to the office, or this waits for the removal and is refused. In the other order each could hold what
  -- the other needs, and the database cancelled one of the two as a deadlock.
  perform 1 from public.pros where id = new_pro for share;
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.company_id is null or not public.is_company_staff(b.company_id) then
    raise exception 'not allowed';
  end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  -- The technician on the way or at work stays: a change then put the job back to "confirmed" in the middle of the visit.
  if b.status in ('on_the_way', 'in_progress') then raise exception 'too late to change the technician: the visit is under way'; end if;
  -- The technician the page showed (seen_pro: '' for none; a page from before this rule sends nothing): another office
  -- user, or the client's yes to a proposal, may have changed it since, and a save from the old page would undo that
  -- unseen (two managers assigning the same waiting visit: the second one replaced the first one's technician).
  if seen_pro is not null and coalesce(b.pro_id::text, '') <> seen_pro then
    raise exception '%', case when b.pro_id is null then 'technician changed: no technician is on this visit now'
      else 'technician changed: another technician is on this visit now' end;
  end if;
  -- (Their row is held since the start, so they stay on the team until the job is given.)
  if not exists (select 1 from public.pros p where p.id = new_pro and p.company_id = b.company_id) then
    raise exception 'technician is not on this company team';
  end if;
  select display_name into tech_name from public.pros where id = new_pro;
  if exists (select 1 from public.pros p where p.id = new_pro and p.status = 'suspended') then
    raise exception 'technician unavailable: % cannot take jobs now', tech_name;
  end if;
  select display_name into old_name from public.pros where id = b.pro_id;
  select coalesce(name, 'The office') into co from public.companies where id = b.company_id;
  same := b.pro_id is not null and new_pro = b.pro_id;
  -- The client asked the office for another technician (ask_other_tech): the office's pick applies at once, with no
  -- second approval from the client.
  asked := exists (select 1 from public.office_requests r where r.booking_id = b_id and r.kind = 'other_tech' and r.closed_at is null);

  if b.pro_id is not null and b.chosen_by = 'client' and not asked then
    if same then raise exception 'same technician: pick another technician'; end if;
    -- The proposal keeps the client's time, so only the time the office saw (the client may have moved the visit, or
    -- picked one while the page showed none: a job from a quote waits for its time).
    if b.starts_at is distinct from seen_start then
      raise exception '%', case when seen_start is null or b.starts_at is null then 'time changed: the visit time changed meanwhile'
        else 'time changed: the client moved this visit' end;
    end if;
    -- The proposal keeps the client's time: a request nobody confirmed an hour before it is closing.
    if b.status = 'requested' and b.starts_at is not null and b.starts_at <= now() + interval '1 hour' then
      raise exception 'request closed: nobody confirmed this request an hour before the visit';
    end if;
    -- The client keeps their time, so the proposed technician must be free then (else the client's yes would fail).
    if public.pro_busy_at(new_pro, b.starts_at) then raise exception 'technician busy: % has that time blocked in their calendar', tech_name; end if;
    if b.starts_at is not null and exists (select 1 from public.bookings o where o.pro_id = new_pro and o.id <> b_id
         and o.status not in ('cancelled', 'done') and o.starts_at is not null and public.visit_range(o.starts_at) && public.visit_range(b.starts_at)) then
      raise exception 'bookings_no_overlap: % already has a visit at that time', tech_name;
    end if;
    update public.bookings set swap_proposed_pro = new_pro where id = b_id;
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (b_id, auth.uid(), 'swap_proposed', jsonb_build_object('from', b.pro_id, 'to', new_pro));
    -- The note opens the order, where the client answers (and so it also goes by email: notes that open /account do not).
    perform public.notify(b.client_id, format('%s asks to change your technician to %s. Your approval is needed.', co, tech_name), '/orders/' || b_id);
    return 'proposed';
  end if;

  -- A job from an accepted quote whose client has not given the time and address yet (the technician left before
  -- that) waits for them again, so the client can still pick them (and the time stays empty until then);
  -- otherwise the visit is confirmed, and a confirmed visit needs its arrival time, in the future.
  waits := b.quote_id is not null and coalesce(trim(b.address), '') = '';
  if same and (waits or new_start is null or new_start = b.starts_at) then
    raise exception 'same technician: pick another technician or a new arrival time';
  end if;
  if not waits then
    -- A new time from a page that showed another time (another office user or the client changed it meanwhile) would
    -- replace that change unseen.
    if new_start is not null and new_start is distinct from b.starts_at and seen_pro is not null and seen_start is distinct from b.starts_at then
      raise exception 'time changed: the visit time changed meanwhile';
    end if;
    if coalesce(new_start, b.starts_at) is null then raise exception 'arrival time: pick the arrival time'; end if;
    if coalesce(new_start, b.starts_at) < now() then raise exception 'visit time: pick a time in the future'; end if;
    -- Keeping the time the client asked for confirms their request (an office-chosen visit the client moved waits as
    -- "requested", like any other; a visit waits for a technician as "assigning", also after its technician left the
    -- company): only the time the office saw, and a request only before it closed.
    if b.status in ('requested', 'assigning') and b.starts_at is not null and (new_start is null or new_start = b.starts_at) then
      if seen_start is distinct from b.starts_at then raise exception 'time changed: the client moved this visit'; end if;
      if b.status = 'requested' and b.starts_at <= now() + interval '1 hour' then
        raise exception 'too late to confirm: the request closed an hour before the visit';
      end if;
    end if;
    -- Any other visit keeps its time too only as the page showed it (another office user may have set a new one, or
    -- the client picked one while the page showed none).
    if b.starts_at is not null and (new_start is null or new_start = b.starts_at) and seen_start is distinct from b.starts_at then
      raise exception 'time changed: the visit time changed meanwhile';
    end if;
    if public.pro_busy_at(new_pro, coalesce(new_start, b.starts_at)) then
      raise exception 'technician busy: % has that time blocked in their calendar', tech_name;
    end if;
  end if;
  t := case when waits then null else coalesce(new_start, b.starts_at) end;
  update public.bookings
     set pro_id = new_pro, starts_at = t,
         status = case when waits then 'needs_time' else 'confirmed' end,
         chosen_by = 'office', swap_proposed_pro = null
   where id = b_id;
  if same then
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (b_id, auth.uid(), 'office_time', jsonb_build_object('from', b.starts_at, 'to', t));
    perform public.notify(b.client_id, format('%s set a new arrival time for your visit: %s.', co, public.pacific_stamp(t)), '/orders/' || b_id);
    perform public.notify(new_pro, format('%s set a new arrival time for your visit: %s.', co, public.pacific_stamp(t)), '/orders/' || b_id);
    return 'time_set';
  end if;
  insert into public.booking_events (booking_id, actor_id, type, payload)
    values (b_id, auth.uid(), case when b.pro_id is null then 'assigned' else 'reassigned' end,
            jsonb_build_object('from', b.pro_id, 'to', new_pro));
  perform public.notify(b.client_id,
    case when b.pro_id is null and t is null then format('%s assigned %s to your visit.', co, tech_name)
         when b.pro_id is null then format('%s assigned %s to your visit for %s.', co, tech_name, public.pacific_stamp(t))
         when t is null then format('%s changed your technician: %s → %s.', co, old_name, tech_name)
         else format('%s changed your technician: %s → %s. The visit: %s.', co, old_name, tech_name, public.pacific_stamp(t)) end,
    '/orders/' || b_id);
  perform public.notify(new_pro, case when t is null then 'You have a new job assigned.'
    else format('You have a new job assigned for %s.', public.pacific_stamp(t)) end, '/orders/' || b_id);
  -- The technician taken off the visit hears it too (the job only left their list).
  if b.pro_id is not null then
    perform public.notify(b.pro_id, case when b.starts_at is null then format('%s gave one of your jobs to another technician.', co)
      else format('%s gave your visit for %s to another technician.', co, public.pacific_stamp(b.starts_at)) end, '/pro');
  end if;
  return case when b.pro_id is null then 'assigned' else 'reassigned' end;
end;
$$;

revoke execute on function public.office_assign(uuid, uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.office_assign(uuid, uuid, timestamptz, timestamptz, text) to authenticated;

-- 8. The upkeep every 15 minutes (0074) also tells the office of a company visit nobody set off for.
create or replace function public.booking_upkeep() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; since timestamptz;
begin
  perform public.auto_confirm_done();
  -- Not confirmed an hour before its time: the request closes, both sides hear it and the time is free again.
  for r in select b.id, b.client_id, b.pro_id, b.starts_at from public.bookings b
            where b.status = 'requested' and b.starts_at is not null and b.starts_at <= now() + interval '1 hour'
            for update skip locked loop
    update public.bookings set status = 'cancelled', swap_proposed_pro = null where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type, payload) values (r.id, null, 'expired', jsonb_build_object('starts_at', r.starts_at));
    perform public.notify(r.client_id, format('%s did not confirm the visit for %s in time, so the request was closed. You can pick another time or another pro.',
      coalesce(public.public_name(r.pro_id), 'The pro'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    if r.pro_id is not null then
      perform public.notify(r.pro_id, format('The request from %s for %s closed: it was not confirmed in time.',
        public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    end if;
    n := n + 1;
  end loop;
  -- One reminder to the pro when a request (or its new time) has waited 3 hours. The rows are locked: a confirm at this
  -- moment gets no reminder, and two runs at once send one.
  for r in select b.id, b.client_id, b.pro_id, b.starts_at, b.created_at from public.bookings b
            where b.status = 'requested' and b.pro_id is not null and b.starts_at > now() + interval '1 hour'
            for update of b skip locked loop
    since := coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = r.id and e.type in ('created', 'rescheduled', 'time_set')), r.created_at);
    if since < now() - interval '3 hours'
       and not exists (select 1 from public.booking_events e where e.booking_id = r.id and e.type = 'reminded' and e.created_at >= since) then
      insert into public.booking_events (booking_id, actor_id, type) values (r.id, null, 'reminded');
      perform public.notify(r.pro_id, format('Reminder: %s is waiting for your answer about the visit on %s.',
        public.public_name(r.client_id), public.pacific_stamp(r.starts_at)), '/orders/' || r.id);
    end if;
  end loop;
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

revoke execute on function public.booking_upkeep() from public, anon, authenticated;

-- 9. Invite links (0057): an office member opening their own team's link is not the invited person.
create or replace function public.invite_opened(invite_code text)
returns void language sql security definer set search_path = public as $$
  update public.company_invites set opened_at = now()
  where code = invite_code and opened_at is null and used_by is null and expires_at > now() and auth.uid() is not null
    -- someone of the company itself (the owner checking the link) is not the invited person
    and not exists (select 1 from public.company_members m where m.company_id = company_invites.company_id and m.profile_id = auth.uid());
$$;


-- 10. Invite links keep who made them (the office sees it), and the link page names the company and who invites
-- before the person signs in: only for the link's own code, with the company's name, the first name of who made it,
-- the role, whether the link still works and whether the office filled in the technician's profile (not what it holds).
alter table public.company_invites alter column created_by set default auth.uid();
create or replace function public.invite_preview(invite_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('company', c.name, 'inviter', nullif(split_part(coalesce(nullif(public.public_name(i.created_by), 'NovaFides member'), ''), ' ', 1), ''),
           'role', i.role, 'state', case when i.used_by is not null then 'used' when i.expires_at <= now() then 'expired' else 'valid' end,
           'prepared', coalesce(length(btrim(i.prefill->>'name')), 0) >= 3)
    from public.company_invites i join public.companies c on c.id = i.company_id
   where i.code = invite_code;
$$;
revoke execute on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;

-- 11. The visit's history for its office: each step with who made it (the client, a technician, the office or the
-- site itself), so the office sees who assigned the technician, who moved the time and who marked the job done. Only the
-- company's owner and managers; names as the site shows them anywhere else.
-- The role is kept with each step when it is made (booking_events.actor_role): a technician made manager later, or one
-- who left the team, still shows as the technician for the steps they made then. Older steps take today's role.
alter table public.booking_events add column if not exists actor_role text;
create or replace function public.booking_events_role() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  new.actor_role := null; -- never what the insert says: worked out here
  if new.actor_id is null then return new; end if;
  select * into b from public.bookings where id = new.booking_id;
  if b.company_id is null then return new; end if;
  new.actor_role := case when new.actor_id = b.client_id then 'client'
    -- a technician leaving the team on their own: their team row is gone by the time their visits are given back
    when new.type = 'tech_left' and new.actor_id::text = new.payload->>'from' then 'technician'
    else coalesce((select case when m.role = 'technician' then 'technician' else 'office' end from public.company_members m
                    where m.company_id = b.company_id and m.profile_id = new.actor_id), 'other') end;
  return new;
end;
$$;
revoke execute on function public.booking_events_role() from public, anon, authenticated;
drop trigger if exists booking_events_role on public.booking_events;
create trigger booking_events_role before insert on public.booking_events for each row execute function public.booking_events_role();
create or replace function public.visit_history(b_id uuid) returns table (type text, created_at timestamptz, payload jsonb, actor text, actor_role text)
language sql stable security definer set search_path = public as $$
  select e.type, e.created_at, e.payload,
         case when e.actor_id is not null then public.public_name(e.actor_id) end,
         case when e.actor_id is null then 'site' when e.actor_role is not null then e.actor_role when e.actor_id = b.client_id then 'client'
              else coalesce((select case when m.role = 'technician' then 'technician' else 'office' end from public.company_members m
                              where m.company_id = b.company_id and m.profile_id = e.actor_id), 'other') end
    from public.bookings b join public.booking_events e on e.booking_id = b.id
   where b.id = b_id and b.company_id is not null and public.is_company_staff(b.company_id)
   order by e.created_at, e.id;
$$;
revoke execute on function public.visit_history(uuid) from public, anon;
grant execute on function public.visit_history(uuid) to authenticated;

-- 12. The office's phone for its own team: a company's technicians see "Call the office" on Today. Only the company's
-- members read it (it is not on the public company page); the owner and managers set it.
create table if not exists public.company_private (
  company_id uuid primary key references public.companies (id) on delete cascade,
  office_phone text check (office_phone is null or char_length(office_phone) between 7 and 30),
  updated_at timestamptz not null default now()
);
alter table public.company_private enable row level security;
drop policy if exists company_private_read on public.company_private;
create policy company_private_read on public.company_private for select
  using (exists (select 1 from public.company_members m where m.company_id = company_private.company_id and m.profile_id = auth.uid()));
drop policy if exists company_private_write on public.company_private;
create policy company_private_write on public.company_private for all
  using (public.is_company_staff(company_id)) with check (public.is_company_staff(company_id));
revoke all on public.company_private from anon;
grant select, insert, update, delete on public.company_private to authenticated;

-- 13. The office's chats where the other side spoke last (a client, or one of its own technicians writing to the office),
-- the longest wait first: the office's first screen counts them (as pro_waiting_chats does for a pro, 0082).
create or replace function public.office_waiting_chats(cid uuid) returns table (conversation_id uuid, client_id uuid, client_name text, since timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.client_id, nullif(trim(p.full_name), ''), t.at
    from public.conversations c
    cross join lateral (
      select max(m.created_at) as at from public.messages m
       where m.conversation_id = c.id and m.sender_id = c.client_id and not coalesce(m.auto, false)
    ) t
    left join public.profiles p on p.id = c.client_id
   where public.is_company_staff(cid) and c.company_id = cid and c.peer_id is null and t.at is not null
     and t.at > coalesce((select max(m.created_at) from public.messages m
                           where m.conversation_id = c.id and m.sender_id is distinct from c.client_id and not coalesce(m.auto, false)), '-infinity')
     and t.at > coalesce((select max(q.created_at) from public.quotes q where q.conversation_id = c.id), '-infinity')
   order by t.at;
$$;
revoke execute on function public.office_waiting_chats(uuid) from public, anon;
grant execute on function public.office_waiting_chats(uuid) to authenticated;

commit;
