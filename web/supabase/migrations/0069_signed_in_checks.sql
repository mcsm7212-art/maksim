-- Actions on a job, a quote or a project need a signed-in person (Codex review, 17 Dec 2026).
-- These functions compared the owner with auth.uid() using "<>". For a visitor who is not signed in,
-- auth.uid() is empty (NULL), the comparison gives NULL, the check did not stop the call, and anyone who
-- knew a job's number could confirm it as done, move it, set its address, decline a quote or answer a
-- technician swap. Now "is distinct from" is used, and visitors who are
-- not signed in cannot call these functions at all. The bodies are otherwise unchanged copies of the
-- versions that run on the live database (checked by fingerprint on 17 Dec 2026).
-- The third review found the same hole with "if not (... = auth.uid() ...)" in set_booking_status (a
-- visitor could cancel or finish anyone's job) and set_warranty. Those two are fixed below, and every other
-- function that changes data and only makes sense for a signed-in person is closed to visitors as well.
-- The fourth review: a technician who leaves a company also gives back jobs still waiting for a time; a closed
-- job cannot change hands; the photo search limit cannot be used to fill the database. (The license checks of
-- that review need the license rules of 0067, so they are in 0070.)
-- The fifth review: a finished or cancelled job cannot be opened again (marking a job done again also added a job
-- to the pro's count every time); a job from an accepted quote whose technician left before the client picked the
-- time waits for the client's time again after the office assigns another technician; only a technician of the
-- job's company can be accepted as a replacement, and a new request never carries a proposal.
-- The seventh review: a quote for a job is accepted only while the job is still open and still with the pro who
-- sent the quote (an office may have given the job to another technician since). The license check on accepting a
-- quote comes with 0070.
-- The eighth review: a request written directly cannot link itself to a quote (only accepting the quote does), so
-- no request carries a withdrawn or foreign quote's price into the time before 0067; a job given back to the client
-- to pick the time keeps no time picked by the office.
-- This file does not depend on 0065-0068.

CREATE OR REPLACE FUNCTION public.answer_swap(b_id uuid, accept boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.client_id is distinct from auth.uid() or b.swap_proposed_pro is null then raise exception 'not allowed'; end if;
  if accept and b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  -- Only a technician of the company that runs the job can be proposed (office_assign checks the same).
  if accept and (b.company_id is null or not exists (select 1 from public.pros p where p.id = b.swap_proposed_pro and p.company_id = b.company_id)) then
    raise exception 'not allowed';
  end if;
  if accept then
    update public.bookings set pro_id = b.swap_proposed_pro, swap_proposed_pro = null where id = b_id;
    perform public.notify(b.swap_proposed_pro, 'A client accepted you for a job.', '/pro');
  else
    update public.bookings set swap_proposed_pro = null where id = b_id;
  end if;
  insert into public.booking_events (booking_id, actor_id, type, payload)
    values (b_id, auth.uid(), case when accept then 'swap_accepted' else 'swap_declined' end, '{}');
  if b.company_id is not null then
    perform public.notify(m.profile_id, case when accept then 'Client accepted the technician change.' else 'Client kept their technician.' end, '/business')
      from public.company_members m where m.company_id = b.company_id and m.role in ('owner', 'manager');
  end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.confirm_done(b_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status <> 'done' then raise exception 'the pro has not marked it done yet'; end if;
  if b.client_confirmed_at is not null then return; end if;
  update public.bookings set client_confirmed_at = now() where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type) values (b_id, auth.uid(), 'client_confirmed');
  if b.pro_id is not null then perform public.notify(b.pro_id, 'The client confirmed the job is complete.', '/orders/' || b_id); end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.decide_project(pid uuid, ok boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.client_projects;
begin
  select * into r from public.client_projects where id = pid;
  if r.id is null or r.pro_id is distinct from auth.uid() then raise exception 'not your project'; end if;
  if r.status <> 'pending' then raise exception 'already decided'; end if;
  update public.client_projects set status = case when ok then 'confirmed' else 'declined' end, decided_at = now() where id = pid;
  perform public.notify(r.client_id, case when ok then format('%s confirmed your project. It is now public.', (select display_name from public.pros where id = r.pro_id))
    else format('%s did not confirm your project.', (select display_name from public.pros where id = r.pro_id)) end, '/client/' || r.client_id);
end;
$function$
;

-- The client accepts a quote. A quote for an existing job is accepted only while the job is open and still with the
-- pro who sent the quote. (0070 adds the license check; nf.accepting_quote is read by the booking rules of 0067.)
CREATE OR REPLACE FUNCTION public.accept_quote(q_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q public.quotes; b public.bookings; b_id uuid;
begin
  select * into q from public.quotes where id = q_id for update;
  if q.id is null or auth.uid() is null or q.client_id is distinct from auth.uid() then raise exception 'not your quote'; end if;
  if q.status <> 'sent' then raise exception 'quote is no longer open'; end if;
  if q.valid_until is not null and q.valid_until < (now() at time zone 'America/Los_Angeles')::date then raise exception 'quote expired'; end if;
  if q.booking_id is not null then
    select * into b from public.bookings where id = q.booking_id for update;
    if b.id is null or b.client_id is distinct from q.client_id or b.pro_id is distinct from q.pro_id
       or b.status in ('done', 'cancelled') then
      raise exception 'quote is no longer open';
    end if;
  end if;
  if q.booking_id is null then
    perform set_config('nf.accepting_quote', q.id::text, true);
    insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, quote_id)
      values (q.client_id, q.pro_id, q.service_id, 'needs_time', 'client', q.total, q.id) returning id into b_id;
    perform set_config('nf.accepting_quote', '', true);
  else
    b_id := q.booking_id;
    update public.quotes set status = 'replaced', decided_at = now() where booking_id = b_id and status = 'accepted';
    update public.bookings set price_estimate = q.total, quote_id = q.id where id = b_id;
  end if;
  update public.quotes set status = 'accepted', decided_at = now(), booking_id = b_id where id = q_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'quote_accepted', jsonb_build_object('quote', q_id, 'total', q.total, 'version', q.version));
  perform public.notify(q.pro_id, format('%s accepted your quote ($%s).', public.public_name(auth.uid()), to_char(q.total, 'FM999G999G990D00')), '/orders/' || b_id);
  return b_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.decline_quote(q_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q public.quotes;
begin
  select * into q from public.quotes where id = q_id for update;
  if q.id is null or q.client_id is distinct from auth.uid() then raise exception 'not your quote'; end if;
  if q.status <> 'sent' then raise exception 'quote is no longer open'; end if;
  update public.quotes set status = 'declined', decided_at = now() where id = q_id;
  perform public.notify(q.pro_id, format('%s declined your quote.', public.public_name(auth.uid())), '/messages/' || q.conversation_id);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.reschedule_booking(b_id uuid, starts timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status not in ('requested', 'confirmed') or b.pro_id is null then raise exception 'this visit cannot be moved now'; end if;
  if starts is null or starts < now() + interval '1 hour' then raise exception 'pick a time in the future'; end if;
  if starts = b.starts_at then return; end if;
  update public.bookings set starts_at = starts, status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'rescheduled', jsonb_build_object('from', b.starts_at, 'to', starts));
  perform public.notify(b.pro_id, 'The client moved the visit to another time. Please confirm the new time.', '/orders/' || b_id);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.set_booking_time(b_id uuid, starts timestamp with time zone, addr text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.client_id is distinct from auth.uid() then raise exception 'not your job'; end if;
  if b.status <> 'needs_time' then raise exception 'time already set'; end if;
  if starts is null or starts < now() then raise exception 'pick a time in the future'; end if;
  if char_length(coalesce(trim(addr), '')) < 5 then raise exception 'enter the job address'; end if;
  update public.bookings set starts_at = starts, address = trim(addr), status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'time_set', jsonb_build_object('starts_at', starts));
  perform public.notify(b.pro_id, 'The client picked a time. Please confirm the visit.', '/orders/' || b_id);
end;
$function$;

-- The pro (or the office) moves the job along; the client can only cancel. A visitor is never allowed.
CREATE OR REPLACE FUNCTION public.set_booking_status(b_id uuid, new_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null
     or not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id))
          or (b.client_id = auth.uid() and new_status = 'cancelled'), false) then
    raise exception 'not allowed';
  end if;
  if new_status not in ('confirmed', 'on_the_way', 'in_progress', 'done', 'cancelled') then raise exception 'bad status'; end if;
  -- A finished or cancelled job stays closed: it cannot be opened again, and "done" counts once in the pro's
  -- job count (marking it done again added another job every time).
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if b.status = 'needs_time' and new_status <> 'cancelled' then raise exception 'the client has not picked a time yet'; end if;
  update public.bookings set status = new_status, done_at = case when new_status = 'done' then now() else done_at end,
    swap_proposed_pro = case when new_status in ('done', 'cancelled') then null else swap_proposed_pro end where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'status', jsonb_build_object('status', new_status));
  if new_status = 'done' and b.service_id is not null and b.pro_id is not null then
    perform set_config('nf.trusted', '1', true);
    insert into public.pro_services (pro_id, service_id, jobs_count) values (b.pro_id, b.service_id, 1)
      on conflict (pro_id, service_id) do update set jobs_count = public.pro_services.jobs_count + 1;
    perform set_config('nf.trusted', '', true);
  end if;
  if new_status = 'on_the_way' then perform public.notify(b.client_id, 'Your pro is on the way.', '/orders/' || b_id); end if;
  if new_status = 'done' and b.pro_id is null then perform public.notify(b.client_id, 'The job is marked done. Please confirm.', '/orders/' || b_id); end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_warranty(b_id uuid, days integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or auth.uid() is null
     or not coalesce(b.pro_id = auth.uid() or (b.company_id is not null and public.is_company_staff(b.company_id)), false) then raise exception 'not your job'; end if;
  if b.status not in ('in_progress', 'done') then raise exception 'the job has not started'; end if;
  if days is null or days < 0 or days > 3650 then raise exception 'bad warranty'; end if;
  update public.bookings set warranty_days = days where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'warranty', jsonb_build_object('days', days));
end;
$function$;



-- An office cannot move a closed job to another technician (the client could otherwise accept a swap later).
CREATE OR REPLACE FUNCTION public.office_assign(b_id uuid, new_pro uuid, new_start timestamp with time zone)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings; tech_name text; old_name text;
begin
  select * into b from public.bookings where id = b_id for update;
  if b.id is null or b.company_id is null or not public.is_company_staff(b.company_id) then
    raise exception 'not allowed';
  end if;
  if b.status in ('done', 'cancelled') then raise exception 'this job is closed'; end if;
  if not exists (select 1 from public.pros p where p.id = new_pro and p.company_id = b.company_id) then
    raise exception 'technician is not on this company team';
  end if;
  select display_name into tech_name from public.pros where id = new_pro;
  select display_name into old_name from public.pros where id = b.pro_id;

  if b.pro_id is not null and b.chosen_by = 'client' then
    update public.bookings set swap_proposed_pro = new_pro where id = b_id;
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (b_id, auth.uid(), 'swap_proposed', jsonb_build_object('from', b.pro_id, 'to', new_pro));
    perform public.notify(b.client_id, format('%s asks to change your technician to %s. Your approval is needed.', (select name from public.companies where id = b.company_id), tech_name), '/account');
    return 'proposed';
  end if;

  -- A job from an accepted quote whose client has not given the time and address yet (the technician left before
  -- that) waits for them again, so the client can still pick them (and the time stays empty until then);
  -- otherwise the visit is confirmed.
  update public.bookings
     set pro_id = new_pro,
         starts_at = case when b.quote_id is not null and coalesce(trim(b.address), '') = '' then null else coalesce(new_start, starts_at) end,
         status = case when b.quote_id is not null and coalesce(trim(b.address), '') = '' then 'needs_time' else 'confirmed' end,
         chosen_by = 'office', swap_proposed_pro = null
   where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload)
    values (b_id, auth.uid(), case when b.pro_id is null then 'assigned' else 'reassigned' end,
            jsonb_build_object('from', b.pro_id, 'to', new_pro));
  perform public.notify(b.client_id,
    case when b.pro_id is null then format('%s assigned %s to your visit.', (select name from public.companies where id = b.company_id), tech_name)
         else format('%s changed your technician: %s → %s.', (select name from public.companies where id = b.company_id), old_name, tech_name) end,
    '/account');
  perform public.notify(new_pro, 'You have a new job assigned.', '/pro');
  return case when b.pro_id is null then 'assigned' else 'reassigned' end;
