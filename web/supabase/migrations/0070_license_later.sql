-- The license rule (0067) also when a job goes on later (Codex review, 17 Dec 2026):
--  * the client picks the time of a job that waits for one, or moves a visit: the pro's license may have lapsed
--    since the job was booked, or the technician left the company whose license covered the job;
--  * a visit is confirmed, the pro goes to it or starts the work, or the time of such a visit changes, whoever does
--    it (the pro, the office, also by assigning the same technician again): the same check, in one rule on the
--    bookings table, and a technician must be on the job (finishing or cancelling a job is never blocked);
--  * the client accepts a quote: the license may have lapsed since the quote was sent; a permit job stays a permit
--    job under another service name;
--  * the pro bills the job: without a CSLB license only jobs under $1,000 in total (all invoices of the job
--    together) with no permit; a pro of a checked company bills under the company's license. A job is billed once
--    a technician is on it, and its invoices count when the job is given to another technician.
--  * a void or paid invoice stays as it is, an invoice stays with its job, and the invoices of one job are checked
--    one at a time (two invoices sent at the same moment cannot both pass the $1,000 check).
-- The bodies are copies of 0069 (set_booking_time, reschedule_booking, accept_quote) and of the live version
-- (invoice_before) with only these checks added. Needs 0067 (booking_job_needs_license) and 0069.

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
  -- The license may have lapsed since the quote was accepted (or the technician left the company).
  if b.pro_id is not null and not public.pro_works_licensed(b.pro_id) and public.booking_job_needs_license(b.pro_id, b) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  update public.bookings set starts_at = starts, address = trim(addr), status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'time_set', jsonb_build_object('starts_at', starts));
  perform public.notify(b.pro_id, 'The client picked a time. Please confirm the visit.', '/orders/' || b_id);
end;
$function$;

-- The client moves a visit: the pro confirms the new time again, so the license is checked again too.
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
  if not public.pro_works_licensed(b.pro_id) and public.booking_job_needs_license(b.pro_id, b) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  update public.bookings set starts_at = starts, status = 'requested' where id = b_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'rescheduled', jsonb_build_object('from', b.starts_at, 'to', starts));
  perform public.notify(b.pro_id, 'The client moved the visit to another time. Please confirm the new time.', '/orders/' || b_id);
end;
$function$;

-- A visit is confirmed, the pro goes to it or starts the work, or the time of such a visit changes: whoever does
-- it (set_booking_status, office_assign, also when the office assigns the same technician again or moves the time),
-- a technician must be on the job and the license must fit the job now.
create or replace function public.booking_license_on_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('confirmed', 'on_the_way', 'in_progress')
     and (new.status is distinct from old.status or new.starts_at is distinct from old.starts_at) then
    if new.pro_id is null then
      raise exception 'assign a technician first';
    end if;
    if not public.pro_works_licensed(new.pro_id) and public.booking_job_needs_license(new.pro_id, new) then
      raise exception 'license needed: this pro has no valid CSLB license for this job now';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists bookings_license_on_status on public.bookings;
create trigger bookings_license_on_status before update of status, starts_at on public.bookings
  for each row execute function public.booking_license_on_status();

-- The client accepts a quote: 0069 plus the license check. The license may have lapsed since the quote was sent; the
-- quote's total and job type count, and so does the job it belongs to (a permit job stays a permit job under
-- another service name).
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
  if not public.pro_works_licensed(q.pro_id)
     and (q.total >= 1000 or coalesce((select s.needs_permit from public.services s where s.id = q.service_id), false)
          or (b.id is not null and public.booking_permit_job(b))) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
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
  end if;
  update public.quotes set status = 'accepted', decided_at = now(), booking_id = b_id where id = q_id;
  insert into public.booking_events (booking_id, actor_id, type, payload) values (b_id, auth.uid(), 'quote_accepted', jsonb_build_object('quote', q_id, 'total', q.total, 'version', q.version));
  perform public.notify(q.pro_id, format('%s accepted your quote ($%s).', public.public_name(auth.uid()), to_char(q.total, 'FM999G999G990D00')), '/orders/' || b_id);
  return b_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.invoice_before()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings; sub numeric := 0; mat numeric := 0; it jsonb; line numeric; chk boolean;
begin
  -- An invoice stays with its job: moved to another job it would leave the first job's total and skip its check.
  if tg_op = 'UPDATE' and new.booking_id is distinct from old.booking_id then
    raise exception 'an invoice stays with its job';
  end if;
  if tg_op = 'UPDATE' and old.status in ('paid', 'void') and new.status = old.status then
    raise exception 'a paid or void invoice cannot be changed';
  end if;
  -- A void invoice stays void (it cannot come back as sent or paid without the checks below).
  if tg_op = 'UPDATE' and old.status = 'void' and new.status <> 'void' then
    raise exception 'a void invoice cannot be changed';
  end if;
  -- A paid invoice stays paid: sent again, it would ask the client to pay again, past the checks below.
  if tg_op = 'UPDATE' and old.status = 'paid' and new.status <> 'paid' then
    raise exception 'a paid invoice cannot be changed';
  end if;
  -- One invoice of a job at a time: two invoices sent at once cannot both pass the $1,000 check below.
  select * into b from public.bookings where id = new.booking_id for update;
  new.pro_id := b.pro_id; new.company_id := b.company_id; new.client_id := b.client_id;
  for it in select * from jsonb_array_elements(new.items) loop
    if coalesce(it->>'description', '') = '' or (it->>'qty')::numeric <= 0 or (it->>'qty')::numeric > 1000
       or abs((it->>'price')::numeric) > 100000 or coalesce(it->>'kind', '') not in ('labor', 'material', 'fee', 'discount') then
      raise exception 'invalid invoice line';
    end if;
    line := round((it->>'qty')::numeric * abs((it->>'price')::numeric), 2) * case when it->>'kind' = 'discount' then -1 else 1 end;
    sub := sub + line;
    if it->>'kind' = 'material' then mat := mat + line; end if;
  end loop;
  new.subtotal := sub;
  new.tax := round(mat * new.tax_rate / 100, 2);
  new.total := sub + new.tax;
  if new.total < 0 then raise exception 'total cannot be negative'; end if;
  -- California: without a CSLB license a pro bills only jobs under $1,000 in total (all invoices of the job
  -- together) with no permit, the same rule as bookings and quotes. Checked when an invoice is written, when its
  -- total changes and when it is sent. A pro of a checked company bills under the company's license.
  if tg_op = 'INSERT' then chk := true;
  else chk := new.total is distinct from old.total or (old.status in ('draft', 'void') and new.status not in ('draft', 'void')); end if;
  -- A job is billed once a technician is on it (the license that counts is the technician's, or their company's).
  if chk and new.status <> 'void' and b.pro_id is null then
    raise exception 'assign a technician before billing';
  end if;
  if chk and new.status <> 'void' and b.pro_id is not null and not public.pro_works_licensed(b.pro_id)
     and (public.booking_job_needs_license(b.pro_id, b, new.id)
          or new.total + coalesce((select sum(i.total) from public.invoices i
                                   where i.booking_id = new.booking_id and i.id <> new.id and i.status <> 'void'), 0) >= 1000) then
    raise exception 'license needed: an invoice of $1,000 or more for one job needs a CSLB license';
  end if;
  if new.status = 'sent' and new.issued_at is null then new.issued_at := now(); end if;
  if new.status = 'paid' and new.paid_at is null then new.paid_at := now(); end if;
  return new;
end;
$function$;
