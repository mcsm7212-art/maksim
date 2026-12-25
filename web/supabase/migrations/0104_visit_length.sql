-- 0104: how long a visit takes (an audit of the site, 24 December 2026; goes with 0102 and 0103).
--
-- Until now every visit took two hours in the calendar. A quote said "4 hours" only in words: the client accepted it, and
-- another client could book the time two hours later, in the middle of the same job.
--
--  1. A visit and a quote carry their length: 1 to 12 hours, or whole days. Nobody said it: the calendar keeps two hours, as before.
--  2. The whole length is kept: in the open times, when a time is picked or moved, when the office gives a visit to a technician.
--  3. An accepted quote gives its length to the visit. When another visit stands in the way, the calendar keeps what is free and
--     the pro (and the office) hear it. The pro and the office can set the length by hand, the client hears the new one.

-- 1. The length ----------------------------------------------------------------------------------------------------------
-- One number, in hours: 1 to 12 for a visit of one day; for a job of several days the hours from the start on the first day to
-- the evening of the last one (24 for each further day and 10 for the last: 34 = two days, 58 = three days, up to 14 days).
alter table public.bookings add column if not exists hours smallint;
alter table public.bookings drop constraint if exists bookings_hours_check;
alter table public.bookings add constraint bookings_hours_check check (hours between 1 and 12 or (hours between 34 and 322 and hours % 24 = 10));
comment on column public.bookings.hours is 'How long the visit takes, in hours (null: nobody said, the calendar keeps two). 34, 58, 82 ...: two, three, four days.';
alter table public.quotes add column if not exists hours smallint;
alter table public.quotes drop constraint if exists quotes_hours_check;
alter table public.quotes add constraint quotes_hours_check check (hours between 1 and 12 or (hours between 34 and 322 and hours % 24 = 10));
comment on column public.quotes.hours is 'How long the job takes by the quote, counted as bookings.hours (null: not said, or only in words in "duration").';

create or replace function public.visit_hours_ok(h int) returns boolean language sql immutable parallel safe set search_path = public as $$
  select coalesce(h between 1 and 12 or (h between 34 and 322 and h % 24 = 10), false);
$$;
revoke all on function public.visit_hours_ok(int) from public, anon, authenticated;

-- The length in words, for the notes: "1 hour", "4 hours", "3 days" (lib/notes.ts knows them in three languages).
create or replace function public.visit_hours_words(h int) returns text language sql immutable parallel safe set search_path = public as $$
  select case when h > 12 then ((h + 23) / 24) || ' days' when h = 1 then '1 hour' else coalesce(h, 2) || ' hours' end;
$$;
revoke all on function public.visit_hours_words(int) from public, anon, authenticated;

-- The greatest length that is not longer than the wanted one and fits into so many free hours.
create or replace function public.visit_hours_within(want int, free numeric) returns int language sql immutable parallel safe set search_path = public as $$
  select max(h) from (select generate_series(1, 12) h union all select generate_series(34, 322, 24)) x where h <= want and h <= free;
$$;
revoke all on function public.visit_hours_within(int, numeric) from public, anon, authenticated;

-- The time a visit takes in the calendar. Fixed hours, so the same for every time zone. (Everybody who writes a visit needs the
-- right to run it: the rule against two visits at one time below calls it.)
create or replace function public.visit_range(t timestamptz, hours int) returns tstzrange
language sql immutable parallel safe set search_path = public as $$
  select tstzrange(t, t + coalesce(hours, 2) * interval '1 hour');
$$;
revoke all on function public.visit_range(timestamptz, int) from public;
grant execute on function public.visit_range(timestamptz, int) to anon, authenticated, service_role;

-- 2. The whole length is kept ----------------------------------------------------------------------------------------------
alter table public.bookings drop constraint if exists bookings_no_overlap;
alter table public.bookings add constraint bookings_no_overlap exclude using gist
  (pro_id with =, public.visit_range(starts_at, hours) with &&)
  where (status not in ('cancelled', 'done') and pro_id is not null and starts_at is not null);

-- A new visit takes the length of the quote the client accepted, whatever the request itself says (the name puts it after
-- bookings_before_insert, which has checked the quote by then).
create or replace function public.booking_hours() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.hours := (select q.hours from public.quotes q where q.id = new.quote_id);
  return new;
end;
$$;
revoke all on function public.booking_hours() from public, anon, authenticated;
drop trigger if exists bookings_hours on public.bookings;
create trigger bookings_hours before insert on public.bookings for each row execute function public.booking_hours();