end;
$function$;

-- A technician who leaves the company gives back the company jobs still waiting for a time too: the time is not
-- set yet, and the job may need the company's license.
CREATE OR REPLACE FUNCTION public.company_remove_member(cid uuid, member uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare my_role text; their_role text; cname text; who text; r record;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select role into their_role from public.company_members where company_id = cid and profile_id = member;
  if their_role is null then return; end if;
  if their_role = 'owner' then raise exception 'The owner cannot leave or be removed.'; end if;
  if member <> auth.uid() then
    select role into my_role from public.company_members where company_id = cid and profile_id = auth.uid();
    if my_role is null or my_role = 'technician' or (my_role = 'manager' and their_role <> 'technician') then
      raise exception 'not allowed';
    end if;
  end if;
  select name into cname from public.companies where id = cid;
  select coalesce(p.display_name, nullif(pr.full_name, ''), 'A team member') into who
    from public.profiles pr left join public.pros p on p.id = pr.id where pr.id = member;

  delete from public.company_members where company_id = cid and profile_id = member;
  update public.pros set company_id = null where id = member and company_id = cid;

  -- The rows are locked first: a job the client cancels at this moment stays cancelled.
  for r in select id, client_id from public.bookings
           where company_id = cid and pro_id = member and status in ('assigning', 'needs_time', 'requested', 'confirmed') for update loop
    update public.bookings set pro_id = null, status = 'assigning', chosen_by = 'office', swap_proposed_pro = null where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type, payload)
      values (r.id, auth.uid(), 'tech_left', jsonb_build_object('from', member));
    perform public.notify(r.client_id, format('Your technician is no longer with %s. The office will assign another one and confirm the time with you. You can also cancel the visit.', cname), '/orders/' || r.id);
  end loop;
  update public.bookings set swap_proposed_pro = null where company_id = cid and swap_proposed_pro = member;

  if member = auth.uid() then
    perform public.notify(m.profile_id, format('%s left the %s team. Their open visits are back in Open jobs to reassign.', who, cname), '/business#jobs')
      from public.company_members m where m.company_id = cid and m.role in ('owner', 'manager');
  else
    perform public.notify(member, format('You are no longer on the %s team. Company jobs and office chats are closed to you. Your profile, reviews and job count stay yours.', cname), '/account');
  end if;
