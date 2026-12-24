-- 0090: a request says whether its price is the pro's.
-- When the pro set no price for the job, the database puts the usual Bay Area price into the request, because the license
-- rule ($1,000 and more) needs a number. The client then saw "Expected price $330", a price nobody had named. The number
-- stays for the rule, and price_usual says it is not the pro's: the pages show "the price comes in the quote" instead.
alter table public.bookings add column if not exists price_usual boolean not null default false;
comment on column public.bookings.price_usual is 'price_estimate is the usual price of the area, not a price the pro set (shown nowhere, used by the license rule)';

-- Requests from before. The pro's list as it is now cannot tell alone: a price the pro set later is not the one the request
-- was made with. A number is the pro's only when it is their price now, or when it differs from the usual one and the pro
-- does name prices for this job (then it was their earlier price). In doubt it is nobody's: a page without a number says
-- where the price comes from, a number nobody named misleads.
update public.bookings b set price_usual = true
  from (select x.id, case when o.price is not null then greatest(o.price, coalesce(pr.min_job, 0)) end as own,
               greatest(public.round_price((s.price_low + s.price_high) / 2), coalesce(pr.min_job, 0)) as usual
          from public.bookings x join public.services s on s.id = x.service_id left join public.pros pr on pr.id = x.pro_id
          cross join lateral (select coalesce(
              (select ph.price from public.pro_photos ph where ph.id = x.ref_photo_id and ph.pro_id = x.pro_id and ph.service_id = x.service_id),
              (select ps.price from public.pro_services ps where ps.pro_id = x.pro_id and ps.service_id = x.service_id)) as price) o) k
 where k.id = b.id and b.quote_id is null and b.price_estimate is not null
   and (k.own is null or (b.price_estimate is distinct from k.own and b.price_estimate = k.usual));

-- The insert trigger as in 0086, with price_usual (never taken from the request itself).
CREATE OR REPLACE FUNCTION public.booking_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare co uuid; est numeric; own numeric; least_job int;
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
    -- The pro's team as it is now: the row is held (for share) until the job is written, so a move to another team
    -- (accept_invite holds the row from its start) finishes first and the job goes to the new team, or the move waits
    -- for the job and then gives it back to the old team's office with the pro's other open jobs.
    select company_id, min_job into co, least_job from public.pros where id = new.pro_id and status in ('verified', 'pending') for share;
    if not found then raise exception 'this pro is not available'; end if;
    -- The office sees the job only when NovaFides checked the company.
    new.company_id := (select c.id from public.companies c where c.id = co and c.status = 'verified');
    -- The price of the job: the total of the quote the client is accepting now; else the pro's own price (on their photo
    -- of this same job, else in their list), not less than their smallest job. It is read here, once, whatever number the
    -- request carries: the pro may have set or changed the price since the page was opened. Without one the usual price of
    -- the area, never less, only serves the license rule: price_usual then keeps the pages from showing it (0090).
    own := coalesce((select ph.price from public.pro_photos ph where ph.id = new.ref_photo_id and ph.pro_id = new.pro_id and ph.service_id = new.service_id),
                    (select ps.price from public.pro_services ps where ps.pro_id = new.pro_id and ps.service_id = new.service_id and ps.active));
    if new.quote_id is not null and exists (select 1 from public.quotes q where q.id = new.quote_id
         and q.client_id = new.client_id and q.pro_id = new.pro_id and q.total = new.price_estimate) then
      est := new.price_estimate; new.price_usual := false;
    elsif own is not null then
      est := greatest(own, coalesce(least_job, 0)); new.price_estimate := est; new.price_usual := false;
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
