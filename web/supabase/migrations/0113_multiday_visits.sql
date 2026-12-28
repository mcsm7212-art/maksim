-- 0113: apply the visit changes after the original 0109 and 0112, without replaying either migration.
-- The calendar holds a reserved slot. The client and reminders use the last agreed Pacific day.
-- The update changes functions only. Existing bookings, events and quotes are left in place.
begin;

-- A release may have landed independently. Check the old and new function bodies before replacing anything.
-- Checksums are of pg_proc.prosrc with LF line endings. Unrecognised edits need a manual comparison.
do $verify$
declare
  fn record;
  current_body text;
begin
  for fn in select * from (values
    ('public.job_hours(public.bookings)', null, '47c46f9e7ac161934969204aa83cec0a'),
    ('public.agreed_hours(public.bookings)', '47c46f9e7ac161934969204aa83cec0a', '11b45eed8d631f49138f7740bcca7783'),
    ('public.last_day(public.bookings)', 'aca05471e0a110cf63d5c59349482d26', 'a7717d549ad5c760a48280eba3d7181c'),
    ('public.set_visit_hours(uuid,integer)', 'eee30b94cf8a34c2c60cbc534d8f0b0f', '31769eaa95c7bdccb31bc6fd1e51a4c4'),
    ('public.set_booking_status(uuid,text,timestamptz,integer,uuid,text)', '1f28c499c2bd15bba554e3bc7583d0c6', '5642b1280142cf16a6d1b6964168b4b5'),
    ('public.confirm_done(uuid)', '92885af3e687dd5e4228d706cdcb0c8b', 'dd558d30dca4d93285adf5271028c634'),
    ('public.cant_make_it(uuid,text,timestamptz,text)', '86fd19b86df8a97179ce2e7058828a19', '23cc9439e7d25724a5b1deb78c067d74'),
    ('public.close_office_request(uuid)', '0053e9e41d15856f8edad89a14d4d213', 'e3d816040436f6226a180cfc630bc506'),
    ('public.booking_upkeep()', '200464a531b812918b531083cb57d2cc', 'c3d5d112c240da82792c3f25ea0a7d8a'),
    ('public.stop_visits(uuid,uuid)', 'f6e31fe2960801c34e132f8e5ad61f6d', 'bf052cae33abb39bf9e2d9944482a564'),
    ('public.own_license_visits(uuid)', '3361752c0d9845027185139891326a64', '86159d50648c86790be8b5710b59015b')
  ) as v(signature, original_body, updated_body) loop
    select md5(replace(p.prosrc, E'\r\n', E'\n')) into current_body
      from pg_catalog.pg_proc p where p.oid = to_regprocedure(fn.signature);
    if current_body is distinct from fn.original_body and current_body is distinct from fn.updated_body then
      raise exception '0113: unexpected definition of %. Review changes before applying this release.', fn.signature;
    end if;
  end loop;
end;
$verify$;

-- Invoker rights: read only the quotes and events the booking participant can already see.
create or replace function public.job_hours(b public.bookings) returns int
language sql stable security invoker set search_path = public as $$
  select coalesce((select q.hours from public.quotes q where q.booking_id = b.id and q.status = 'accepted' and q.hours > coalesce(b.hours, 2)
     and coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = b.id and e.type = 'visit_hours'), '-infinity')
      <= coalesce((select max(e.created_at) from public.booking_events e where e.booking_id = b.id and e.type = 'quote_accepted'), '-infinity')
   order by q.decided_at desc nulls last limit 1), b.hours);
$$;
revoke all on function public.job_hours(public.bookings) from public, anon;
grant execute on function public.job_hours(public.bookings) to authenticated, service_role;

-- Internal use only, for example when moving a job to another date or another pro.
create or replace function public.agreed_hours(b public.bookings) returns int
language sql stable security definer set search_path = public as $$ select public.job_hours(b) $$;
revoke all on function public.agreed_hours(public.bookings) from public, anon, authenticated;

-- PostgREST computed field for lists and badges. Preserve slot-based overlap checks.
create or replace function public.last_day(b public.bookings) returns timestamptz
language sql stable security invoker set search_path = public as $$
  select case when b.starts_at is not null then public.visit_last_day(b.starts_at, public.job_hours(b)) end;
$$;
revoke all on function public.last_day(public.bookings) from public, anon;
grant execute on function public.last_day(public.bookings) to authenticated, service_role;