end;
$function$;

-- The photo search limit is called by visitors too (through the site); a direct call cannot fill the log.
CREATE OR REPLACE FUNCTION public.photo_search_quota(who text, per_day integer DEFAULT 30)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- A direct call cannot raise its own limit or fill the log: short ids only, at most 30 a day each, and about
  -- 20,000 searches a day in all.
  if who is null or char_length(who) > 64 then return false; end if;
  if (select count(*) from public.photo_search_log l where l.created_at > now() - interval '1 day') >= 20000 then return false; end if;
  if (select count(*) from public.photo_search_log l where l.who = photo_search_quota.who and l.created_at > now() - interval '1 day') >= least(coalesce(per_day, 30), 30) then return false; end if;
  insert into public.photo_search_log (who) values (photo_search_quota.who);
  delete from public.photo_search_log where created_at < now() - interval '3 days';
  return true;
end;
$function$;

-- A job that is already closed keeps no technician proposal.
update public.bookings set swap_proposed_pro = null where status in ('done', 'cancelled') and swap_proposed_pro is not null;

-- Only an office proposes another technician (office_assign): a new request never carries a proposal that the
-- client could then accept by themselves. And only accepting a quote (accept_quote above) links a new request to a
-- quote: a request written directly cannot borrow a withdrawn, open or other quote and its price. (0067 does the
-- same in booking_before_insert; this file works alone.)
create or replace function public.booking_no_swap_at_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.swap_proposed_pro := null;
  if new.quote_id is not null and new.quote_id::text is distinct from current_setting('nf.accepting_quote', true) then
    new.quote_id := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.booking_no_swap_at_insert() from public, anon;
