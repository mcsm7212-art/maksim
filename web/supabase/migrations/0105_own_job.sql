-- 0105: a job of the pro's own list can be asked for by its name.
--
-- A pro lists jobs that the site does not know ("Gutter cleaning, $200"). They stand on the pro's page with their price, but a
-- request could carry only a job of the site's list: the press on "Gutter cleaning" opened an empty form, the pro got "a visit",
-- and the price the client had just read was gone. Now the request keeps the name and the price, as it does for the site's jobs.

alter table public.bookings add column if not exists own_job text;
comment on column public.bookings.own_job is 'The job of the pro''s own list (pro_custom_services) the client asked for, as the pro called it that day. Set only at the request, by booking_before_insert.';

-- The same function as in 0102, with the own job: its name is checked against the pro's list, its price is read like the others.
create or replace function public.booking_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare co uuid; est numeric; own numeric; least_job int; piece boolean := false; own_set numeric;
begin
  -- Only an office proposes another technician (office_assign); a new request never carries one.
  new.swap_proposed_pro := null;
  -- The visit fee and the extra for an urgent visit are the pro's own, read below, whatever the request carries (0102).
  new.trip_fee := null; new.urgent_fee := null;
  -- Only accept_quote links a new booking to a quote (the client accepts it there, with its checks): a request
  -- cannot borrow an old, expired or still open quote to set its own price.
  if new.quote_id is not null and new.quote_id::text is distinct from current_setting('nf.accepting_quote', true) then
    new.quote_id := null;
  end if;
  -- A job of the pro's own list (0105): by its name, as the pro wrote it there; the name stays on the visit when the pro
  -- changes the list later. A name that is not in the list of this pro, or a job that waits for a license check, is dropped.
  if new.own_job is not null then
    select c.name, c.price into new.own_job, own_set from public.pro_custom_services c
     where c.pro_id = new.pro_id and new.service_id is null and not c.needs_approval and lower(btrim(c.name)) = lower(btrim(new.own_job))
     order by c.id limit 1;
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
    -- What the booking page named: the visit fee (null: not set, 0: none) and, for a visit of today while the pro is online
    -- for urgent calls, the extra for it. They stay on the job when the pro changes them later. A quote has its own total.
    if new.quote_id is null then
      select p.trip_fee, case when p.accepting and p.urgent_ok and p.online_until > now() and p.urgent_fee > 0
               and (new.starts_at at time zone 'America/Los_Angeles')::date = (now() at time zone 'America/Los_Angeles')::date then p.urgent_fee end
        into new.trip_fee, new.urgent_fee from public.pros p where p.id = new.pro_id;
    end if;
    -- The office sees the job only when NovaFides checked the company.
    new.company_id := (select c.id from public.companies c where c.id = co and c.status = 'verified');
    -- The price of the job: the total of the quote the client is accepting now; else the pro's own price (on their photo
    -- of this same job, else in their list), not less than their smallest job. It is read here, once, whatever number the
    -- request carries: the pro may have set or changed the price since the page was opened. Without one the usual price of
    -- the area, never less, only serves the license rule: price_usual then keeps the pages from showing it (0090).
    own := (select ph.price from public.pro_photos ph where ph.id = new.ref_photo_id and ph.pro_id = new.pro_id and ph.service_id = new.service_id);
    if own is null then
      select ps.price, sv.unit not in ('job', 'visit') into own, piece
        from public.pro_services ps join public.services sv on sv.id = ps.service_id
       where ps.pro_id = new.pro_id and ps.service_id = new.service_id and ps.active;
    end if;
    own := coalesce(own, own_set);
    if new.quote_id is not null and exists (select 1 from public.quotes q where q.id = new.quote_id
         and q.client_id = new.client_id and q.pro_id = new.pro_id and q.total = new.price_estimate) then
      est := new.price_estimate; new.price_usual := false;
    elsif own is not null then
      -- A price for an hour or for one piece stays what the pro set ("$80 per hour"): the smallest job is the least the whole
      -- job costs, it does not turn one hour into $300 (0102). The license rule below goes on counting the greater of the two.
      est := greatest(own, coalesce(least_job, 0)); new.price_estimate := case when piece then own else est end; new.price_usual := false;
    elsif new.own_job is not null then
      -- the pro set no price for this job of their own: there is no number to show, and the catalog has no usual one
      est := coalesce(least_job, 0); new.price_estimate := null; new.price_usual := false;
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