-- Changing the agreement alone is a decision too. Do not notify the client just for extending the slot.
create or replace function public.set_visit_hours(b_id uuid, hrs int) returns text
language plpgsql security definer set search_path = public as $$
declare b public.bookings; nxt timestamptz; who text; staff boolean; meets record; was int;
begin
  select * into b from public.bookings where id = b_id for update;
  staff := b.company_id is not null and coalesce(public.is_company_staff(b.company_id), false);
  if b.id is null or auth.uid() is null or not ((b.pro_id is not distinct from auth.uid() and public.open_to_tech(b.company_id, b.status)) or staff) then raise exception 'not allowed'; end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if not public.visit_hours_ok(hrs) then raise exception 'visit hours: pick how long the visit takes'; end if;
  -- A short slot can still carry a longer agreement. Explicitly choosing that slot's length changes what the client sees.
  was := public.agreed_hours(b);
  if b.hours is not distinct from hrs and was is not distinct from hrs then return 'same'; end if;
  -- A promise to a colleague is a job too: a longer visit does not run into it. A time taken in the pro's own calendar may be
  -- this very visit, written there by hand, so it is only said.
  select * into meets from public.visit_meets_busy(b_id, hrs);
  if meets.promised then raise exception 'visit hours: other work starts at %', public.pacific_stamp(meets.at); end if;
  begin
    update public.bookings set hours = hrs where id = b_id and hours is distinct from hrs;
  exception when exclusion_violation then
    select min(o.starts_at) into nxt from public.bookings o
     where o.pro_id = b.pro_id and o.id <> b_id and o.status not in ('cancelled', 'done') and o.starts_at > b.starts_at;
    raise exception 'visit hours: the next visit starts at %', public.pacific_stamp(nxt);
  end;
  -- As in office_assign, "from" records the calendar. The event also supersedes the quote when the slot stays as it was.
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'visit_hours', jsonb_build_object('from', b.hours, 'to', hrs));
  if b.starts_at is not null and b.status in ('confirmed', 'on_the_way', 'in_progress') and (coalesce(was, 2) <> hrs or coalesce(b.hours, 2) <> hrs) then
    who := case when b.pro_id is not distinct from auth.uid() then public.public_name(b.pro_id)
                else coalesce((select c.name from public.companies c where c.id = b.company_id), 'The office') end;
    -- Extending the slot to the agreed length is news only for the team.
    if coalesce(was, 2) <> hrs then
      perform public.notify(b.client_id, format('%s: your visit on %s will take about %s.', who, public.pacific_stamp(b.starts_at), public.visit_hours_words(hrs)), '/orders/' || b_id);
    end if;
    if b.company_id is not null then
      perform public.notify(m.profile_id, format('%s: the visit with %s on %s will take about %s.', who, public.public_name(b.client_id), public.pacific_stamp(b.starts_at),
          public.visit_hours_words(hrs)), '/orders/' || b_id)
        from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid() and m.profile_id is distinct from b.pro_id;
    end if;
    if b.pro_id is distinct from auth.uid() then
      perform public.notify(b.pro_id, case when meets.at is null then format('%s: the visit with %s on %s will take about %s.', who, public.public_name(b.client_id), public.pacific_stamp(b.starts_at),
          public.visit_hours_words(hrs))
        else format('%s: the visit with %s on %s will take about %s. Your own calendar is taken from %s.', who, public.public_name(b.client_id), public.pacific_stamp(b.starts_at),
          public.visit_hours_words(hrs), public.pacific_stamp(meets.at)) end, '/orders/' || b_id);
    end if;
  end if;
  return case when meets.at is null then 'set' else 'busy ' || public.pacific_stamp(meets.at) end;
end;
$$;