drop trigger if exists bookings_no_swap_at_insert on public.bookings;
create trigger bookings_no_swap_at_insert before insert on public.bookings
  for each row execute function public.booking_no_swap_at_insert();

-- Every other function that changes data and only works for a signed-in person: closed to visitors too, so
-- a mistake in one of them later cannot be used without signing in. Visitors keep only what they need:
-- counting a page view (count_pro_view) and the daily limit of the photo search (photo_search_quota).
do $$
declare f text;
begin
  foreach f in array array[
    'public.accept_quote(uuid)', 'public.answer_swap(uuid, boolean)', 'public.confirm_done(uuid)',
    'public.decide_project(uuid, boolean)', 'public.decline_quote(uuid)',
    'public.reschedule_booking(uuid, timestamp with time zone)', 'public.set_booking_time(uuid, timestamp with time zone, text)',
    'public.set_booking_status(uuid, text)', 'public.set_warranty(uuid, integer)', 'public.auto_confirm_done()',
    'public.add_outside_review(uuid, integer, text, text, integer)', 'public.admin_notify(uuid, text)',
    'public.admin_review_decide(uuid, text)', 'public.become(text)', 'public.cslb_recheck_all()',
    'public.hide_job_photos(uuid)', 'public.invite_opened(text)', 'public.mark_best(uuid, bigint)',
    'public.move_online_spot(numeric, numeric, text)', 'public.office_assign(uuid, uuid, timestamp with time zone)',
    'public.send_quote(uuid, text, jsonb, text, text, date, text, uuid)', 'public.set_email_prefs(boolean, text)',
    'public.set_handle(text)', 'public.set_online(integer, text)',
    'public.set_online_spot(integer, numeric, numeric, integer, boolean, text)', 'public.set_pro_terms(text, integer)',
    'public.set_quiet_hours(integer, integer)', 'public.set_quote_duration(uuid, text)',
    'public.update_review_after_fix(uuid, integer, integer, integer, integer, integer, text)', 'public.withdraw_quote(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- A checked company cannot swap its CSLB number by itself: its technicians show the company's license,
-- so a new number goes through the NovaFides check again (the same rule as for a pro, 0030).
create or replace function public.companies_license_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if old.status = 'verified' and new.license_no is distinct from old.license_no then
    raise exception 'license number changes go through the check';
  end if;
  return new;
end;
$$;
drop trigger if exists companies_license_guard on public.companies;
create trigger companies_license_guard before update of license_no on public.companies
  for each row execute function public.companies_license_guard();

-- Only checked pros recommend colleagues (the site already asked this; now the database does too).
CREATE OR REPLACE FUNCTION public.limit_recs()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- only a pro NovaFides has checked vouches for colleagues (the site asks the same)
  if not exists (select 1 from public.pros where id = new.pro_id and status = 'verified') then
    raise exception 'only checked pros can recommend colleagues';
  end if;
  if (select count(*) from public.pro_recommendations where pro_id = new.pro_id) >= 12 then
    raise exception 'recommendation limit: 12 colleagues';
  end if;
  if not exists (select 1 from public.pros where id = new.colleague_id and status = 'verified') then
    raise exception 'only verified pros can be recommended';
  end if;
  perform public.notify(new.colleague_id, format('%s recommends you on their page.', (select display_name from public.pros where id = new.pro_id)), '/account');
  return new;
end;
$function$;
