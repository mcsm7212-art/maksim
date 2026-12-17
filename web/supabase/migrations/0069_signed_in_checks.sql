-- Actions on a job, a quote or a project need a signed-in person (Codex review, 17 Dec 2026).
-- These functions compared the owner with auth.uid() using "<>". For a visitor who is not signed in,
-- auth.uid() is empty (NULL), the comparison gives NULL, the check did not stop the call, and anyone who
-- knew a job's number could confirm it as done, move it, set its address, decline a quote or answer a
-- technician swap. Now "is distinct from" is used (accept_quote is fixed in 0067), and visitors who are
-- not signed in cannot call these functions at all. The bodies are otherwise unchanged copies of the
-- versions that run on the live database (checked by fingerprint on 17 Dec 2026).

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

revoke execute on function public.accept_quote(uuid) from public, anon;
revoke execute on function public.answer_swap(uuid, boolean) from public, anon;
revoke execute on function public.confirm_done(uuid) from public, anon;
revoke execute on function public.decide_project(uuid, boolean) from public, anon;
revoke execute on function public.decline_quote(uuid) from public, anon;
revoke execute on function public.reschedule_booking(uuid, timestamp with time zone) from public, anon;
revoke execute on function public.set_booking_time(uuid, timestamp with time zone, text) from public, anon;
grant execute on function public.accept_quote(uuid) to authenticated;
grant execute on function public.answer_swap(uuid, boolean) to authenticated;
grant execute on function public.confirm_done(uuid) to authenticated;
grant execute on function public.decide_project(uuid, boolean) to authenticated;
grant execute on function public.decline_quote(uuid) to authenticated;
grant execute on function public.reschedule_booking(uuid, timestamp with time zone) to authenticated;
grant execute on function public.set_booking_time(uuid, timestamp with time zone, text) to authenticated;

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