-- Make status, office, reminder and license decisions on the same last day as the client.
create or replace function public.set_booking_status(b_id uuid, new_status text, seen_start timestamptz default null, eta_min int default null,
  seen_pro uuid default null, seen_status text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; who text; txt text; client_acts boolean; missed boolean; no_deal boolean; undone boolean; anyway boolean;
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
  -- (Not for a page that shows another time or another technician: "on my way" is said about that visit, and somebody else is on the way
  -- to this one.)
  if new_status = b.status then
    if new_status not in ('done', 'cancelled') and seen_start is not null and b.starts_at is distinct from seen_start then raise exception 'time changed: another time stands there now'; end if;
    if new_status not in ('done', 'cancelled') and seen_pro is not null and b.pro_id is distinct from seen_pro then raise exception 'technician changed: another technician is on this visit now'; end if;
    return;
  end if;
  -- Who has left the team keeps only the visit they are on the way to or at work on (open_to_tech). One of a past day that still bears their name
  -- waits for the office: they could set off to it again, and have the client's street and phone once more.
  if b.pro_id = auth.uid() and not public.open_to_tech(b.company_id, b.status) then raise exception 'not allowed'; end if;
  -- A finished or cancelled job stays closed: it cannot be opened again, and "done" counts once in the pro's
  -- job count (marking it done again added another job every time).
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if seen_status is not null and seen_status <> b.status then raise exception 'step changed: the job is now %', b.status; end if;
  -- a step answers the visit the page showed: the time set meanwhile may suit the pro who refused, and is not the one that was started or
  -- finished from an old page (a yes asks for the time below, in words of its own)
  if new_status <> 'confirmed' and seen_start is not null and b.starts_at is distinct from seen_start then raise exception 'time changed: another time stands there now'; end if;
  if b.status = 'needs_time' and new_status <> 'cancelled' then raise exception 'the client has not picked a time yet'; end if;
  client_acts := b.client_id = auth.uid() and not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id)), false);
  -- A visit whose day has passed and that nobody closed (0102): the pro or the office marks it done without pressing "On my
  -- way" first, and any side may say that it did not take place.
  missed := b.status in ('confirmed', 'on_the_way') and public.visit_day_passed(public.last_day(b));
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
  -- A job that was started and not done: the client said no to the price, a part is missing, "Start work" was a mistake. Who did it, or the
  -- office of a company's visit, closes it as not done; "Job done" was the only way out before, and it was not true. While a bill stands the
  -- job stays open: the client would owe money for work that was not done.
  undone := new_status = 'cancelled' and b.status = 'in_progress' and not client_acts;
  if undone and exists (select 1 from public.invoices i where i.booking_id = b_id and i.status = 'paid' and i.total > 0) then raise exception 'job paid: the client has paid a bill of this job'; end if;
  if undone and exists (select 1 from public.invoices i where i.booking_id = b_id and i.status = 'sent' and i.total > 0) then raise exception 'job billed: a bill of this job is open'; end if;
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
  -- "I can't make it" stood with the office, and the technician goes after all: the ask closes with this step (office_requests_settle), and the office
  -- was not told, while it was looking for somebody else.
  anyway := new_status in ('on_the_way', 'in_progress') and b.company_id is not null and b.pro_id = auth.uid()
    and exists (select 1 from public.office_requests r where r.booking_id = b_id and r.kind = 'cant_make' and r.author_id = auth.uid() and r.closed_at is null);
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
  if anyway then
    insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'tech_coming', jsonb_build_object('to', b.pro_id));
    perform public.notify(m.profile_id, case when b.starts_at is null then format('%s is doing the job after all.', public.public_name(b.pro_id))
        else format('%s is going to the visit for %s after all.', public.public_name(b.pro_id), public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id)
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid();
  end if;
  -- No visit was agreed yet: a "no" to the request, not a cancelled visit.
  no_deal := new_status = 'cancelled' and not client_acts and b.status in ('requested', 'assigning');
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status',
    jsonb_build_object('status', new_status) || case when eta_min is not null then jsonb_build_object('eta_min', eta_min) else '{}'::jsonb end
    || case when new_status = 'cancelled' and missed then '{"missed": true}'::jsonb when no_deal then '{"declined": true}'::jsonb when undone then '{"undone": true}'::jsonb else '{}'::jsonb end);
  -- this call moved the job (for the rest of this transaction only): decline_with_note sends its words only with a
  -- cancel it made itself (Codex Part 7 review 4)
  perform set_config('nf.status_set', b_id::text || ':' || new_status, true);
  if new_status = 'done' and b.service_id is not null and b.pro_id is not null then
    perform set_config('nf.trusted', '1', true);
    -- (0109: a job that is not on the pro's own list is not put there: part 11)
    perform pg_advisory_xact_lock(hashtextextended('nf_jobs:' || b.pro_id, 0)); -- (protect_jobs_count)
    update public.pro_services set jobs_count = jobs_count + 1 where pro_id = b.pro_id and service_id = b.service_id;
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
        perform public.notify(m.profile_id, txt, '/orders/' || b_id) from public.company_members m
          where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from b.pro_id;
      end if;
    elsif b.company_id is not null then
      -- The office cancelled a company visit: the client can ask the office for another time or technician (or book
      -- someone else), and the technician on it hears it too.
      perform public.notify(b.client_id, case
        when undone then format('%s closed your job for %s: the work was not done. If that is not so, say it on the order. You can also write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at))
        when missed then format('%s closed your visit for %s: it did not take place. If that is not so, say it on the order. You can also write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at))
        when no_deal and b.starts_at is null then format('%s declined your request. You can write to the office for another time or technician.', who)
        when no_deal then format('%s declined your request for %s. You can write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at))
        when b.starts_at is null then format('%s cancelled your request. You can write to the office for another time or technician.', who)
        else format('%s cancelled your visit for %s. You can write to the office for another time or technician.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
      if b.pro_id is not null and b.pro_id is distinct from auth.uid() then
        perform public.notify(b.pro_id, case when undone then format('%s closed your job for %s: the work was not done.', who, public.pacific_stamp(b.starts_at))
          when missed then format('%s closed your visit for %s: it did not take place.', who, public.pacific_stamp(b.starts_at))
          when b.starts_at is null then format('%s cancelled one of your jobs.', who)
          else format('%s cancelled your visit for %s.', who, public.pacific_stamp(b.starts_at)) end, '/orders/' || b_id);
      end if;
    else
      perform public.notify(b.client_id, case
        when undone then format('%s closed your job for %s: the work was not done. If that is not so, say it on the order. You can also pick another time or another pro.', who, public.pacific_stamp(b.starts_at))
        when missed then format('%s closed your visit for %s: it did not take place. If that is not so, say it on the order. You can also pick another time or another pro.', who, public.pacific_stamp(b.starts_at))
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

create or replace function public.confirm_done(b_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; closes boolean;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  closes := b.status in ('confirmed', 'on_the_way', 'in_progress') and b.pro_id is not null and public.visit_day_passed(public.last_day(b), 1);
  -- A job that its pro or office closed as not done, or as a visit that did not take place, or cancelled after the hour it was to begin, in the
  -- last 30 days: the client who says that it was done has the last word, and can review it. (With only the first of the three, work that was
  -- done could be closed the next morning as a visit that never was, and nobody could say anything about it.)
  if b.status = 'cancelled' and b.pro_id is not null and exists (select 1 from public.booking_events e where e.booking_id = b_id and e.type = 'status'
       and e.payload ->> 'status' = 'cancelled' and e.actor_id <> b.client_id and e.created_at > now() - interval '30 days'
       and (e.payload ? 'undone' or e.payload ? 'missed' or e.created_at >= b.starts_at and not e.payload ? 'declined' and not e.payload ? 'stopped')) then closes := true; end if;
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
      perform pg_advisory_xact_lock(hashtextextended('nf_jobs:' || b.pro_id, 0));
      update public.pro_services set jobs_count = jobs_count + 1 where pro_id = b.pro_id and service_id = b.service_id; -- (as there, 0109)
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

create or replace function public.cant_make_it(b_id uuid, note text, seen_start timestamptz default null, seen_status text default null) returns void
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
  -- (a page that showed no time yet says so with its status)
  if (seen_start is not null or seen_status = 'needs_time') and b.starts_at is distinct from seen_start then raise exception 'time changed: another time stands there now'; end if;
  if exists (select 1 from public.office_requests r where r.booking_id = b_id and r.kind = 'cant_make' and r.closed_at is null) then
    perform public.office_words(b_id, 'cant_make', words); return;
  end if;
  -- (who has left the team says it only of the visit they are on the way to; the words sent already may still be put right, above)
  if not public.open_to_tech(b.company_id, b.status) then raise exception 'not allowed'; end if;
  who := coalesce(public.public_name(auth.uid()), 'The technician');
  -- the day of the visit has passed: the technician says that it did not take place (0102)
  missed := b.status in ('confirmed', 'on_the_way') and public.visit_day_passed(public.last_day(b));
  perform public.notify(m.profile_id, case
      when missed then format('%s says the visit for %s did not take place. Set a new time or close it.', who, public.pacific_stamp(b.starts_at))
      when b.starts_at is null
      then format('%s can''t make it to one of their jobs. Give it to another technician or cancel it.', who)
      else format('%s can''t make it to the visit for %s. Give it to another technician or cancel it.', who, public.pacific_stamp(b.starts_at)) end, '/business#jobs')
    from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager') and m.profile_id is distinct from auth.uid();
  if b.status = 'on_the_way' then
    insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'turned_back', jsonb_build_object('from', b.pro_id, 'told', not missed));
    if missed or public.open_to_tech(b.company_id, 'confirmed') then
      update public.bookings set status = 'confirmed', eta_at = null, on_way_at = null where id = b_id;
    else
      update public.bookings set pro_id = null, status = 'assigning', chosen_by = 'office', swap_proposed_pro = null, eta_at = null, on_way_at = null where id = b_id;
      insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'tech_left', jsonb_build_object('from', b.pro_id));
    end if;
    if not missed then
      perform public.notify(b.client_id, format('%s is not on the way to you any more. The office of %s will write to you about the visit.', who,
        (select c.name from public.companies c where c.id = b.company_id)), '/orders/' || b_id);
    end if;
  end if;
  insert into public.office_requests (booking_id, company_id, kind, author_id, note) values (b_id, b.company_id, 'cant_make', auth.uid(), words);
end;
$$;

create or replace function public.close_office_request(req uuid) returns boolean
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
  if r.closed_at is not null then return false; end if;
  update public.office_requests set closed_at = now(), closed_by = auth.uid() where id = req;
  select coalesce(name, 'The office') into co from public.companies where id = r.company_id;
  if r.kind = 'cant_make' and b.pro_id = r.author_id and b.status not in ('done', 'cancelled') then
    perform public.notify(r.author_id, case when b.starts_at is null then format('%s keeps you on the job.', co)
      else format('%s keeps you on the visit for %s.', co, public.pacific_stamp(b.starts_at)) end, '/orders/' || b.id);
    if b.status = 'confirmed' and (select e.type from public.booking_events e where e.booking_id = b.id
        and e.type in ('turned_back', 'tech_kept', 'assigned', 'reassigned', 'swap_accepted', 'office_time', 'rescheduled', 'late', 'status') order by e.id desc limit 1) = 'turned_back' then
      insert into public.booking_events (booking_id, actor_id, type, payload) values (b.id, auth.uid(), 'tech_kept', jsonb_build_object('to', b.pro_id));
      if not public.visit_day_passed(public.last_day(b)) then
        perform public.notify(b.client_id, format('%s will come after all: the office of %s kept them on your visit.', coalesce(public.public_name(b.pro_id), 'The technician'), co), '/orders/' || b.id);
      end if;
    end if;
  elsif r.kind = 'other_tech' and b.client_id = r.author_id and b.status not in ('done', 'cancelled') then
    perform public.notify(r.author_id, format('%s kept your technician. You can write to the office about it.', co), '/orders/' || b.id);
  end if;
  return true;
end;
$$;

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
    for r in select b.id, b.client_id, b.pro_id, b.company_id, b.starts_at, b.status, public.visit_day_passed(public.last_day(b), 1) as day_later from public.bookings b
              where b.status in ('confirmed', 'on_the_way', 'in_progress') and b.pro_id is not null
                and public.last_day(b) > now() - interval '7 days' and public.visit_day_passed(public.last_day(b))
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
          coalesce(public.public_name(r.pro_id), 'your pro'), public.pacific_stamp(r.starts_at)), '/orders/' || r.id || '#how');
      end if;
    end loop;
  end if;
  -- A company visit whose time passed 10 minutes ago with nobody on the way: the office hears it once per visit time
  -- (its day board marks the visit late too).
  for r in select b.id, b.company_id, b.pro_id, b.starts_at from public.bookings b
            where b.status = 'confirmed' and b.company_id is not null and b.pro_id is not null
              and b.starts_at <= now() - interval '10 minutes' and b.starts_at > now() - interval '3 hours'
              and not exists (select 1 from public.office_requests q where q.booking_id = b.id and q.kind = 'cant_make' and q.closed_at is null)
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

create or replace function public.stop_visits(p uuid, c uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bookings; nm text; co text; n int := 0; under int := 0; back int := 0; quotes_n int; url text; q record; techs uuid[] := '{}';
begin
  nm := case when p is not null then (select display_name from public.pros where id = p) else (select name from public.companies where id = c) end;
  perform 1 from public.bookings x where (x.pro_id = p or x.company_id = c or x.swap_proposed_pro = p) and x.status not in ('done', 'cancelled') order by x.id for update;
  perform public.swap_over(p); -- (0109, part 11)
  select count(*)::int into quotes_n from public.open_quotes(p, c) x where x.valid_until is null or x.valid_until >= (now() at time zone 'America/Los_Angeles')::date;
  for b in select * from public.bookings x where (x.pro_id = p or x.company_id = c) and x.status not in ('done', 'cancelled') order by x.id loop
    if b.status = 'in_progress' then under := under + 1; continue; end if;
    if public.visit_day_passed(public.last_day(b)) then continue; end if;
    url := '/orders/' || b.id;
    co := case when p is not null then (select k.name from public.companies k where k.id = b.company_id and k.status = 'verified') end;
    if co is not null then
      update public.bookings set pro_id = null, status = 'assigning', chosen_by = 'office', eta_at = null, swap_proposed_pro = null where id = b.id;
      insert into public.booking_events (booking_id, actor_id, type, payload) values (b.id, null, 'tech_left', jsonb_build_object('from', p));
      perform public.notify(b.client_id, format('Your technician cannot come. %s will choose another one and confirm the time with you. You can also cancel the visit.', co), url);
      perform public.notify(m.profile_id, format('%s cannot take visits now: NovaFides stopped their page. Choose another technician for %s.', nm, public.public_name(b.client_id)), url)
        from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager');
    else
      update public.bookings set status = 'cancelled', eta_at = null, swap_proposed_pro = null where id = b.id;
      insert into public.booking_events (booking_id, actor_id, type, payload) values (b.id, null, 'status', '{"status": "cancelled", "stopped": true}');
      perform public.notify(b.client_id, case when b.starts_at is null then format('%s cannot take your job: NovaFides stopped their page. The request is closed. You can pick another pro.', nm)
        else format('%s cannot come on %s: NovaFides stopped their page. The visit is closed. You can pick another pro.', nm, public.pacific_stamp(b.starts_at)) end, url);
      if c is not null and b.pro_id is not null then
        perform public.notify(b.pro_id, case when b.starts_at is null then format('One of your jobs is closed: NovaFides stopped the page of %s.', nm)
          else format('The visit for %s is closed: NovaFides stopped the page of %s.', public.pacific_stamp(b.starts_at), nm) end, url);
      end if;
    end if;
    if co is not null then back := back + 1; else n := n + 1; end if;
  end loop;
  -- A quote nobody has answered yet cannot become a visit any more, and its client is told: once for a chat, and not beside the note about a visit
  -- closed above. The one for work under way stays open: that work is brought to its end, with its price (send_quote, accept_quote). One whose last
  -- day has passed is no news for anybody, and is not counted. A company offers through its technicians: what one of them has offered in its name closes with its
  -- page (a yes made a private job of the technician, under the license the company had).
  perform 1 from public.quotes x where x.status = 'sent' and x.id in (select o.id from public.open_quotes(p, c) o) order by x.id for update; -- (several are always held in this order)
  for q in with shut as (update public.quotes x set status = 'closed', decided_at = now(), closed_why = case when p is not null then 'stopped' else 'company' end
      where x.status = 'sent' and x.id in (select o.id from public.open_quotes(p, c) o) returning x.conversation_id, x.client_id, x.pro_id, x.booking_id, x.valid_until)
    select s.conversation_id, s.client_id, s.pro_id, bool_or(s.booking_id is null or exists (select 1 from public.bookings k where k.id = s.booking_id and k.pro_id = s.pro_id and k.status <> 'cancelled')) as say
      from shut s where s.valid_until is null or s.valid_until >= (now() at time zone 'America/Los_Angeles')::date group by 1, 2, 3 loop
    if c is not null and q.pro_id <> all (techs) then
      techs := techs || q.pro_id;
      perform public.notify(q.pro_id, format('Your open quotes are closed: NovaFides stopped the page of %s.', nm), '/messages');
    end if;
    if q.say then perform public.notify(q.client_id, format('%s cannot take your job: NovaFides stopped their page. Their quote is closed. You can pick another pro.', nm), '/messages/' || q.conversation_id); end if;
  end loop;
  return jsonb_build_object('closed', n, 'back', back, 'quotes', quotes_n, 'under_way', under);
end;
$$;

create or replace function public.own_license_visits(who uuid) returns setof public.bookings
language sql stable security definer set search_path = public as $$
  select b.* from public.bookings b
   where b.pro_id = who and b.status in ('needs_time', 'requested', 'confirmed', 'on_the_way') and not public.visit_day_passed(public.last_day(b))
     and (b.company_id is null or public.company_license_no(b.company_id) is null) and public.booking_job_needs_license(who, b);
$$;

notify pgrst, 'reload schema';
commit;