-- Busy times of a pro, for the open times on the site: visits with their length, and the pro's own calendar.
create or replace function public.pro_busy_ranges(p_id uuid) returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.starts_at, upper(public.visit_range(b.starts_at, b.hours)) from public.bookings b
    where b.pro_id = p_id and b.starts_at is not null and upper(public.visit_range(b.starts_at, b.hours)) > now() and b.status not in ('cancelled', 'done')
  union all
  select x.starts_at, x.ends_at from public.pro_busy x where x.pro_id = p_id and x.ends_at > now();
$$;
revoke all on function public.pro_busy_ranges(uuid) from public;
grant execute on function public.pro_busy_ranges(uuid) to anon, authenticated, service_role;

create or replace function public.pros_busy_ranges(p_ids uuid[]) returns table (pro_id uuid, ranges jsonb)
language sql stable security definer set search_path = public as $$
  select r.pro_id, jsonb_agg(jsonb_build_array(r.s, r.e) order by r.s) from (
    select b.pro_id, b.starts_at as s, upper(public.visit_range(b.starts_at, b.hours)) as e from public.bookings b
      where b.pro_id = any (p_ids[1:500]) and b.starts_at is not null and upper(public.visit_range(b.starts_at, b.hours)) > now()
        and b.starts_at < now() + interval '15 days' and b.status not in ('cancelled', 'done')
    union all
    select x.pro_id, x.starts_at, x.ends_at from public.pro_busy x
      where x.pro_id = any (p_ids[1:500]) and x.ends_at > now() and x.starts_at < now() + interval '15 days'
  ) r group by r.pro_id;
$$;
revoke all on function public.pros_busy_ranges(uuid[]) from public;
grant execute on function public.pros_busy_ranges(uuid[]) to anon, authenticated, service_role;

