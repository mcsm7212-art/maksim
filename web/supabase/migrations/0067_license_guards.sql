-- California rule in the database, not only on the site: without a CSLB license (or in the handyman trade)
-- a pro takes only jobs under $1,000 in total with no permit. Checked when a booking is made, when the pro,
-- price or service of a booking changes (an office assigns or swaps a technician, a new quote is accepted)
-- and when a quote is sent (also against the job it belongs to). 0070 adds the checks when a client accepts a
-- quote, picks or moves the time, when a visit is confirmed or started and when the pro bills. Also: a booking
-- with a pro of a company that NovaFides has not checked yet stays between the client and the pro; the office
-- of an unchecked company does not get the client's address. A job keeps what it was when it was asked: its
-- price, and what the work photo it started from said (the pro may edit or delete the photo later); a permit job
-- stays a permit job when a new quote names another service. A pro cannot change their trade by themselves (a
-- handyman never takes licensed work). Open jobs asked before this file are given the same price floor, and lose
-- a link to a quote that is not their own accepted quote.

-- Only a number of 5 to 8 digits counts (the same rule as submit_license); blanks, tabs and other text never do.
create or replace function public.pro_license_no(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select a.n from (select regexp_replace(coalesce(x.license_no, ''), '\s', '', 'g') as n
                        from public.pros x where x.id = p and x.license_status = 'verified') a where a.n ~ '^[0-9]{5,8}$'),
    (select a.n from (select regexp_replace(coalesce(c.license_no, ''), '\s', '', 'g') as n
                        from public.pros x join public.companies c on c.id = x.company_id
                       where x.id = p and c.status = 'verified') a where a.n ~ '^[0-9]{5,8}$'));
$$;

-- What the work photo of a job said when the job was asked.
alter table public.bookings add column if not exists ref_photo_permit boolean;   -- a permit job
alter table public.bookings add column if not exists ref_photo_license boolean;  -- a permit job, or $1,000 or more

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

-- Does the job on a work photo need a CSLB license? A permit job, or $1,000 or more: the price on the photo, else
-- the usual price of that kind of job. (The same rule as photoNeedsLicense on the booking page: a request "like
-- this photo" is refused when the photo's job needs a license.)
create or replace function public.photo_needs_license(p_photo uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.photo_needs_permit(p_photo)
      or coalesce((select coalesce(nullif(ph.price, 0), (s.price_low + s.price_high) / 2)
                   from public.pro_photos ph left join public.services s on s.id = ph.service_id
                   where ph.id = p_photo), 0) >= 1000;
$$;
grant execute on function public.photo_needs_license(uuid) to anon, authenticated;

-- Is an existing job a permit job? Its service, the work photo it started from (as it was when the job was asked),
-- or any quote the client accepted for it: a permit job stays a permit job when a later quote names another service.
create or replace function public.booking_permit_job(b public.bookings) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select s.needs_permit from public.services s where s.id = b.service_id), false)
      or coalesce(b.ref_photo_permit, false)
      or exists (select 1 from public.quotes q join public.services s on s.id = q.service_id
                 where s.needs_permit
                   and (q.id = b.quote_id
                        or (q.booking_id = b.id and q.status = 'accepted')
                        -- a quote replaced after the client accepted it (a quote replaced before that was never agreed)
                        or (q.booking_id = b.id and q.status = 'replaced'
                            and exists (select 1 from public.booking_events e where e.booking_id = b.id
                                          and e.type = 'quote_accepted' and e.payload->>'quote' = q.id::text))));
$$;
revoke execute on function public.booking_permit_job(public.bookings) from public, anon, authenticated;

-- The same question for a booking that exists: a permit job (above), or $1,000 or more. The price is the one the
-- booking keeps: the total of the accepted quote, or the price of the request, which is never lower than the price
-- the booking page showed when the job was asked (booking_before_insert raises a lower one). So the answer does not
-- change when a pro edits their prices or photos later, and the job keeps its price when the office gives it to
-- another technician. Without an accepted quote, a job "like this photo" needs a license when the photo's job did.
-- The invoices of the job count too (all that are not void; p_skip leaves out the invoice being written). Used when
-- the job changes hands, when the client picks or moves the time, when a visit is confirmed or started, and when
-- the pro bills.
drop function if exists public.booking_job_needs_license(uuid, public.bookings);
create or replace function public.booking_job_needs_license(p_pro uuid, b public.bookings, p_skip uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select public.booking_permit_job(b)
      or public.job_needs_license(p_pro, b.service_id, b.price_estimate, null)
      or (coalesce(b.ref_photo_license, false)
          and not exists (select 1 from public.quotes q where q.id = b.quote_id and q.booking_id = b.id and q.client_id = b.client_id
                            and q.status in ('sent', 'accepted') and q.total = b.price_estimate))
      or coalesce((select sum(i.total) from public.invoices i
                   where i.booking_id = b.id and i.status <> 'void' and i.id is distinct from p_skip), 0) >= 1000;
$$;
-- Only the database's own checks call it.
revoke execute on function public.booking_job_needs_license(uuid, public.bookings, uuid) from public, anon, authenticated;

-- The booking page rounds prices the same way (roundPrice in lib/catalog.ts).
create or replace function public.round_price(n numeric) returns numeric
language sql immutable set search_path = public as $$
  select case when n < 200 then round(n / 5) * 5 when n < 2000 then round(n / 10) * 10 else round(n / 50) * 50 end;
$$;

-- The price the booking page shows for a job: the price on this pro's photo of this same job, else the pro's own
-- price or else the usual price, rounded like the page (book/actions.ts). For a company job: the usual price.
create or replace function public.booking_price_floor(p_pro uuid, p_service text, p_photo uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select ph.price from public.pro_photos ph where ph.id = p_photo and ph.pro_id = p_pro
       and ph.service_id = p_service and ph.price is not null),
    public.round_price(coalesce(
      (select ps.price from public.pro_services ps where ps.pro_id = p_pro and ps.service_id = p_service),
      (select (s.price_low + s.price_high) / 2 from public.services s where s.id = p_service), 0)));
