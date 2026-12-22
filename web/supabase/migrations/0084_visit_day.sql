-- Part 7, package 3: the job on the day of the visit. "On my way" tells the client when the pro arrives (the pro picks
-- the minutes and sees the exact note first), "Running late" sends a new arrival time, and the client's page shows it.

-- When the pro said they arrive ("On my way" with minutes, "Running late"); cleared once the work starts.
alter table public.bookings add column if not exists eta_at timestamptz;

-- The steps of a job (0074), now with the arrival time of "On my way" (eta_min, 5 to 180 minutes): kept on the job and
-- written into the client's note. Everything else is as in 0074.
drop function if exists public.set_booking_status(uuid, text, timestamptz);
create or replace function public.set_booking_status(b_id uuid, new_status text, seen_start timestamptz default null, eta_min int default null) returns void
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
  update public.bookings set status = new_status, done_at = case when new_status = 'done' then now() else done_at end,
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
revoke execute on function public.set_booking_status(uuid, text, timestamptz, int) from public, anon;
grant execute on function public.set_booking_status(uuid, text, timestamptz, int) to authenticated, service_role;

-- "Running late": the pro (or the office of a company job) tells the client a new arrival time, a few minutes after
-- the time the client knows (the visit time, or the one given with "On my way"; from now when that has passed). Only
-- before the work starts, at most five times per visit and once in 10 minutes, so the client is not flooded.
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
  return eta;
end;
$$;
revoke execute on function public.job_running_late(uuid, int) from public, anon;
grant execute on function public.job_running_late(uuid, int) to authenticated;

-- A visit moved to another time forgets the arrival time given for the old one ("On my way" or "Running late"): the
-- page and the next late note go by the new visit time (Codex Part 7 review 1).
create or replace function public.bookings_eta_reset() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.starts_at is distinct from old.starts_at then new.eta_at := null; end if;
  return new;
end;
$$;
revoke execute on function public.bookings_eta_reset() from public, anon, authenticated;
drop trigger if exists bookings_eta_reset on public.bookings;
create trigger bookings_eta_reset before update of starts_at on public.bookings for each row execute function public.bookings_eta_reset();

-- A pro declines a request with a few words for the client, in one step (Codex Part 7 review 2): the words go into the
-- job's chat only when this decline closes the request; if they cannot be sent (the client takes no messages from the
-- pro now), nothing changes and the pro is told why. Two taps at the same moment go one after the other, so the words
-- are never sent twice; a client who cancels at that very moment (or the request closing by itself) closes it first,
-- and then the client gets no words as if the pro had declined (Codex Part 7 review 3). Who may cancel is checked by set_booking_status; the words are the job's own pro's (an office
-- declining a company job declines it without them, as before). Run with the caller's own rights. Returns the chat the
-- words went to, or null.
create or replace function public.decline_with_note(b_id uuid, seen timestamptz, note text) returns uuid
language plpgsql security invoker set search_path = public as $$
declare st text; cl uuid; pr uuid; c uuid; words text := left(btrim(coalesce(note, '')), 1000);
begin
  perform pg_advisory_xact_lock(hashtextextended('decline:' || b_id::text, 0));
  select b.status, b.client_id, b.pro_id into st, cl, pr from public.bookings b where b.id = b_id;
  if st = 'cancelled' then return null; end if;
  perform public.set_booking_status(b_id, 'cancelled', seen, null::int);
  if words = '' or pr is distinct from auth.uid() then return null; end if;
  -- the status read above may be old by now: set_booking_status may have waited for another step on the job (the
  -- client's cancel, or this pro's own plain decline in another tab) and found it closed, changing nothing; the words
  -- go only with the cancel this call made, which set_booking_status marks for this transaction (Codex Part 7 reviews
  -- 3 and 4)
  if coalesce(current_setting('nf.status_set', true), '') <> b_id::text || ':cancelled' then
    return null;
  end if;
  select id into c from public.conversations where client_id = cl and pro_id = pr and peer_id is null;
  if c is null then return null; end if;
  insert into public.messages (conversation_id, sender_id, body) values (c, auth.uid(), words);
  return c;
end;
$$;
revoke execute on function public.decline_with_note(uuid, timestamptz, text) from public, anon;
grant execute on function public.decline_with_note(uuid, timestamptz, text) to authenticated;

