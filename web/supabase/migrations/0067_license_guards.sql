-- California rule in the database, not only on the site: without a CSLB license (or in the handyman trade)
-- a pro takes only jobs under $1,000 in total with no permit. Checked when a booking is made, when the pro,
-- price, service or photo of a booking changes (an office assigns or swaps a technician, a new quote is
-- accepted), when a quote is sent (also against the job it belongs to) and when a client accepts a quote
-- (the license may have lapsed since). Also: a booking with a pro of a company that NovaFides has not
-- checked yet stays between the client and the pro; the office of an unchecked company does not get the
-- client's address.

-- Does the pro work under a CSLB license that fits licensed jobs? (Same rule as canTakeJob on the site.)
create or replace function public.pro_works_licensed(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.pro_license_no(p) is not null and exists (select 1 from public.pros where id = p and trade <> 'handyman');
$$;
grant execute on function public.pro_works_licensed(uuid) to anon, authenticated;

-- Was the job on a work photo a permit job? The pro says a permit was pulled, or that kind of job always
-- needs one. (A booking "like this photo" is the same kind of job.)
create or replace function public.photo_needs_permit(p_photo uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select ph.permit is true or coalesce(s.needs_permit, false)
                   from public.pro_photos ph left join public.services s on s.id = ph.service_id
                   where ph.id = p_photo), false);
$$;
grant execute on function public.photo_needs_permit(uuid) to anon, authenticated;

-- Does this job need a CSLB license? A permit (the service always needs one, or the job on the photo it
-- started from was a permit job), or $1,000 or more: the given price, else the pro's own price, else the
-- usual price, else (a job asked only from a photo) the price on the photo, else the usual price of the
-- photo's job. The same rule as the booking page (photoNeedsLicense, licenseNeeded).
create or replace function public.job_needs_license(p_pro uuid, p_service text, p_price numeric, p_photo uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select s.needs_permit from public.services s where s.id = p_service), false)
      or public.photo_needs_permit(p_photo)
      or coalesce(nullif(p_price, 0),
                  (select ps.price from public.pro_services ps where ps.pro_id = p_pro and ps.service_id = p_service),
                  (select (s.price_low + s.price_high) / 2 from public.services s where s.id = p_service),
                  (select nullif(ph.price, 0) from public.pro_photos ph where ph.id = p_photo),
                  (select (s.price_low + s.price_high) / 2 from public.pro_photos ph join public.services s on s.id = ph.service_id where ph.id = p_photo),
                  0) >= 1000;
$$;
grant execute on function public.job_needs_license(uuid, text, numeric, uuid) to anon, authenticated;

create or replace function public.booking_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare co uuid;
begin
  -- Only an office proposes another technician (office_assign); a new request never carries one.
  new.swap_proposed_pro := null;
  if new.pro_id is not null then
    select company_id into co from public.pros where id = new.pro_id and status in ('verified', 'pending');
    if not found then raise exception 'this pro is not available'; end if;
    -- The office sees the job only when NovaFides checked the company.
    new.company_id := (select c.id from public.companies c where c.id = co and c.status = 'verified');
    if not public.pro_works_licensed(new.pro_id)
       and public.job_needs_license(new.pro_id, new.service_id, new.price_estimate, new.ref_photo_id) then
      raise exception 'license needed: this job needs a CSLB license ($1,000 or more, or a permit)';
    end if;
  elsif not exists (select 1 from public.companies where id = new.company_id and status = 'verified') then
    raise exception 'this company is not available';
  end if;
  return new;
end;
$$;

create or replace function public.quotes_license_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.pro_license := public.pro_license_no(new.pro_id);
  if not public.pro_works_licensed(new.pro_id) then
    if new.total >= 1000 then
      raise exception 'license needed: a quote of $1,000 or more needs a CSLB license';
    end if;
    if coalesce((select s.needs_permit from public.services s where s.id = new.service_id), false)
       or exists (select 1 from public.bookings b where b.id = new.booking_id
                    and (coalesce((select s.needs_permit from public.services s where s.id = b.service_id), false)
                         or public.photo_needs_permit(b.ref_photo_id))) then
      raise exception 'license needed: this job needs a permit, so it needs a CSLB license';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.accept_quote(q_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare q public.quotes; b public.bookings; b_id uuid;
begin
  select * into q from public.quotes where id = q_id for update;
  if q.id is null or auth.uid() is null or q.client_id is distinct from auth.uid() then raise exception 'not your quote'; end if;
  if q.status <> 'sent' then raise exception 'quote is no longer open'; end if;
  if q.valid_until is not null and q.valid_until < (now() at time zone 'America/Los_Angeles')::date then raise exception 'quote expired'; end if;
  if q.booking_id is not null then
    -- The job may have changed since the quote was sent (another technician, finished, cancelled).
    select * into b from public.bookings where id = q.booking_id for update;
    if b.id is null or b.client_id is distinct from q.client_id or b.pro_id is distinct from q.pro_id
       or b.status in ('done', 'cancelled') then
      raise exception 'quote is no longer open';
    end if;
  end if;
  -- The license may have lapsed since the quote was sent. The quote's total and job type count, and so does
  -- the job it belongs to (a permit job stays a permit job under another service name).
  if not public.pro_works_licensed(q.pro_id)
     and (q.total >= 1000 or coalesce((select s.needs_permit from public.services s where s.id = q.service_id), false)
          or coalesce((select s.needs_permit from public.services s where s.id = b.service_id), false)
          or public.photo_needs_permit(b.ref_photo_id)) then
    raise exception 'license needed: this pro has no valid CSLB license for this job now';
  end if;
  if q.booking_id is null then
    insert into public.bookings (client_id, pro_id, service_id, status, chosen_by, price_estimate, quote_id)
      values (q.client_id, q.pro_id, q.service_id, 'needs_time', 'client', q.total, q.id) returning id into b_id;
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
$$;

-- The same rule when a booking changes later: an office assigns or swaps a technician, proposes a swap
-- to the client, or a new quote changes the price. (The pro of a checked company works under its license.)
create or replace function public.booking_license_on_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  -- the quote the client accepted for this job: a permit job there is a permit job here
  quote_permit boolean := coalesce((select s.needs_permit from public.quotes q join public.services s on s.id = q.service_id
                                    where q.id = new.quote_id), false);
begin
  if new.pro_id is not null
     and (new.pro_id is distinct from old.pro_id or new.price_estimate is distinct from old.price_estimate
          or new.service_id is distinct from old.service_id or new.ref_photo_id is distinct from old.ref_photo_id
          or new.quote_id is distinct from old.quote_id)
     and not public.pro_works_licensed(new.pro_id)
     and (quote_permit or public.job_needs_license(new.pro_id, new.service_id, new.price_estimate, new.ref_photo_id)) then
    raise exception 'license needed: this job needs a CSLB license ($1,000 or more, or a permit)';
  end if;
  if new.swap_proposed_pro is not null and new.swap_proposed_pro is distinct from old.swap_proposed_pro
     and not public.pro_works_licensed(new.swap_proposed_pro)
     and (quote_permit or public.job_needs_license(new.swap_proposed_pro, new.service_id, new.price_estimate, new.ref_photo_id)) then
    raise exception 'license needed: this job needs a CSLB license ($1,000 or more, or a permit)';
  end if;
  return new;
end;
$$;
drop trigger if exists bookings_license_on_change on public.bookings;
create trigger bookings_license_on_change before update of pro_id, price_estimate, service_id, ref_photo_id, swap_proposed_pro, quote_id
  on public.bookings for each row execute function public.booking_license_on_change();