-- The title of a bill: the accepted quote, else the pro's own job, else the job of the site's list.
create or replace function public.invoice_job_title(bk uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select nullif(btrim(q.title), '') from public.quotes q where q.booking_id = bk and q.status = 'accepted'
      order by q.decided_at desc nulls last, q.created_at desc limit 1),
    -- the same order as on every page (lib/job-name.ts): the work photo the client started from, the pro's own job, the catalog
    (select coalesce(nullif(btrim(ph.title), ''), b.own_job, s.name) from public.bookings b left join public.pro_photos ph on ph.id = b.ref_photo_id
      left join public.services s on s.id = b.service_id where b.id = bk));
$$;

-- The phone's calendar calls a visit what the order page calls it. (A new column in the answer: the function is made again.)
drop function if exists public.calendar_feed(text);
create function public.calendar_feed(token text)
returns table (id uuid, starts_at timestamptz, status text, service_id text, address text, notes text, client_name text, updated timestamptz, hours int, kind text, job text)
language sql stable security definer set search_path = public as $$
  -- a visit takes its own length (two hours when nobody said it); with a helper, at least as long as the two agreed
  select b.id, b.starts_at, b.status, b.service_id, b.address, b.notes, case when b.status = 'requested' then public.public_name(b.client_id) else p.full_name end, b.created_at,
         greatest(coalesce(b.hours, 2), (select ceil(extract(epoch from max(v.starts_at + make_interval(hours => v.hours)) - b.starts_at) / 3600)::int
                        from public.job_invites v where v.booking_id = b.id and v.from_id = b.pro_id and v.status = 'yes')), 'visit',
         -- the name of the job where it is not one of the site's list: the accepted quote's title, the pro's photo, the pro's own job
         coalesce(nullif(btrim(q.title), ''), nullif(btrim(ph.title), ''), b.own_job)
  from public.pro_private pp
  join public.bookings b on b.pro_id = pp.pro_id
  left join public.profiles p on p.id = b.client_id
  left join public.quotes q on q.id = b.quote_id
  left join public.pro_photos ph on ph.id = b.ref_photo_id
  where pp.calendar_token = token and char_length(token) >= 24
    and b.starts_at is not null and b.starts_at > now() - interval '30 days'
    and b.status in ('requested', 'confirmed', 'on_the_way', 'in_progress', 'done')
  union all
  select v.id, v.starts_at, 'confirmed', null,
         case when v.from_id = pp.pro_id or v.starts_at + make_interval(hours => v.hours) > now() - interval '3 days'
              then coalesce(case when b.pro_id = v.from_id and b.status <> 'cancelled' then b.address end, l.address) end,
         v.task || E'\n' || v.pay, public.public_name(case when v.to_id = pp.pro_id then v.from_id else v.to_id end), v.created_at,
         v.hours::int, case when v.to_id = pp.pro_id then 'help' else 'host' end, null
  from public.pro_private pp
  join public.job_invites v on pp.pro_id = v.to_id or (pp.pro_id = v.from_id and v.booking_id is null)
  join public.job_invite_place l on l.invite_id = v.id
  left join public.bookings b on b.id = v.booking_id
  where pp.calendar_token = token and char_length(token) >= 24 and v.status = 'yes' and v.starts_at > now() - interval '30 days';
$$;
revoke all on function public.calendar_feed(text) from public;
grant execute on function public.calendar_feed(text) to anon, authenticated, service_role;