-- Why a client may not take this time with this pro (null = fine). Mirrors lib/time.ts visitStarts and lib/data.ts openSlots.
drop function if exists public.visit_time_problem(uuid, timestamptz);
create or replace function public.visit_time_problem(p_pro uuid, t timestamptz, hrs int default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare loc timestamp; m int; s int; r record; ok boolean := false; c timestamptz; h int := coalesce(hrs, 2); opens int; closes timestamptz;
begin
  if t is null then return 'pick a time'; end if;
  if t < now() + interval '2 hours' then return 'pick a time in the future'; end if;
  -- the calendar's 14 days: today and the next 13 (Pacific)
  if (t at time zone 'America/Los_Angeles')::date >= (now() at time zone 'America/Los_Angeles')::date + 14 then
    return 'pick a time from the calendar';
  end if;
  loc := t at time zone 'America/Los_Angeles';
  if extract(second from loc) <> 0 then return 'pick a time from the calendar'; end if;
  m := extract(hour from loc)::int * 60 + extract(minute from loc)::int;
  for r in select a.start_time, a.end_time from public.availability_rules a
            where a.pro_id = p_pro and a.weekday = extract(dow from loc)::int loop
    s := extract(hour from r.start_time)::int * 60 + extract(minute from r.start_time)::int;
    -- Closing time as a real moment; one the spring clock change skips (2:30 AM that day) ends the stretch when the
    -- clocks jump, as the calendar counts it.
    c := (loc::date + r.end_time) at time zone 'America/Los_Angeles';
    if (c at time zone 'America/Los_Angeles') <> loc::date + r.end_time then
      c := date_trunc('hour', loc::date + r.end_time) at time zone 'America/Los_Angeles';
    end if;
    -- (a stretch shorter than two hours has no visit in it, so the day does not begin with it)
    if r.end_time - r.start_time >= interval '2 hours' then opens := least(opens, s); end if;
    closes := greatest(closes, c);
    if m >= s and (m - s) % 120 = 0 and t + interval '2 hours' <= c then
      ok := true;
    end if;
  end loop;
  if not ok then return 'pick a time from the calendar'; end if;
  -- A longer visit ends by the end of the working day; one longer than the day starts with it.
  if h > 2 and m > opens and t + h * interval '1 hour' > closes then return 'too late for this job'; end if;
  if exists (select 1 from public.pro_busy x where x.pro_id = p_pro and tstzrange(x.starts_at, x.ends_at) && public.visit_range(t, h)) then
    return 'that time was just taken';
  end if;
  return null;
end;
$$;
revoke all on function public.visit_time_problem(uuid, timestamptz, int) from public, anon, authenticated;

-- A time the pro blocked in their own calendar during the visit.
drop function if exists public.pro_busy_at(uuid, timestamptz);
create or replace function public.pro_busy_at(p_pro uuid, t timestamptz, hrs int default null) returns boolean
language sql stable security definer set search_path = public as $$
  select t is not null and exists (select 1 from public.pro_busy x where x.pro_id = p_pro
    and tstzrange(x.starts_at, x.ends_at) && public.visit_range(t, hrs));
$$;
revoke all on function public.pro_busy_at(uuid, timestamptz, int) from public, anon, authenticated;

-- The client picks the time of a job from a quote, or moves the visit: the whole length has to be free.
create or replace function public.set_booking_time(b_id uuid, starts timestamptz, addr text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; why text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status <> 'needs_time' then raise exception 'time already set'; end if;
  if char_length(coalesce(trim(addr), '')) < 5 then raise exception 'enter the job address'; end if;
  if b.pro_id is not null then
    why := public.visit_time_problem(b.pro_id, starts, b.hours);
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
  perform public.notify(b.pro_id, format('%s picked a time: %s. Please confirm the visit.', public.public_name(b.client_id), public.pacific_stamp(starts)), '/orders/' || b_id);
  if b.company_id is not null then
    perform public.notify(m.profile_id, format('%s picked a time for the job: %s. The visit needs a confirmation.',
        public.public_name(b.client_id), public.pacific_stamp(starts)), '/business#jobs')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
  end if;
end;
$$;

create or replace function public.reschedule_booking(b_id uuid, starts timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; why text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status not in ('requested', 'confirmed') or b.pro_id is null then raise exception 'this visit cannot be moved now'; end if;
  if starts = b.starts_at then return; end if;
  why := public.visit_time_problem(b.pro_id, starts, b.hours);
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

create or replace function public.answer_swap(b_id uuid, accept boolean, shown_pro uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; co text; me text := public.public_name(auth.uid());
begin
  -- A yes holds the row of the technician it names first (for share) and then the visit's, in the order
  -- company_remove_member takes them (the technician's row, then their visits and the proposals of them): a yes at the
  -- moment that technician leaves waits for the removal and hears that the proposal ended, and neither waits for what
  -- the other holds (in the other order the database cancelled one of the two as a deadlock).
  if accept and shown_pro is not null then perform 1 from public.pros where id = shown_pro for share; end if;
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not allowed'; end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if b.status in ('on_the_way', 'in_progress') then raise exception 'too late to change the technician: the visit is under way'; end if;
  -- A request nobody confirmed an hour before its time is closing (booking_upkeep cancels it): no yes to a new
  -- technician then (a no only clears the proposal).
  if accept and b.status = 'requested' and b.starts_at is not null and b.starts_at <= now() + interval '1 hour' then
    raise exception 'request closed: nobody confirmed this request an hour before the visit';
  end if;
  if b.swap_proposed_pro is null then raise exception 'no proposal: the office withdrew it or chose another way'; end if;
  if shown_pro is distinct from b.swap_proposed_pro then
    raise exception 'the proposal changed: the office proposed another technician';
  end if;
  -- Only a technician of the company that runs the job can be proposed (office_assign checks the same), and not one
  -- suspended since the proposal (the row is held since the start: it is the one the answer named).
  if accept and (b.company_id is null or not exists (select 1 from public.pros p where p.id = b.swap_proposed_pro and p.company_id = b.company_id)) then
    raise exception 'not allowed';
  end if;
  if accept and exists (select 1 from public.pros p where p.id = b.swap_proposed_pro and p.status <> 'verified') then
    raise exception 'technician unavailable: the proposed technician cannot take jobs now';
  end if;
  if accept and public.pro_busy_at(b.swap_proposed_pro, b.starts_at, b.hours) then
    raise exception 'technician busy: the proposed technician has that time blocked in their calendar';
  end if;
  if accept then
    update public.bookings set pro_id = b.swap_proposed_pro, swap_proposed_pro = null where id = b_id;
    perform public.notify(b.swap_proposed_pro, case when b.starts_at is null then format('%s accepted you for a job.', me)
      when b.status = 'requested' then format('%s accepted you for the visit on %s. Please confirm it.', me, public.pacific_stamp(b.starts_at))
      else format('%s accepted you for the visit on %s.', me, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
    -- The technician taken off the visit hears it too, as when the office changes the technician itself (the job only
    -- left their list, and they might still drive there).
    if b.pro_id is not null then
      select coalesce(name, 'The office') into co from public.companies where id = b.company_id;
      perform public.notify(b.pro_id, case when b.starts_at is null then format('%s gave one of your jobs to another technician.', co)
        else format('%s gave your visit for %s to another technician.', co, public.pacific_stamp(b.starts_at)) end, '/pro');
    end if;
  else
    update public.bookings set swap_proposed_pro = null where id = b_id;
  end if;
  insert into public.booking_events (booking_id, actor_id, type, payload)
    values (b_id, auth.uid(), case when accept then 'swap_accepted' else 'swap_declined' end, '{}');
  if b.company_id is not null then
    perform public.notify(m.profile_id, case
        when accept and b.starts_at is null then format('%s agreed: %s takes the job.', me, public.public_name(b.swap_proposed_pro))
        when accept then format('%s agreed: %s comes to the visit on %s.', me, public.public_name(b.swap_proposed_pro), public.pacific_stamp(b.starts_at))
        when b.starts_at is null then format('%s kept %s for the job.', me, public.public_name(b.pro_id))
        else format('%s kept %s for the visit on %s.', me, public.public_name(b.pro_id), public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id)
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager');
  end if;
end;
$$;

-- The office gives a visit to a technician who is free for all of it, and may say how long it takes.
drop function if exists public.office_assign(uuid, uuid, timestamptz, timestamptz, text);
create or replace function public.office_assign(b_id uuid, new_pro uuid, new_start timestamptz, seen_start timestamptz default null,
  seen_pro text default null, hrs int default null) returns text
language plpgsql security definer set search_path = public as $$
declare b public.bookings; tech_name text; old_name text; co text; waits boolean; same boolean; t timestamptz; asked boolean; h int;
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
  -- The office sends only a person whom NovaFides has checked (0103; until now only the list on the page left the others out).
  -- One who is on the visit already keeps it: the client chose them, and the office may set another time.
  if new_pro is distinct from b.pro_id and exists (select 1 from public.pros p where p.id = new_pro and p.status <> 'verified') then
    raise exception 'technician not checked: NovaFides has not checked % yet', tech_name;
  end if;
  select display_name into old_name from public.pros where id = b.pro_id;
  select coalesce(name, 'The office') into co from public.companies where id = b.company_id;
  same := b.pro_id is not null and new_pro = b.pro_id;
  -- How long the visit takes, when the office says it (0104).
  if hrs is not null and not public.visit_hours_ok(hrs) then raise exception 'visit hours: pick how long the visit takes'; end if;
  h := coalesce(hrs, b.hours);
  if same and h is distinct from b.hours and (new_start is null or new_start = b.starts_at) then
    if seen_start is distinct from b.starts_at then raise exception 'time changed: the visit time changed meanwhile'; end if;
    perform public.set_visit_hours(b_id, h);
    return 'hours_set';
  end if;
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
    if public.pro_busy_at(new_pro, b.starts_at, h) then raise exception 'technician busy: % has that time blocked in their calendar', tech_name; end if;
    if b.starts_at is not null and exists (select 1 from public.bookings o where o.pro_id = new_pro and o.id <> b_id
         and o.status not in ('cancelled', 'done') and o.starts_at is not null and public.visit_range(o.starts_at, o.hours) && public.visit_range(b.starts_at, h)) then
      raise exception 'bookings_no_overlap: % already has a visit at that time', tech_name;
    end if;
    if h is distinct from b.hours then perform public.set_visit_hours(b_id, h); end if;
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
    if public.pro_busy_at(new_pro, coalesce(new_start, b.starts_at), h) then
      raise exception 'technician busy: % has that time blocked in their calendar', tech_name;
    end if;
  end if;
  t := case when waits then null else coalesce(new_start, b.starts_at) end;
  update public.bookings
     set pro_id = new_pro, starts_at = t, hours = h,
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
  perform public.notify(new_pro, case when t is null then format('%s assigned you a job with %s.', co, public.public_name(b.client_id))
    else format('%s assigned you a visit with %s for %s.', co, public.public_name(b.client_id), public.pacific_stamp(t)) end, '/orders/' || b_id);
  -- The technician taken off the visit hears it too (the job only left their list).
  if b.pro_id is not null then
    perform public.notify(b.pro_id, case when b.starts_at is null then format('%s gave one of your jobs to another technician.', co)
      else format('%s gave your visit for %s to another technician.', co, public.pacific_stamp(b.starts_at)) end, '/pro');
  end if;
  return case when b.pro_id is null then 'assigned' else 'reassigned' end;
end;
$$;
revoke all on function public.office_assign(uuid, uuid, timestamptz, timestamptz, text, int) from public, anon;
grant execute on function public.office_assign(uuid, uuid, timestamptz, timestamptz, text, int) to authenticated, service_role;

-- A promised helper takes the inviter's time too: what the visit itself does not take already.
create or replace function public.invite_takes_time() returns trigger
language plpgsql security definer set search_path = public as $$
declare whole tstzrange := tstzrange(new.starts_at, new.starts_at + make_interval(hours => new.hours)); visit tstzrange;
begin
  delete from public.pro_busy where invite_id = new.id;
  if new.status = 'yes' then
    insert into public.pro_busy (pro_id, starts_at, ends_at, invite_id) values (new.to_id, lower(whole), upper(whole), new.id);
    -- the inviter's own visit on the site takes its time already: the rest of the agreed time is added
    if new.booking_id is not null then select public.visit_range(b.starts_at, b.hours) into visit from public.bookings b where b.id = new.booking_id and b.starts_at is not null; end if;
    insert into public.pro_busy (pro_id, starts_at, ends_at, invite_id)
      select new.from_id, lower(r), upper(r), new.id
        from unnest(tstzmultirange(whole) - case when visit is null then '{}'::tstzmultirange else tstzmultirange(visit) end) r;
  end if;
  return null;
end;
$$;

-- The calendar on the pro's phone shows the same length.
create or replace function public.calendar_feed(token text)
returns table (id uuid, starts_at timestamptz, status text, service_id text, address text, notes text, client_name text, updated timestamptz, hours int, kind text)
language sql stable security definer set search_path = public as $$
  -- a visit takes its own length (two hours when nobody said it); with a helper, at least as long as the two agreed
  select b.id, b.starts_at, b.status, b.service_id, b.address, b.notes, case when b.status = 'requested' then public.public_name(b.client_id) else p.full_name end, b.created_at,
         greatest(coalesce(b.hours, 2), (select ceil(extract(epoch from max(v.starts_at + make_interval(hours => v.hours)) - b.starts_at) / 3600)::int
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

-- 3. Who sets the length ----------------------------------------------------------------------------------------------------
-- Gives a visit the length it wants, or as much of it as is free until the pro's next visit. Returns the start of that next
-- visit when the whole length did not fit (null: all of it is kept). For the functions below: the caller holds the visit's row.
create or replace function public.visit_takes(b_id uuid, want int) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare b public.bookings; nxt timestamptz; fit int;
begin
  select * into b from public.bookings where id = b_id;
  begin
    update public.bookings set hours = want where id = b_id;
    return null;
  exception when exclusion_violation then null;
  end;
  select min(o.starts_at) into nxt from public.bookings o
   where o.pro_id = b.pro_id and o.id <> b_id and o.status not in ('cancelled', 'done') and o.starts_at > b.starts_at;
  fit := public.visit_hours_within(want, extract(epoch from nxt - b.starts_at) / 3600);
  if fit > coalesce(b.hours, 2) then
    begin
      update public.bookings set hours = fit where id = b_id;
    exception when exclusion_violation then null; -- one more visit was booked at this very moment: the length stays as it was
    end;
  end if;
  return nxt;
end;
$$;
revoke all on function public.visit_takes(uuid, int) from public, anon, authenticated;

-- The pro (or the technician, or the office of a company visit) says how long the visit takes. A time where another visit of
-- the same pro starts is refused with the start of that visit. The other people of the visit hear a new length.
create or replace function public.set_visit_hours(b_id uuid, hrs int) returns text
language plpgsql security definer set search_path = public as $$
declare b public.bookings; nxt timestamptz; who text; staff boolean;
begin
  select * into b from public.bookings where id = b_id for update;
  staff := b.company_id is not null and coalesce(public.is_company_staff(b.company_id), false);
  if b.id is null or auth.uid() is null or not (b.pro_id is not distinct from auth.uid() or staff) then raise exception 'not allowed'; end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if not public.visit_hours_ok(hrs) then raise exception 'visit hours: pick how long the visit takes'; end if;
  if b.hours is not distinct from hrs then return 'same'; end if;
  begin
    update public.bookings set hours = hrs where id = b_id;
  exception when exclusion_violation then
    select min(o.starts_at) into nxt from public.bookings o
     where o.pro_id = b.pro_id and o.id <> b_id and o.status not in ('cancelled', 'done') and o.starts_at > b.starts_at;
    raise exception 'visit hours: the next visit starts at %', public.pacific_stamp(nxt);
  end;
  -- a helper of this visit: the inviter's calendar counts the rest of the agreed time again
  update public.job_invites set hours = hours where booking_id = b_id and status = 'yes';
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'visit_hours', jsonb_build_object('from', b.hours, 'to', hrs));
  if b.starts_at is not null and b.status in ('confirmed', 'on_the_way', 'in_progress') and coalesce(b.hours, 2) <> hrs then
    who := case when b.pro_id is not distinct from auth.uid() then public.public_name(b.pro_id)
                else coalesce((select c.name from public.companies c where c.id = b.company_id), 'The office') end;
    perform public.notify(b.client_id, format('%s: your visit on %s will take about %s.', who, public.pacific_stamp(b.starts_at), public.visit_hours_words(hrs)), '/orders/' || b_id);
    if b.company_id is not null then
      perform public.notify(m.profile_id, format('%s: the visit with %s on %s will take about %s.', who, public.public_name(b.client_id), public.pacific_stamp(b.starts_at),
          public.visit_hours_words(hrs)), '/orders/' || b_id)
        from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid() and m.profile_id is distinct from b.pro_id;
    end if;
    if b.pro_id is distinct from auth.uid() then
      perform public.notify(b.pro_id, format('%s: the visit with %s on %s will take about %s.', who, public.public_name(b.client_id), public.pacific_stamp(b.starts_at),
          public.visit_hours_words(hrs)), '/orders/' || b_id);
    end if;
  end if;
  return 'set';
end;
$$;
revoke all on function public.set_visit_hours(uuid, int) from public, anon;
grant execute on function public.set_visit_hours(uuid, int) to authenticated, service_role;

-- The client accepts a quote: its length becomes the length of the visit.
CREATE OR REPLACE FUNCTION public.accept_quote(q_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q public.quotes; b public.bookings; b_id uuid; bk uuid; who uuid; lic boolean; qp uuid; nxt timestamptz;
begin
  select booking_id, client_id, pro_id into bk, who, qp from public.quotes where id = q_id;
  if auth.uid() is null or who is distinct from auth.uid() then raise exception 'not your quote'; end if;
  if bk is not null then
    select * into b from public.bookings where id = bk for update;
  else
    -- A new job takes the pro's team as it is when the job is made (booking_before_insert). The pro's row is held
    -- (for share) until then, before the quote's, so a move to another team (accept_invite takes the pro's row first)
    -- waits for this step, or this step waits for the move and then checks the new team's license.
    perform 1 from public.pros where id = qp for share;
  end if;
  select * into q from public.quotes where id = q_id for update;
  if q.id is null or q.client_id is distinct from auth.uid() then raise exception 'not your quote'; end if;
  -- accepted meanwhile (a new job was made for it): no longer open
  if q.status <> 'sent' or q.booking_id is distinct from bk then raise exception 'quote is no longer open'; end if;
  if q.valid_until is not null and q.valid_until < (now() at time zone 'America/Los_Angeles')::date then raise exception 'quote expired'; end if;
  if q.booking_id is not null then
    if b.id is null or b.client_id is distinct from q.client_id or b.pro_id is distinct from q.pro_id
       or b.status in ('done', 'cancelled') then
      raise exception 'quote is no longer open';
    end if;
  end if;
  -- The license that covers the job: a booked job's (job_licensed, 0076), else the pro's (the new job becomes their
  -- company's job when NovaFides checked the company).
  lic := case when b.id is not null then public.job_licensed(q.pro_id, b) else public.pro_works_licensed(q.pro_id) end;
  if not lic
     and (q.total >= 1000 or coalesce(q.permit, false)
          or coalesce((select s.needs_permit from public.services s where s.id = q.service_id), false)
          or (b.id is not null and public.booking_permit_job(b))) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  -- The client saw the license the quote names. When another one covers the job now (the pro moved to another
  -- company before the client accepted, or the company's license lapsed and the pro's own covers the job), the pro
  -- sends a new quote first.
  if q.pro_license is not null and lic
     and q.pro_license is distinct from (case when b.id is not null then public.job_license_no(q.pro_id, b)
                                              else public.new_job_license_no(q.pro_id) end) then
    raise exception 'license lapsed: the CSLB license this quote was sent under does not cover this job now';
  end if;
  if q.pro_license is not null and not lic
     and q.service_id is null and q.permit is distinct from false then
    raise exception 'license lapsed: this quote was sent under a CSLB license that is not valid now';
  end if;
  if q.booking_id is null then
    -- The booking takes the quote's total as its price (booking_before_insert trusts a quote only from here).
    perform set_config('nf.accepting_quote', q.id::text, true);
    insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, quote_id)
      values (q.client_id, q.pro_id, q.service_id, 'needs_time', 'client', q.total, q.id) returning id into b_id;
    perform set_config('nf.accepting_quote', '', true);
  else
    b_id := q.booking_id;
    update public.quotes set status = 'replaced', decided_at = now() where booking_id = b_id and status = 'accepted';
    update public.bookings set price_estimate = q.total, quote_id = q.id where id = b_id;
    -- The visit takes as long as the quote says (0104). A visit that stands in the way stays: the pro hears it below.
    if q.hours is not null and q.hours is distinct from b.hours then nxt := public.visit_takes(b_id, q.hours); end if;
  end if;
  update public.quotes set status = 'accepted', decided_at = now(), booking_id = b_id where id = q_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'quote_accepted', jsonb_build_object('quote', q_id, 'total', q.total, 'version', q.version));
  perform public.notify(q.pro_id, format('%s accepted your quote ($%s).', public.public_name(auth.uid()), to_char(q.total, 'FM999G999G990D00')), '/orders/' || b_id);
  -- the office of a company's job hears the price its technician agreed on
  perform public.notify(m.profile_id, format('%s accepted the quote of %s ($%s).', public.public_name(auth.uid()), public.public_name(q.pro_id), to_char(q.total, 'FM999G999G990D00')), '/orders/' || b_id)
    from public.bookings x join public.company_members m on m.company_id = x.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from q.pro_id
   where x.id = b_id;
  if nxt is not null then
    perform public.notify(q.pro_id, format('The job with %s takes %s by your quote, but your next visit starts at %s. Move one of the two visits.',
        public.public_name(auth.uid()), public.visit_hours_words(q.hours), public.pacific_stamp(nxt)), '/orders/' || b_id);
    perform public.notify(m.profile_id, format('The job with %s takes %s by the quote of %s, but their next visit starts at %s. Move one of the two visits.',
        public.public_name(auth.uid()), public.visit_hours_words(q.hours), public.public_name(q.pro_id), public.pacific_stamp(nxt)), '/orders/' || b_id)
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from q.pro_id;
  end if;
  return b_id;
end;
$function$;

-- A quote says how long the job takes, in a number the calendar understands (the words stay for everything else).
drop function if exists public.send_quote(uuid, text, jsonb, text, text, date, text, uuid, text, uuid, boolean, boolean, uuid);
create or replace function public.send_quote(conv uuid, title text, lines jsonb, includes text default null, notes text default null,
  valid_until date default null, service text default null, booking uuid default null,
  dur text default null, replace_id uuid default null, separate boolean default false, permit boolean default null,
  submit_key uuid default null, hrs int default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.conversations; b public.bookings; prev public.quotes; q_id uuid; tot numeric := 0; l jsonb; v int := 1;
  amt numeric; clean jsonb := '[]'::jsonb; d text := nullif(btrim(left(coalesce(dur, ''), 60)), '');
  t text := btrim(coalesce(send_quote.title, '')); asked boolean;
begin
  -- one quote at a time in a chat: the second of two quick sends waits here and then sees the first one
  select * into c from public.conversations where id = conv for update;
  if c.id is null or auth.uid() is null or c.pro_id is distinct from auth.uid() or c.peer_id is not null then raise exception 'not your chat'; end if;
  -- the same send again (its key): the quote it made, whatever happened in the chat since (Codex Part 6 review 31)
  if submit_key is not null then
    select q.id into q_id from public.quotes q where q.pro_id = auth.uid() and q.conversation_id = conv and q.submit_key = send_quote.submit_key;
    if q_id is not null then return q_id; end if;
  end if;
  if public.account_closed(c.client_id) then raise exception 'account closed: this client closed the account'; end if;
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) not between 1 and 20 then raise exception 'quote needs 1 to 20 lines'; end if;
  for l in select * from jsonb_array_elements(lines) loop
    if jsonb_typeof(l) <> 'object' or coalesce(l->>'kind', '') not in ('labor', 'material', 'trip', 'urgent', 'discount', 'other')
       or char_length(btrim(coalesce(l->>'label', ''))) not between 1 and 80
       or coalesce(l->>'amount', '') !~ '^\d{1,6}(\.\d{1,2})?$' then raise exception 'bad quote line'; end if;
    amt := (l->>'amount')::numeric;
    if amt > 500000 then raise exception 'bad quote line'; end if;
    clean := clean || jsonb_build_array(jsonb_build_object('kind', l->>'kind', 'label', btrim(l->>'label'), 'amount', amt));
    tot := tot + case when l->>'kind' = 'discount' then -1 else 1 end * amt;
  end loop;
  if tot < 0 then raise exception 'quote total below zero'; end if;
  if tot = 0 then raise exception 'quote total is zero: write at least one price'; end if; -- a forgotten amount, not a free job (0103)
  if send_quote.valid_until is not null and send_quote.valid_until < (now() at time zone 'America/Los_Angeles')::date then
    raise exception 'valid until is in the past';
  end if;
  if d is not null and (public.non_latin(d) or public.bad_text(d)) then raise exception 'english only: duration'; end if;
  if hrs is not null and not public.visit_hours_ok(hrs) then raise exception 'visit hours: pick how long the visit takes'; end if;
  if service is not null and not exists (select 1 from public.services where id = service) then service := null; end if;
  -- The site asks "does this job need a city building permit?" for a new job without a service from a pro whose license
  -- does not cover it (web/app/orders/actions.ts): there "Not sure" (null) is an answer, not a missing one.
  asked := booking is null and service is null and not public.pro_works_licensed(auth.uid());
  if booking is not null then
    -- The job's row before its quotes, the order every other step takes (marking a job done locks the job and then
    -- closes its open quotes, 0075; accept_quote locks the job and then the quote): never two steps waiting on each other.
    select * into b from public.bookings where id = booking for update;
    if b.id is null or b.pro_id is distinct from auth.uid() or b.client_id <> c.client_id or b.status in ('done', 'cancelled') then raise exception 'not your job'; end if;
  end if;
  if booking is null and replace_id is not null then
    -- "New version of": only the quote the pro picked, if it is still open
    select * into prev from public.quotes q
     where q.id = replace_id and q.conversation_id = conv and q.booking_id is null and q.status = 'sent' for update;
    if prev.id is null then raise exception 'quote to replace is no longer open'; end if;
    v := prev.version + 1;
    update public.quotes set status = 'replaced', decided_at = now() where id = prev.id;
  elsif booking is null and coalesce(separate, false) then
    null; -- another job: the open quotes for other jobs stay open
  else
    -- a change for a job (or an older caller): the newest earlier quote for the same job is the previous version
    select * into prev from public.quotes q where q.conversation_id = conv and q.booking_id is not distinct from booking
      and q.status in ('sent', 'accepted') order by q.created_at desc limit 1;
    if prev.id is not null then v := prev.version + 1; end if;
    update public.quotes set status = 'replaced', decided_at = now()
     where conversation_id = conv and booking_id is not distinct from booking and status = 'sent';
  end if;
  -- A hundred versions at most: the rules that look back over the versions (quote_chain_permit) and forward over them
  -- (quote_of_my_job, 0075) then always see all of them.
  if v > 100 then raise exception 'too many versions: a quote has 100 versions at most'; end if;
  -- A new version is the same job: it keeps the service of the version it replaces when none is chosen, and a job that
  -- was said to need a permit still needs one (the quote's license check and accept_quote read both). Otherwise the
  -- pro's answer stands as given when they were asked: "Not sure" after an earlier "No" is "Not sure", the card does
  -- not keep saying "No building permit needed, says the pro" (Codex Part 6 review 28); not asked, the answer before.
  insert into public.quotes (conversation_id, booking_id, pro_id, client_id, service_id, title, lines, total, includes, notes, valid_until, version, replaces, duration, permit, submit_key, hours)
    values (conv, booking, auth.uid(), c.client_id, coalesce(service, b.service_id, prev.service_id), t, clean, tot,
            nullif(btrim(send_quote.includes), ''), nullif(btrim(send_quote.notes), ''), send_quote.valid_until, v, prev.id, d,
            case when send_quote.permit or prev.permit then true when asked then send_quote.permit else coalesce(send_quote.permit, prev.permit) end,
            send_quote.submit_key, hrs)
    returning id into q_id;
  -- A quote is the pro's answer: a quiet chat (a new client while the pro takes no new jobs, 0035) is a normal chat
  -- from now on, so the client's next message reaches the pro, as after a message of the pro's (Codex Part 6 review 24).
  update public.conversations set last_message_at = now(), quiet = false where id = conv;
  perform public.notify(c.client_id,
    case when prev.id is not null
      then format('Updated quote from %s: $%s (was $%s) — %s.', public.public_name(auth.uid()), to_char(tot, 'FM999G999G990D00'), to_char(prev.total, 'FM999G999G990D00'), t)
      else format('New quote from %s: $%s — %s.', public.public_name(auth.uid()), to_char(tot, 'FM999G999G990D00'), t) end,
    '/messages/' || conv);
  return q_id;
end;
$$;
revoke all on function public.send_quote(uuid, text, jsonb, text, text, date, text, uuid, text, uuid, boolean, boolean, uuid, int) from public, anon;
grant execute on function public.send_quote(uuid, text, jsonb, text, text, date, text, uuid, text, uuid, boolean, boolean, uuid, int) to authenticated, service_role;

-- The two-hour version is not used any more.
drop function if exists public.visit_range(timestamptz);