$$;
revoke execute on function public.booking_price_floor(uuid, text, uuid) from public, anon, authenticated;

create or replace function public.booking_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare co uuid; est numeric;
begin
  -- Only an office proposes another technician (office_assign); a new request never carries one.
  new.swap_proposed_pro := null;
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
    select company_id into co from public.pros where id = new.pro_id and status in ('verified', 'pending');
    if not found then raise exception 'this pro is not available'; end if;
    -- The office sees the job only when NovaFides checked the company.
    new.company_id := (select c.id from public.companies c where c.id = co and c.status = 'verified');
    -- The price of the job: the total of the quote the client is accepting now, else the price the booking page
    -- shows (the price on this pro's photo of this same job, else the pro's own price or else the usual price,
    -- rounded like the page) and never less: a lower price typed into a request is raised to it and kept, so a
    -- $1,500 job stays a $1,500 job later too.
    if new.quote_id is not null and exists (select 1 from public.quotes q where q.id = new.quote_id
         and q.client_id = new.client_id and q.pro_id = new.pro_id and q.total = new.price_estimate) then
      est := new.price_estimate;
    else
      est := greatest(coalesce(new.price_estimate, 0), public.booking_price_floor(new.pro_id, new.service_id, new.ref_photo_id));
      if est > coalesce(new.price_estimate, 0) then new.price_estimate := est; end if;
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
       or exists (select 1 from public.bookings b where b.id = new.booking_id and public.booking_permit_job(b)) then
      raise exception 'license needed: this job needs a permit, so it needs a CSLB license';
    end if;
  end if;
  return new;
end;
$$;

-- accept_quote: 0069 (the job must still be open and with the same pro) and 0070 (the license check).

-- The same rule when a booking changes later: an office assigns or swaps a technician, proposes a swap
-- to the client, or a new quote changes the price. (The pro of a checked company works under its license.)
-- A work photo that is edited or deleted later changes nothing: the booking keeps what the photo said.
create or replace function public.booking_license_on_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pro_id is not null
     and (new.pro_id is distinct from old.pro_id or new.price_estimate is distinct from old.price_estimate
          or new.service_id is distinct from old.service_id or new.quote_id is distinct from old.quote_id)
     and not public.pro_works_licensed(new.pro_id)
     and public.booking_job_needs_license(new.pro_id, new) then
    raise exception 'license needed: this job needs a CSLB license ($1,000 or more, or a permit)';
  end if;
  if new.swap_proposed_pro is not null and new.swap_proposed_pro is distinct from old.swap_proposed_pro
     and not public.pro_works_licensed(new.swap_proposed_pro)
     and public.booking_job_needs_license(new.swap_proposed_pro, new) then
    raise exception 'license needed: this job needs a CSLB license ($1,000 or more, or a permit)';
  end if;
  return new;
end;
$$;
drop trigger if exists bookings_license_on_change on public.bookings;

-- Jobs asked before these rules: a link to a quote that is not this job's accepted quote (a request written
-- directly could borrow a withdrawn or foreign quote) is dropped; what their work photo says now is remembered; and
-- the price is at least the price the booking page shows (a lower price could be typed into a direct request).
-- Open jobs without an accepted quote only.
update public.bookings b set quote_id = null
 where b.quote_id is not null and b.status in ('assigning', 'needs_time', 'requested', 'confirmed', 'on_the_way', 'in_progress')
   and not exists (select 1 from public.quotes q where q.id = b.quote_id and q.booking_id = b.id
                     and q.client_id = b.client_id and q.status = 'accepted');
update public.bookings b set ref_photo_permit = public.photo_needs_permit(b.ref_photo_id),
                             ref_photo_license = public.photo_needs_license(b.ref_photo_id)
 where b.ref_photo_id is not null and b.ref_photo_license is null;
update public.bookings b set price_estimate = f.floor
  from (select x.id, public.booking_price_floor(x.pro_id, x.service_id, x.ref_photo_id) as floor from public.bookings x
         where x.quote_id is null and x.status in ('assigning', 'needs_time', 'requested', 'confirmed', 'on_the_way', 'in_progress')) f
 where b.id = f.id and f.floor > coalesce(b.price_estimate, 0);

create trigger bookings_license_on_change before update of pro_id, price_estimate, service_id, swap_proposed_pro, quote_id
  on public.bookings for each row execute function public.booking_license_on_change();

-- A pro cannot change their trade by themselves (the site does not offer it either): a handyman never takes licensed
-- work, so becoming a plumber needs NovaFides to look again.
create or replace function public.pros_trade_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.trade is distinct from old.trade and auth.uid() is not null and not public.is_admin() then
    raise exception 'trade changes go through the check';
  end if;
  return new;
end;
$$;
revoke execute on function public.pros_trade_guard() from public, anon;
drop trigger if exists pros_trade_guard on public.pros;
create trigger pros_trade_guard before update of trade on public.pros for each row execute function public.pros_trade_guard();