-- The pro's public history and passport call such a job by its name too, not "Job by agreement". (A new column: made again.)
drop function if exists public.pro_jobs(uuid, integer);
create function public.pro_jobs(p uuid, lim integer default 40)
returns table (id uuid, day date, service_id text, rating numeric, review text, author text, before_urls text[], after_urls text[], job text)
language sql stable security definer set search_path = public as $$
  select b.id, (coalesce(b.starts_at, b.created_at) at time zone 'America/Los_Angeles')::date, b.service_id,
    round(public.review_score(r), 1), left(r.body, 500), r.author_name,
    array(select ph.url from public.pro_photos ph where ph.booking_id = b.id and ph.kind = 'before' and ph.public and not ph.client_hidden order by ph.created_at),
    array(select ph.url from public.pro_photos ph where ph.booking_id = b.id and ph.kind = 'after' and ph.public and not ph.client_hidden order by ph.created_at),
    coalesce(nullif(btrim(ref.title), ''), b.own_job)
  from public.bookings b
  left join public.reviews r on r.booking_id = b.id and r.publish_at <= now() and not r.hidden
  left join public.pro_photos ref on ref.id = b.ref_photo_id
  where b.pro_id = p and b.status = 'done' and exists (select 1 from public.pros x where x.id = p and x.status in ('verified', 'pending'))
  order by 2 desc limit least(greatest(lim, 1), 100);
$$;
revoke all on function public.pro_jobs(uuid, integer) from public;
grant execute on function public.pro_jobs(uuid, integer) to anon, authenticated, service_role;

create or replace function public.pro_passport(p uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when not exists (select 1 from public.pros x where x.id = p and x.status in ('verified', 'pending') and x.is_demo is not true) then null else jsonb_build_object(
    'jobs', (select count(*) from public.bookings b where b.pro_id = p and b.status = 'done'),
    'first_day', (select min((coalesce(b.done_at, b.starts_at, b.created_at) at time zone 'America/Los_Angeles')::date) from public.bookings b where b.pro_id = p and b.status = 'done'),
    'last_day', (select max((coalesce(b.done_at, b.starts_at, b.created_at) at time zone 'America/Los_Angeles')::date) from public.bookings b where b.pro_id = p and b.status = 'done'),
    'repeat_clients', (select count(*) from (select b.client_id from public.bookings b where b.pro_id = p and b.status = 'done' group by b.client_id having count(*) > 1) t),
    'clients', (select count(distinct b.client_id) from public.bookings b where b.pro_id = p and b.status = 'done'),
    'by_service', coalesce((select jsonb_agg(jsonb_build_object('service_id', t.service_id, 'job', t.job, 'n', t.n) order by t.n desc, t.service_id, t.job)
      from (select b.service_id, case when b.service_id is null then coalesce(nullif(btrim(ref.title), ''), b.own_job) end job, count(*) n
            from public.bookings b left join public.pro_photos ref on ref.id = b.ref_photo_id where b.pro_id = p and b.status = 'done' group by 1, 2) t), '[]'::jsonb),
    'reviews', (select count(*) from public.reviews r where r.pro_id = p and r.publish_at <= now() and not r.hidden),
    'skills', (select jsonb_build_object(
        'punctuality', round(avg(r.punctuality), 1), 'workmanship', round(avg(r.workmanship), 1), 'cleanliness', round(avg(r.cleanliness), 1),
        'communication', round(avg(r.communication), 1), 'pricing', round(avg(r.pricing), 1))
      from public.reviews r where r.pro_id = p and r.publish_at <= now() and not r.hidden),
    'colleagues', (select count(*) from public.pro_contacts c where c.colleague_id = p),
    'warranty_jobs', (select count(*) from public.bookings b where b.pro_id = p and b.status = 'done' and coalesce(b.warranty_days, 0) > 0),
    'outside', (select count(*) from public.outside_reviews o where o.pro_id = p and not o.hidden)
  ) end;
$function$;
