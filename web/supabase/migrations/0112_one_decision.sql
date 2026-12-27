-- 0112: the administrator decides once, by what stood on the page (after the second review, part F).
-- Two windows, or a page left open, could undo a decision: a license confirmed in one and stopped in the other, an approval over a
-- refusal, a review hidden for words its writer had already corrected. Every decision is one step here now: it takes the row, looks
-- whether the question is still the one of the page, and changes the page, the jobs, the note and the journal together or not at all.
-- (After part H: also about the name and the photo an ID was compared with, a newer request to look again, the reports that came since
-- and a removed record; and the ID mark goes off by itself when the name or the photo is another one.)
-- (After part M: a license is confirmed for the name on the card, a decision is about the card as it stood, an answer to one reporter is read
-- by that one alone, and the administrator says yes to the number of licenses that leave the list.)
-- The CSLB list is replaced as a whole: a license that left the list leaves the site's copy too.

-- 1. A page that was closed always has a way back ------------------------------------------------------------------------------
-- refuse_check (0103) writes the reason. A page closed by any other way (the old site in the minutes of a release, a hand in the
-- database) had none: the person saw no reason and could ask nobody to look again.
create or replace function public.refusal_made() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'pros' then insert into public.refusals (pro_id, reason) values (new.id, 'please contact support') on conflict do nothing;
  else insert into public.refusals (company_id, reason) values (new.id, 'please contact support') on conflict do nothing; end if;
  return null;
end;
$$;
revoke all on function public.refusal_made() from public, anon, authenticated;
drop trigger if exists pros_refusal_made on public.pros;
create trigger pros_refusal_made after update of status on public.pros for each row when (new.status = 'suspended' and old.status is distinct from new.status) execute function public.refusal_made();
drop trigger if exists companies_refusal_made on public.companies;
create trigger companies_refusal_made after update of status on public.companies for each row when (new.status = 'suspended' and old.status is distinct from new.status) execute function public.refusal_made();
insert into public.refusals (pro_id, reason) select p.id, 'please contact support' from public.pros p where p.status = 'suspended' on conflict do nothing;
insert into public.refusals (company_id, reason) select c.id, 'please contact support' from public.companies c where c.status = 'suspended' on conflict do nothing;

-- "Once a day" counts from the request, also when it was answered with another refusal in the same hour.
alter table public.refusals add column if not exists asked_at timestamptz;
update public.refusals set asked_at = again_at where asked_at is null and again_at is not null;
create or replace function public.ask_check(p_kind text, who uuid, words text, number text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(coalesce(words, '')), 500); x public.refusals; num text := regexp_replace(coalesce(number, ''), '\D', '', 'g');
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  -- the page is held first, then its refusal: the order of the administrator's decisions
  if p_kind = 'pro' then
    perform 1 from public.pros p where p.id = who and who = auth.uid() and p.status = 'suspended' for no key update;
    if found then select r.* into x from public.refusals r where r.pro_id = who for update; end if;
  else
    perform 1 from public.companies c where c.id = who and c.owner_id = auth.uid() and c.status = 'suspended' for no key update;
    if found then select r.* into x from public.refusals r where r.company_id = who for update; end if;
  end if;
  if x.id is null then raise exception 'check: nothing to ask'; end if;
  if x.asked_at > now() - interval '1 day' then raise exception 'check: asked already'; end if;
  if char_length(t) < 5 then raise exception 'check: say what you corrected'; end if;
  if num <> '' and num !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
  if p_kind = 'pro' then
    if num <> '' and num is distinct from (select p.license_no from public.pros p where p.id = who) then perform public.submit_license(num); end if;
  else
    update public.companies set license_no = case when num <> '' then num else license_no end, status = 'pending' where id = who;
  end if;
  update public.refusals set again_at = now(), asked_at = now(), again_words = t where id = x.id;
  perform public.note_admins(case when p_kind = 'pro' then 'A pro who was not approved asks for another check.' else 'A company that was not approved asks for another check.' end,
    case when p_kind = 'pro' then '/admin#refused' else '/admin#companies' end);
end;
$$;

-- 2. The license of a pro ------------------------------------------------------------------------------------------------------
-- The jobs that need a license: opened when a license covers the pro (an own one or that of a checked company), closed without one.
create or replace function public.license_jobs(who uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.pro_license_no(who) is not null then
    update public.pro_services set active = true, needs_approval = false where pro_id = who and needs_approval;
    update public.pro_custom_services set needs_approval = false where pro_id = who and needs_approval;
  else
    update public.pro_custom_services set needs_approval = true where pro_id = who and not needs_approval and (price >= 1000 or public.permit_name(name));
    update public.pro_services ps set active = false, needs_approval = false from public.services s
     where ps.pro_id = who and s.id = ps.service_id
       and (ps.needs_approval or (ps.active and (s.needs_permit or coalesce(nullif(ps.price, 0), (s.price_low + s.price_high) / 2) >= 1000)));
  end if;
end;
$$;
revoke all on function public.license_jobs(uuid) from public, anon, authenticated;

-- A number that was not confirmed is taken off. The jobs go first: without a number the database takes no change of a big own job.
create or replace function public.license_off(who uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.pros set license_status = 'none', license_checked_at = now() where id = who;
  perform public.license_jobs(who);
  update public.pros set license_no = null where id = who;
end;
$$;
revoke all on function public.license_off(uuid) from public, anon, authenticated;

-- The checked company whose license covers this pro's work, when the own one does not (any more): their jobs stay open.
create or replace function public.license_from(who uuid) returns text
language sql stable security definer set search_path = public as $$
  select c.name from public.pros p join public.companies c on c.id = p.company_id
   where p.id = who and p.license_status is distinct from 'verified' and public.pro_license_no(p.id) is not null;
$$;
revoke all on function public.license_from(uuid) from public, anon, authenticated;

-- A name with other capital letters, spaces or signs is the same name.
create or replace function public.same_name(a text, b text) returns boolean
language sql immutable set search_path = public as $$
  select translate(lower(coalesce(a, '')), x.signs, '') = translate(lower(coalesce(b, '')), x.signs, '')
    from (select E' \t\n\r\u00a0.,:;!?()[]{}<>"''`~@#%^&*+=_/|\\-’‘ʼ“”«»‐‑‒–—―−·•…' as signs) x;
$$;
revoke all on function public.same_name(text, text) from public, anon, authenticated;

-- "Licenses to check": the administrator looked at this number on the CSLB site and compared the name there with the one on the card (`nm`;
-- null: the card does not say). Null: the number does not wait any more (decided in another window, the page was stopped), or the pro has sent
-- another one. `said`: 'done'; 'renamed': the pro has another name now, and nothing is changed; 'covered': the number is taken off, and the license of
-- their company covers the jobs. `clients`: the visits agreed under the license of before that need one, whose clients were told; `helpers`: the
-- colleagues whose invites are closed.
-- The other checked pages with this license number (01045872 and 1045872 are one license): a pro whose number was confirmed, or a company. One license
-- belongs to one business. A technician with the number of their own company is no second page: that license covers them. The card names these pages
-- (twinsOf in app/admin/data.ts, the same rule), and whoever confirms the number says which ones they have read (`twins`).
create or replace function public.license_twins(p_kind text, who uuid, num text) returns setof uuid
language sql stable security definer set search_path = public as $$
  with x as (select ltrim(btrim(coalesce(num, '')), '0') as no, case when p_kind = 'company' then who else (select p.company_id from public.pros p where p.id = who) end as home),
       k as (select x.no, x.home, p_kind = 'company' or exists (select 1 from public.companies c where c.id = x.home and c.status = 'verified' and ltrim(c.license_no, '0') = x.no) as covers from x)
  select p.id from public.pros p, k where k.no <> '' and ltrim(p.license_no, '0') = k.no and p.status = 'verified' and p.license_status = 'verified' and not p.is_demo and p.id <> who
     and not (k.covers and k.home is not null and p.company_id is not distinct from k.home)
  union all
  select c.id from public.companies c, k where k.no <> '' and ltrim(c.license_no, '0') = k.no and c.status = 'verified' and c.id is distinct from k.home;
$$;
revoke all on function public.license_twins(text, uuid, text) from public, anon, authenticated;
-- Two cards with one number are decided one after the other, so the second one sees what the first has done. True: another checked page has this number
-- now that the card did not name (`twins` null: the card does not say; then nothing is asked).
create or replace function public.license_taken(p_kind text, who uuid, num text, twins uuid[]) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('nf_license:' || ltrim(btrim(coalesce(num, '')), '0'), 0));
  return twins is not null and exists (select 1 from public.license_twins(p_kind, who, num) y where y <> all (twins));
end;
$$;
revoke all on function public.license_taken(text, uuid, text, uuid[]) from public, anon, authenticated;

-- (`said` 'twin': another checked page got this number after the card was drawn: nothing is changed, and the card names that page now)
drop function if exists public.license_answer(uuid, text, boolean);
drop function if exists public.license_answer(uuid, text, boolean, text);
create or replace function public.license_answer(who uuid, num text, ok boolean, nm text default null, twins uuid[] default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.pros; co text; helpers int; visits int;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select * into p from public.pros where id = who for no key update;
  if p.id is null or p.license_no is distinct from num or p.license_status is distinct from 'pending' or p.status <> 'verified' then return null; end if;
  if nm is not null and not public.same_name(nm, p.display_name) then return '{"said": "renamed"}'; end if;
  if ok then
    if num !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
    if public.license_taken('pro', who, num, twins) then return '{"said": "twin"}'; end if;
    update public.pros set license_status = 'verified', license_checked_at = now() where id = who;
    perform public.license_jobs(who);
    perform public.notify(who, 'Your CSLB license is confirmed. Jobs that need a license are open to you now.', '/account/profile#license');
  else
    perform public.license_off(who); co := public.license_from(who);
    -- (a confirmed license stood there before this number: visits that need one, and colleagues who promised to come, were agreed under it)
    helpers := public.invites_need_license(who); visits := public.license_visits_told(who, p.display_name);
    perform public.notify(who, case when co is not null then format('We could not confirm your CSLB license number, so it was removed. The license of %s still covers your jobs.', co)
      else 'We could not confirm your CSLB license number, so it was removed. For now you take jobs under $1,000 without a permit.'
        || case when p.company_id is null and p.trade <> 'handyman' then ' Check the number and send it again in your account.' else '' end /* (a technician and a handyman have no field for a number) */ end
      || public.license_tail(visits, helpers), '/account/profile#license');
  end if;
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), case when ok then 'License confirmed' else 'License not confirmed, number removed' end, left(p.display_name, 200), num);
  return jsonb_strip_nulls(jsonb_build_object('said', case when co is null then 'done' else 'covered' end, 'clients', nullif(visits, 0), 'helpers', nullif(helpers, 0)));
end;
$$;
revoke all on function public.license_answer(uuid, text, boolean, text, uuid[]) from public, anon;
grant execute on function public.license_answer(uuid, text, boolean, text, uuid[]) to authenticated;

-- The open visits of a pro that need a contractor license and have no other one than the pro's own (a visit of a checked company is done under the
-- license of that company). One under way is brought to its end.
create or replace function public.own_license_visits(who uuid) returns setof public.bookings
language sql stable security definer set search_path = public as $$
  select b.* from public.bookings b
   where b.pro_id = who and b.status in ('needs_time', 'requested', 'confirmed', 'on_the_way') and not public.visit_day_passed(public.visit_last_day(b.starts_at, b.hours))
     and (b.company_id is null or public.company_license_no(b.company_id) is null) and public.booking_job_needs_license(who, b);
$$;
revoke all on function public.own_license_visits(uuid) from public, anon, authenticated;

-- Their clients read that the pro cannot come for now, and why. How many were told.
create or replace function public.license_visits_told(who uuid, nm text) returns int
language plpgsql security definer set search_path = public as $$
declare b public.bookings; n int := 0;
begin
  for b in select * from public.own_license_visits(who) x order by x.id loop
    perform public.notify(b.client_id, case when b.starts_at is null then format('%s cannot do your job for now: it needs a contractor license, and this pro has no confirmed one now. Ask them about it, or pick another pro.', nm)
      else format('%s cannot come on %s for now: the job needs a contractor license, and this pro has no confirmed one now. Ask them about it, or pick another pro.', nm, public.pacific_stamp(b.starts_at)) end, '/orders/' || b.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.license_visits_told(uuid, text) from public, anon, authenticated;
-- What the pro reads of both after the decision itself: their clients were told, and the colleagues they had invited do not come (invites_need_license, 0111).
create or replace function public.license_tail(visits int, helpers int) returns text
language sql immutable set search_path = public as $$
  select case when visits > 0 then format(' Your own open visits that need this license: %s. They cannot start now, and their clients know.', visits) else '' end
      || case when helpers > 0 then format(' Invites to colleagues closed: %s. Without an active contractor license nobody may work for you.', helpers) else '' end;
$$;
revoke all on function public.license_tail(int, int) from public, anon, authenticated;
-- What goes with a pro's own license number, for the administrator's question before it is taken away ("Do not confirm", "It ended"): their open visits
-- that need it, and the invites to colleagues that stand on it alone (invites_need_license, 0111).
create or replace function public.license_needs(ids uuid[]) returns table (id uuid, visits int, invites int)
language sql stable security definer set search_path = public as $$
  select i.x, (select count(*)::int from public.own_license_visits(i.x)),
         (select count(*)::int from public.job_invites v where v.from_id = i.x and v.status in ('asked', 'yes') and v.starts_at > now() and not public.invite_licensed(v, i.x))
    from (select distinct unnest(ids) as x) i where public.is_admin();
$$;
revoke all on function public.license_needs(uuid[]) from public, anon;
grant execute on function public.license_needs(uuid[]) to authenticated, service_role;

-- An open visit that needs a contractor license while there is none for it now: its client, its pro and the office read it on the visit. It stood there as
-- "Visit scheduled" until the day came, the site did not let the pro set off, and the client waited at home.
create or replace function public.license_missing(b_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b where b.id = b_id and b.pro_id is not null and b.status in ('needs_time', 'requested', 'confirmed', 'on_the_way')
    and public.is_booking_party(b_id) and public.booking_job_needs_license(b.pro_id, b) and not public.job_licensed(b.pro_id, b));
$$;
revoke all on function public.license_missing(uuid) from public, anon;
grant execute on function public.license_missing(uuid) to authenticated;

-- "Licenses that ended": the card must still stand in that list. "Still active" pressed in another window took it out.
-- {"company": name}: the license of that company still covers the pro, so no job was closed. {"clients": n}: so many open visits need the license that
-- ended, and their clients were told. (The visits stay: the pro may send an active number, and the client may ask or pick somebody else.)
create or replace function public.license_decide(p_kind text, who uuid, num text, gone boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare nm text; co text; n int; helpers int;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_kind = 'pro' then
    select display_name into nm from public.pros where id = who and license_no = num and license_status = 'verified' for no key update;
  else
    select name into nm from public.companies where id = who and license_no = num and status = 'verified' for no key update;
  end if;
  if nm is null or not exists (select 1 from public.lapsed_licenses() l where l.kind = p_kind and l.id = who and l.license_no = num) then raise exception 'license changed: look at it again'; end if;
  if not gone then
    if p_kind = 'pro' then update public.pros set license_checked_at = now() where id = who; else update public.companies set license_checked_at = now() where id = who; end if;
    insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'License still active', left(nm, 200), num);
    return '{}';
  end if;
  if p_kind = 'company' then return public.refuse_check('company', who, format('the CSLB license #%s is not active in the official list', num)); end if;
  update public.pros set license_status = 'expired', license_checked_at = now() where id = who;
  -- a checked company's license may still cover this pro
  if public.pro_license_no(who) is null then
    update public.pro_services ps set active = false, needs_approval = true from public.services s
     where ps.pro_id = who and s.id = ps.service_id and ps.active and (s.needs_permit or coalesce(nullif(ps.price, 0), (s.price_low + s.price_high) / 2) >= 1000);
    update public.pro_custom_services set needs_approval = true where pro_id = who and (price >= 1000 or public.permit_name(name));
  end if;
  co := public.license_from(who);
  helpers := public.invites_need_license(who); n := public.license_visits_told(who, nm);
  perform public.notify(who, case when co is not null then format('Your CSLB license #%s is not active in the official list. The license of %s still covers your jobs.', num, co)
    else format('Your CSLB license #%s is not active in the official list. Jobs of $1,000 or more and jobs with a permit are closed until you send an active number.', num) end || public.license_tail(n, helpers), '/account/profile#license');
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'License ended', left(nm, 200), num);
  return jsonb_strip_nulls(jsonb_build_object('company', co, 'clients', nullif(n, 0), 'helpers', nullif(helpers, 0))); -- company: whose license covers the jobs, they stay open
end;
$$;

-- 3. The check of a new page, or of one that was refused, in one step ----------------------------------------------------------
-- What stood on the card against what stands there now. `seen`: the state of the page; `refused`: when the refusal on the card was written;
-- `asked`: when the request to look again under it was sent, '' = none. (With `asked` an empty `refused` says that the card had no refusal;
-- what a card does not say at all, null, is not compared.) 'asked': a newer request under the same refusal: its words are read first.
-- 'before': decided in another window. Null: the question is still the one of the card.
create or replace function public.card_moved(seen text, stands text, refused timestamptz, asked text, x public.refusals) returns text
language sql stable set search_path = public as $$
  select case when asked is not null and refused is not null and x.at is not distinct from refused and x.again_at is distinct from nullif(asked, '')::timestamptz then 'asked'
    when seen is not null and stands is distinct from seen then 'before'
    when (asked is not null or refused is not null) and x.at is distinct from refused then 'before' end;
$$;
revoke all on function public.card_moved(text, text, timestamptz, text, public.refusals) from public, anon, authenticated;

-- The pictures clients see of a pro, as one text: the small one of the lists and the cut-out one of the page.
create or replace function public.pro_face(photo text, figure text) returns text
language sql immutable set search_path = public as $$ select btrim(coalesce(photo, '') || ' ' || coalesce(figure, '')) $$;
revoke all on function public.pro_face(text, text) from public, anon, authenticated;

-- Pictures an ID can be compared with: at least one, and all of them files of the pro's own (own_photo, 0109). The pages show no other.
create or replace function public.face_seen(photo text, figure text, who uuid) returns boolean
language sql immutable set search_path = public as $$
  select public.pro_face(photo, figure) <> '' and public.own_photo(photo, who) and public.own_photo(figure, who);
$$;
revoke all on function public.face_seen(text, text, uuid) from public, anon, authenticated;

-- What a decision is about, as one short mark: everything the administrator reads on the card and on the page behind it, the prices and the
-- conditions, the jobs and the photos themselves with what is written beside them, not only how many there are. (Not in it: what changes by
-- itself, such as counters and "online now", the working hours and the colors.) And what the license list says about the number, asked at this moment: a new
-- list may say "suspended" while the card still reads "active", and a license ends by itself at midnight. (Without the date of the list: the same answer from a newer list is the same card.)
-- A refusal written for a wrong photo or number does not close a page that was corrected meanwhile (refuse_check), and nothing is approved that
-- nobody has looked at (approve_check). Only for the administrator, whose pages ask for it together with the card (a column "card" of the row:
-- PostgREST reads such a function like one).
create or replace function public.pro_card(p public.pros) returns text
language sql stable security definer set search_path = public as $$
  select case when public.is_admin() then md5(jsonb_build_array(p.display_name, p.business_name, p.trade, p.custom_trade, p.company_id, p.license_no, p.photo_url, p.figure_url, p.area, p.bio, p.years_exp,
    p.experience, p.skills, p.languages, p.insurance_claimed, p.service_polygon, p.base_lat, p.base_lng, p.service_radius_mi, p.tiers, p.trip_fee, p.min_job, p.urgent_ok, p.urgent_fee, p.public_phone,
    p.license_auto - 'checked_at' - 'list_date', public.cslb_check(p.license_no, p.trade) - 'checked_at' - 'list_date',
    (select jsonb_agg(jsonb_build_array(s.service_id, s.price, s.active) order by s.service_id) from public.pro_services s where s.pro_id = p.id),
    (select jsonb_agg(jsonb_build_array(s.name, s.price, s.category) order by s.name) from public.pro_custom_services s where s.pro_id = p.id),
    (select jsonb_agg(jsonb_build_array(f.id, f.url, f.title, f.caption, f.price, f.city, f.service_id, f.done_month, f.duration, f.warranty, f.permit, f.materials) order by f.id)
       from public.pro_photos f where f.pro_id = p.id and (f.kind = 'portfolio' or f.public)))::text) end;
$$;
revoke all on function public.pro_card(public.pros) from public, anon;
grant execute on function public.pro_card(public.pros) to authenticated;
create or replace function public.company_card(c public.companies) returns text
language sql stable security definer set search_path = public as $$
  select case when public.is_admin() then md5(jsonb_build_array(c.name, c.trade, c.city, c.license_no, c.logo_url, c.about, c.owner_id, c.since_year, c.warranty_months,
    public.cslb_check(c.license_no, c.trade) - 'checked_at' - 'list_date')::text) end;
$$;
revoke all on function public.company_card(public.companies) from public, anon;
grant execute on function public.company_card(public.companies) to authenticated;

-- Who runs the office of a company: its owner and its managers.
create or replace function public.office_people(cid uuid) returns table (id uuid)
language sql stable security definer set search_path = public as $$
  select c.owner_id from public.companies c where c.id = cid and c.owner_id is not null union select m.profile_id from public.company_members m where m.company_id = cid and m.role in ('owner', 'manager');
$$;
revoke all on function public.office_people(uuid) from public, anon, authenticated;

-- How many open job invites close with a page, for the administrator's question before it and the line after it: those of a pro, to colleagues and from
-- them (invites_end, 0111); those of the owner and the managers of a company that stand on its license alone (invites_need_license, 0111).
create or replace function public.page_invites(ids uuid[]) returns table (id uuid, n int)
language sql stable security definer set search_path = public as $$
  select i.x, (select count(*)::int from public.job_invites v where v.status in ('asked', 'yes')
                 and ((v.over_at is null and v.starts_at + make_interval(hours => v.hours) > now() and i.x in (v.from_id, v.to_id))
                   or (v.starts_at > now() and v.from_id in (select o.id from public.office_people(i.x) o) and not public.invite_licensed(v, i.x))))
    from (select distinct unnest(ids) as x) i where public.is_admin();
$$;
revoke all on function public.page_invites(uuid[]) from public, anon;
grant execute on function public.page_invites(uuid[]) to authenticated, service_role;

-- `num`: the license number on the card ('' = none); `seen`, `refused`, `asked`: see card_moved; `nm`, `face`: the name and the pictures on
-- the card, which the ID was compared with (null: the card does not say).
-- 'before', 'asked': see there. 'changed': another number stands there now; 'face-changed': another name or photo; 'renamed': the company has
-- another name, and the license was compared with the old one; 'card-changed': something else on the page is another one than when the card was
-- drawn (`card`: its mark, pro_card, company_card); 'twin': another checked page has this license number now, and the card did not name it (`twins`:
-- the pages it named, license_twins). Then nothing is changed.
-- 'approved-no': the pro works, but the number was not confirmed and is taken off; 'approved-covered': the same, and the license of
-- their company covers the jobs.
drop function if exists public.approve_check(text, uuid, text, text, timestamptz, boolean, boolean, text);
drop function if exists public.approve_check(text, uuid, text, text, timestamptz, boolean, boolean, text, text, text, text);
drop function if exists public.approve_check(text, uuid, text, text, timestamptz, boolean, boolean, text, text, text, text, text);
create or replace function public.approve_check(p_kind text, who uuid, num text, seen text default null, refused timestamptz default null,
  lic_ok boolean default false, id_ok boolean default false, ins text default null, asked text default null, nm text default null, face text default null, card text default null, twins uuid[] default null) returns text
language plpgsql security definer set search_path = public as $$
declare n text := btrim(coalesce(num, '')); p public.pros; c public.companies; x public.refusals; moved text; ok boolean := coalesce(lic_ok, false) and btrim(coalesce(num, '')) <> ''; bad boolean; co text; hello text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if ins is not null and ins not in ('liability', 'workers_comp', 'both') then raise exception 'insurance: pick the kind'; end if;
  if p_kind = 'pro' then
    select * into p from public.pros where id = who for no key update;
    if p.id is null then raise exception 'check: not found'; end if;
    select r.* into x from public.refusals r where r.pro_id = who;
    moved := public.card_moved(seen, p.status, refused, asked, x);
    if moved is not null or p.status = 'verified' then return coalesce(moved, 'before'); end if;
    if coalesce(p.license_no, '') <> n then return 'changed'; end if;
    if (nm is not null and not public.same_name(nm, p.display_name)) or (face is not null and face <> public.pro_face(p.photo_url, p.figure_url)) then return 'face-changed'; end if;
    if card is not null and card is distinct from public.pro_card(p) then return 'card-changed'; end if;
    if id_ok and not public.face_seen(p.photo_url, p.figure_url, who) then raise exception 'id: no photo'; end if; -- nothing the ID could be compared with
    if ok and n !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
    if ok and public.license_taken('pro', who, n, twins) then return 'twin'; end if;
    bad := n <> '' and not ok;
    update public.pros set status = 'verified', license_status = case when ok then 'verified' else 'none' end, license_checked_at = now(),
      id_verified = coalesce(id_ok, false), insured = ins is not null, insurance_kind = ins where id = who;
    if bad then perform public.license_off(who); co := public.license_from(who); elsif public.pro_license_no(who) is not null then perform public.license_jobs(who); end if;
    -- (a page that was closed is open again: that comes first, also when the number was not confirmed)
    hello := case when p.status = 'suspended' then 'We checked your page again: it is open, and clients can ask you for visits.' else 'We checked your profile.' end;
    perform public.notify(who, case
        when co is not null then hello || format(' We could not confirm your CSLB license number, so it was removed. The license of %s still covers your jobs.', co)
        when bad then hello || ' We could not confirm your CSLB license number, so it was removed. For now you take jobs under $1,000 without a permit.'
          || case when p.company_id is null and p.trade <> 'handyman' then ' Check the number and send it again in your account.' else '' end
        when p.status = 'suspended' then hello
        else 'We checked your profile: the “not checked yet” label is gone from your page.' end, case when bad then '/account/profile#license' else '/pro' end);
    -- (the office gives visits only to technicians who are checked, and it was waiting for this without a word)
    perform public.notify(o.id, format('NovaFides checked %s: the office can give them visits now.', p.display_name), '/business/team')
      from public.companies k, public.office_people(k.id) o where k.id = p.company_id and k.status = 'verified' and o.id <> who;
    insert into public.admin_log (admin_id, action, target) values (auth.uid(), case when bad then 'Pro approved, license not confirmed' else 'Pro approved' end, left(p.display_name, 200));
    return case when co is not null then 'approved-covered' when bad then 'approved-no' else 'approved' end;
  elsif p_kind = 'company' then
    select * into c from public.companies where id = who for no key update;
    if c.id is null then raise exception 'check: not found'; end if;
    select r.* into x from public.refusals r where r.company_id = who;
    moved := public.card_moved(seen, c.status, refused, asked, x);
    if moved is not null or c.status = 'verified' then return coalesce(moved, 'before'); end if;
    if coalesce(c.license_no, '') <> n then return 'changed'; end if;
    if nm is not null and not public.same_name(nm, c.name) then return 'renamed'; end if;
    if card is not null and card is distinct from public.company_card(c) then return 'card-changed'; end if;
    if n !~ '^[0-9]{5,8}$' then raise exception 'license format: 5 to 8 digits'; end if;
    if public.license_taken('company', who, n, twins) then return 'twin'; end if;
    update public.companies set status = 'verified' where id = who;
    -- its license covers its technicians: the jobs that waited for it are open
    perform public.license_jobs(t.id) from public.pros t where t.company_id = who;
    perform public.notify(o.id, 'Your company is verified and now public on NovaFides.', '/business') from public.office_people(who) o;
    insert into public.admin_log (admin_id, action, target) values (auth.uid(), 'Company approved', left(c.name, 200));
    return 'approved';
  end if;
  raise exception 'check: not found';
end;
$$;
revoke all on function public.approve_check(text, uuid, text, text, timestamptz, boolean, boolean, text, text, text, text, text, uuid[]) from public, anon;
grant execute on function public.approve_check(text, uuid, text, text, timestamptz, boolean, boolean, text, text, text, text, text, uuid[]) to authenticated;

-- (last text: 0109) "Do not approve", "Refuse again" and "Stop this page", by what stood on the card like an approval. `card`: the mark of
-- the card (pro_card, company_card). Another one now: the page was corrected while the reason was written, and its visits are not cancelled for
-- something that is in order. (Null: the reason is not about the card, or the administrator has read the new one and presses again.)
-- The managers of a company hear it like its owner: they plan the visits that were closed. And a technician whose visits went back to the office does not
-- read that they are closed.
drop function if exists public.refuse_check(text, uuid, text);
drop function if exists public.refuse_check(text, uuid, text, text);
drop function if exists public.refuse_check(text, uuid, text, text, timestamptz, text);
create or replace function public.refuse_check(p_kind text, who uuid, why text, seen text default null, refused timestamptz default null, asked text default null, card text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t text := rtrim(btrim(coalesce(why, '')), '. '); was text; nm text; r jsonb; tail text; shut boolean; went boolean; x public.refusals; moved text; now_card text; u record; h int; helpers int := 0; good boolean := false;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if char_length(t) < 3 then raise exception 'refusal: say why'; end if;
  t := left(t, 500);
  if p_kind = 'pro' then
    select p.status, p.display_name, public.pro_card(p) into was, nm, now_card from public.pros p where p.id = who for no key update;
    select y.* into x from public.refusals y where y.pro_id = who;
  elsif p_kind = 'company' then
    select c.status, c.name, public.company_card(c) into was, nm, now_card from public.companies c where c.id = who for no key update;
    select y.* into x from public.refusals y where y.company_id = who;
  end if;
  if was is null then raise exception 'refusal: not found'; end if;
  moved := public.card_moved(seen, was, refused, asked, x);
  if moved = 'asked' then raise exception 'refusal: asked again'; elsif moved is not null then raise exception 'refusal: decided meanwhile'; end if;
  if card is not null and card is distinct from now_card then raise exception 'refusal: card changed'; end if;
  if p_kind = 'pro' then
    select coalesce(max(y.n), 0) into helpers from public.page_invites(array[who]) y; -- (the page's status closes them: pros_invites_end)
    -- its visits first (stop_visits closes them below), then the invites to them, which the page's status closes by itself: a visit that is being moved
    -- holds its row and then its invites, and in the other order the two waited for each other
    perform 1 from public.bookings b where (b.pro_id = who or b.swap_proposed_pro = who) and b.status not in ('done', 'cancelled') order by b.id for update;
    update public.pros set status = 'suspended', online_until = null where id = who;
    insert into public.refusals (pro_id, reason) values (who, t) on conflict (pro_id) do update set reason = excluded.reason, at = now(), again_at = null, again_words = null;
    r := public.stop_visits(who, null);
  else
    update public.companies set status = 'suspended' where id = who;
    insert into public.refusals (company_id, reason) values (who, t) on conflict (company_id) do update set reason = excluded.reason, at = now(), again_at = null, again_words = null;
    r := public.stop_visits(null, who);
  end if;
  shut := (r ->> 'closed')::int > 0; went := (r ->> 'back')::int > 0;
  -- (the license of the company may be in order: then it is the page that was stopped, and nobody reads that a license is missing)
  if p_kind = 'company' then
    good := coalesce((select k.no ~ '^[0-9]{5,8}$' and not public.license_ended(k.no) from (select regexp_replace(coalesce(c.license_no, ''), '\s', '', 'g') as no from public.companies c where c.id = who) k), false);
  end if;
  tail := case when shut and went then ' Your open visits are closed or went back to your office, and their clients know.' when went then ' Your open visits went back to your office.'
    when shut then ' Your open visits are closed and their clients know.' else '' end;
  for u in select who as id where p_kind = 'pro' union all select o.id from public.office_people(who) o where p_kind = 'company' loop
    -- the owner and the managers had invited colleagues under the license of the company
    h := 0; if p_kind = 'company' then h := public.invites_need_license(u.id, case when good then 'company' else 'license' end); helpers := helpers + h; end if;
    perform public.notify(u.id,
      case when p_kind = 'pro' and was = 'verified' then format('NovaFides stopped your page: %s.', t)
           -- (it was refused or stopped before, `x`: "was not approved" is the word for a new page; a company that asks for another check waits as "pending")
           when p_kind = 'pro' and x.id is not null then format('NovaFides looked again, and your page stays closed: %s.', t)
           when p_kind = 'pro' then format('Your profile was not approved: %s.', t)
           when was = 'verified' then format('NovaFides stopped the page of your company: %s.', t)
           when x.id is not null then format('NovaFides looked again, and the page of your company stays closed: %s.', t)
           else format('Your company was not approved: %s.', t) end || tail || case when good and h > 0 then format(' Invites to colleagues closed: %s.', h) else public.license_tail(0, h) end,
      case when p_kind = 'pro' then '/pro' else '/business' end);
  end loop;
  if helpers > 0 then r := r || jsonb_build_object('helpers', helpers); end if;
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(),
    case when p_kind = 'pro' then case when was = 'verified' then 'Pro stopped' else 'Pro not approved' end
         else case when was = 'verified' then 'Company stopped' else 'Company not approved' end end, left(nm, 200), t);
  return r;
end;
$$;
revoke all on function public.refuse_check(text, uuid, text, text, timestamptz, text, text) from public, anon;
grant execute on function public.refuse_check(text, uuid, text, text, timestamptz, text, text) to authenticated, service_role;

-- 4. Reviews -------------------------------------------------------------------------------------------------------------------
-- `edited`: whether the writer's one correction stood on the page (reviews.updated_once). False: decided already, nothing is changed.
-- The line of the journal belongs to the decision, as with every other one: the site wrote it afterwards, and when the answer to the decision was lost, a
-- review was hidden and the journal said nothing about it.
create or replace function public.review_journal(rv public.reviews, act text, words text) returns void
language sql security definer set search_path = public as $$
  insert into public.admin_log (admin_id, action, target, note)
    values (auth.uid(), act, left(concat_ws(' → ', nullif(rv.author_name, ''), (select nullif(p.display_name, '') from public.pros p where p.id = rv.pro_id)), 200), nullif(left(btrim(coalesce(words, '')), 500), ''));
$$;
revoke all on function public.review_journal(public.reviews, text, text) from public, anon, authenticated;
drop function if exists public.admin_review_hide(uuid, bigint, text, text);
create or replace function public.admin_review_hide(rid uuid, report bigint default null, why text default null, words text default null, edited boolean default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare rv public.reviews; q public.review_reports; x record; t text := nullif(left(btrim(coalesce(words, '')), 500), ''); reason text; nm text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  reason := coalesce(why, (select r.reason from public.review_reports r where r.id = report and r.review_id = rid));
  if reason is null or reason not in ('not_a_customer', 'extortion', 'abuse', 'personal_data', 'competitor', 'other') then raise exception 'review: pick a reason'; end if;
  select * into rv from public.reviews where id = rid for update;
  if rv.id is null then raise exception 'no such review'; end if;
  if report is not null then
    select * into q from public.review_reports r where r.id = report and r.review_id = rid for update;
    if q.id is null or q.status <> 'open' then return false; end if; -- answered in another window
  elsif rv.hidden or not rv.needs_review then return false; -- the list of odd patterns: decided in another window
  end if;
  if edited is not null and edited is distinct from coalesce(rv.updated_once, false) then raise exception 'review: changed since'; end if;
  update public.reviews set hidden = true, hidden_reason = reason, weight_by_admin = weight_by_admin or needs_review, needs_review = false where id = rid;
  -- "Your answer to {name}" is read by that one alone: it may say what they wrote to the team. The others who reported the review read the
  -- note. (And the words from the list of odd patterns are for the journal.)
  for x in update public.review_reports set status = 'upheld', answer = case when id = report then t end, decided_at = now() where review_id = rid and status = 'open' returning reporter_id loop
    perform public.notify(x.reporter_id, format('The review from %s that you reported is hidden now.', rv.author_name), public.review_place(rv, x.reporter_id));
  end loop;
  perform public.review_journal(rv, case when report is null then 'Flagged review hidden' else 'Review hidden after a report' end, t);
  if rv.hidden then return true; end if; -- hidden before: its writer knows
  nm := coalesce(public.public_name(rv.pro_id), 'the pro');
  perform public.notify(rv.client_id, format(case reason
      when 'not_a_customer' then 'Your review of %s is hidden: it is not about a real job with this pro.'
      when 'extortion' then 'Your review of %s is hidden: it was used to demand free work or money.'
      when 'abuse' then 'Your review of %s is hidden: it has insults or threats.'
      when 'personal_data' then 'Your review of %s is hidden: it shows private data.'
      when 'competitor' then 'Your review of %s is hidden: it comes from a competitor of this pro.'
      else 'Your review of %s is hidden: it breaks the rules of the site.' end, nm), '/orders/' || rv.booking_id || '#review');
  return true;
end;
$$;
revoke all on function public.admin_review_hide(uuid, bigint, text, text, boolean) from public, anon;
grant execute on function public.admin_review_hide(uuid, bigint, text, text, boolean) to authenticated;

-- (last text: 0103) A report about a review that breaks no rule: the review stays, by the words that stood on the page.
drop function if exists public.admin_review_keep(bigint, text);
create or replace function public.admin_review_keep(report bigint, words text default null, edited boolean default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare q public.review_reports; rv public.reviews;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  -- the review is held first, then its report, as in admin_review_hide
  select r.* into rv from public.reviews r where r.id = (select x.review_id from public.review_reports x where x.id = report) for update;
  select x.* into q from public.review_reports x where x.id = report for update;
  if rv.id is null or q.id is null or q.status <> 'open' then return false; end if; -- decided already in another tab
  if edited is not null and edited is distinct from coalesce(rv.updated_once, false) then raise exception 'review: changed since'; end if;
  update public.review_reports set status = 'rejected', answer = nullif(left(btrim(coalesce(words, '')), 500), ''), decided_at = now() where id = report;
  perform public.notify(q.reporter_id, format('We looked at the review from %s that you reported: it stays.', rv.author_name), public.review_place(rv, q.reporter_id));
  perform public.review_journal(rv, 'Review kept after a report', words);
  return true;
end;
$$;
revoke all on function public.admin_review_keep(bigint, text, boolean) from public, anon;
grant execute on function public.admin_review_keep(bigint, text, boolean) to authenticated;

drop function if exists public.admin_review_decide(uuid, text);
drop function if exists public.admin_review_decide(uuid, text, boolean);
create or replace function public.admin_review_decide(rid uuid, decision text, edited boolean default null, words text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare rv public.reviews;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if decision not in ('count', 'keep') then raise exception 'unknown decision'; end if;
  select * into rv from public.reviews where id = rid for update;
  if rv.id is null or rv.hidden or not rv.needs_review then return false; end if;
  if edited is not null and edited is distinct from coalesce(rv.updated_once, false) then raise exception 'review: changed since'; end if;
  if decision = 'count' then
    update public.reviews set weight = 1, weight_reason = 'admin', weight_by_admin = true, needs_review = false where id = rid;
  else
    update public.reviews set weight_by_admin = true, needs_review = false where id = rid;
  end if;
  perform public.review_journal(rv, case when decision = 'count' then 'Flagged review counted in full' else 'Flagged review kept with reduced weight' end, words);
  return true;
end;
$$;
revoke all on function public.admin_review_decide(uuid, text, boolean, text) from public, anon;
grant execute on function public.admin_review_decide(uuid, text, boolean, text) to authenticated;

-- 5. Who wrote what in the chat of a report ------------------------------------------------------------------------------------
-- The client talks with the office and with the technician of a company. The office's words stood under the technician's name.
-- `name`: the person who wrote (the administrator reads only the chats somebody reported).
drop function if exists public.admin_problem_chat(uuid);
create or replace function public.admin_problem_chat(p_id uuid)
returns table (at timestamptz, who text, body text, photo_url text, name text)
language plpgsql stable security definer set search_path = public as $$
declare b public.bookings;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select bk.* into b from public.problems pr join public.bookings bk on bk.id = pr.booking_id where pr.id = p_id;
  if b.id is null then return; end if;
  return query
    select m.created_at, case when m.auto then 'auto' when m.sender_id = b.client_id then 'client' when c.pro_id is not null and m.sender_id = c.pro_id then 'pro' when c.company_id is not null then 'office' else 'pro' end,
           m.body, m.photo_url, case when not m.auto then public.public_name(m.sender_id) end
      from public.messages m join public.conversations c on c.id = m.conversation_id
     where c.peer_id is null and c.client_id = b.client_id
       and (c.booking_id = b.id or (b.pro_id is not null and c.pro_id = b.pro_id) or (b.company_id is not null and c.company_id = b.company_id))
     order by m.created_at desc, m.id desc limit 300;
end;
$$;
revoke all on function public.admin_problem_chat(uuid) from public, anon;
grant execute on function public.admin_problem_chat(uuid) to authenticated;

-- (and how many messages the chat has: of 130 the newest 100 stand there, and its line said "The chat (100)")
drop function if exists public.admin_report_chat(bigint);
create or replace function public.admin_report_chat(r_id bigint)
returns table (at timestamptz, who text, body text, photo_url text, name text, of_all int)
language plpgsql stable security definer set search_path = public as $$
declare r public.user_reports; c public.conversations;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select * into r from public.user_reports where id = r_id and what = 'chat';
  select * into c from public.conversations where id = r.conversation_id;
  if c.id is null then return; end if;
  return query
    select m.created_at, case when m.auto then 'auto' when (m.sender_id = c.client_id) = (r.reporter_id = c.client_id) then 'reporter' else 'other' end, m.body, m.photo_url,
           case when m.auto then null when c.peer_id is not null then public.neighbor_name(m.sender_id) else public.public_name(m.sender_id) end, (count(*) over ())::int
      from public.messages m where m.conversation_id = c.id order by m.created_at desc, m.id desc limit 100;
end;
$$;
revoke all on function public.admin_report_chat(bigint) from public, anon;
grant execute on function public.admin_report_chat(bigint) to authenticated;

-- 6. The CSLB list ---------------------------------------------------------------------------------------------------------------
-- The file has only the licenses of today: one that was revoked or closed is simply not in the next file. The site kept its old row,
-- which said "active" until the old end date. Now each upload has a number, every row carries the number of the upload that brought it,
-- and the end of a whole upload takes out what the file did not have. An upload that broke off takes nothing out and is not named as
-- the list of the site; the rows it brought are true ones, only newer.
alter table public.cslb_imports add column if not exists done_at timestamptz; -- null: under way, or broken off
update public.cslb_imports set done_at = created_at where done_at is null and rows > 0;
alter table public.cslb_imports alter column done_at set default now();
alter table public.cslb_licenses add column if not exists import_id bigint;
drop policy if exists cslb_admin on public.cslb_licenses;
create policy cslb_admin on public.cslb_licenses for all using ((select public.is_admin()))
  with check ((select public.is_admin()) and (import_id is null or import_id = (select max(i.id) from public.cslb_imports i))); -- a second upload ends the first one

create or replace function public.cslb_start() returns bigint
language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_cslb', 0)); -- the end of one upload and the start of the next do not cross
  insert into public.cslb_imports (rows, done_at) values (0, null) returning id into n;
  return n;
end;
$$;
revoke all on function public.cslb_start() from public, anon;
grant execute on function public.cslb_start() to authenticated;

-- `sent`: how many lines the page sent. Refused, with nothing taken out, when lines got lost on the way or when the file has much less
-- than the last whole one (a list of one county, half a file). Otherwise nobody but the administrator can say that a file is whole: a
-- download that broke off right behind a line looks like a shorter list. So no license leaves the list before the administrator has read
-- how many would, and has said yes to that number (`sure`; null: not asked yet).
-- `kept`: the licenses of lines the page could not read (a wrong date): their old rows stay.
drop function if exists public.cslb_finish(bigint, int, date);
drop function if exists public.cslb_finish(bigint, int, date, text[], boolean);
create or replace function public.cslb_finish(imp bigint, sent int, dated date, kept text[] default null, sure int default null) returns jsonb
language plpgsql security definer set search_path = public set statement_timeout = '55s' as $$
declare n int; before int; gone int;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_cslb', 0));
  perform 1 from public.cslb_imports where id = imp and done_at is null for update;
  if not found or imp <> (select max(id) from public.cslb_imports) then raise exception 'list: another upload was started'; end if;
  select count(*) into n from public.cslb_licenses where import_id = imp;
  select i.rows into before from public.cslb_imports i where i.done_at is not null order by i.id desc limit 1;
  if n = 0 or n < sent * 0.98 then raise exception 'list: lines were lost'; end if; -- (a number that stands twice in the file is one row)
  if before > 10000 and n < before * 0.8 then raise exception 'list: % of %', n, before; end if;
  select count(*) into gone from public.cslb_licenses where import_id is distinct from imp and license_no <> all (coalesce(kept, '{}'));
  if gone > coalesce(sure, 0) then raise exception 'list asks: % leave, % come', gone, n; end if;
  delete from public.cslb_licenses where import_id is distinct from imp and license_no <> all (coalesce(kept, '{}'));
  get diagnostics gone = row_count;
  update public.cslb_imports set rows = n, data_date = dated, done_at = now() where id = imp;
  return jsonb_build_object('rows', n, 'gone', gone, 'pros', public.cslb_recheck_all());
end;
$$;
revoke all on function public.cslb_finish(bigint, int, date, text[], int) from public, anon;
grant execute on function public.cslb_finish(bigint, int, date, text[], int) to authenticated;

-- "Not in the list" says something only when a whole list was uploaded.
create or replace function public.lapsed_licenses()
returns table (kind text, id uuid, slug text, name text, license_no text, result text, found jsonb)
language sql stable security definer set search_path = public as $$
  select x.kind, x.id, x.slug, x.name, x.license_no, x.c ->> 'result', x.c
    from (select 'pro' as kind, p.id, p.slug, p.display_name as name, p.license_no, p.license_checked_at as seen, public.cslb_check(p.license_no, p.trade) as c
            from public.pros p where p.license_status = 'verified' and coalesce(p.license_no, '') <> '' and p.status = 'verified' and not coalesce(p.is_demo, false)
          union all
          select 'company', c.id, c.slug, c.name, c.license_no, c.license_checked_at, public.cslb_check(c.license_no, c.trade)
            from public.companies c where c.status = 'verified' and coalesce(c.license_no, '') <> '') x
    cross join (select exists (select 1 from public.cslb_imports i where i.done_at is not null and i.rows > 10000) as whole, (select max(updated) from public.cslb_licenses) as last) l
   where (x.c ->> 'result' = 'inactive' or (x.c ->> 'result' = 'not_found' and l.whole))
     and (x.seen is null or (x.seen at time zone 'America/Los_Angeles')::date < coalesce((x.c ->> 'list_date')::date, l.last)
          or ((x.c ->> 'expires')::date < (now() at time zone 'America/Los_Angeles')::date and (x.c ->> 'expires')::date >= (x.seen at time zone 'America/Los_Angeles')::date))
   order by x.name, x.id;
$$;
-- (last text: 0103) `visits`: the open visits that need this license: their clients hear of it with "It ended" (license_decide).
drop function if exists public.licenses_lapsed();
create or replace function public.licenses_lapsed()
returns table (kind text, id uuid, slug text, name text, license_no text, result text, found jsonb, visits int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query select l.*, case when l.kind = 'pro' then (select count(*)::int from public.own_license_visits(l.id)) else 0 end from public.lapsed_licenses() l;
end;
$$;
revoke all on function public.licenses_lapsed() from public, anon;
grant execute on function public.licenses_lapsed() to authenticated;

-- 7. The marks of a page that is open: the ID and the insurance --------------------------------------------------------------------
-- "ID checked" says that an administrator compared the name and the photo with a government ID. When the pro changes one of them, it is not
-- true any more: the mark goes off, and the administrator compares again. (What the administrator or the database itself changes says
-- nothing about the pro.) `id_changed_at`: since when, so that the pro reads why; it ends with the next check.
alter table public.pros add column if not exists id_changed_at timestamptz;

create or replace function public.pro_id_mark() returns trigger
language plpgsql security definer set search_path = public as $$
declare place text := '/pro/' || new.slug || '#nf-team';
begin
  if auth.uid() is null or public.is_admin() then
    if new.id_verified then new.id_changed_at := null; end if;
    return new;
  end if;
  -- the pro writes neither the mark nor its dates
  if tg_op = 'INSERT' then new.id_verified := false; new.id_checked_at := null; new.id_changed_at := null; return new; end if;
  new.id_changed_at := old.id_changed_at;
  if old.id_verified and (not public.same_name(new.display_name, old.display_name) or new.photo_url is distinct from old.photo_url
     or (new.figure_url is not null and new.figure_url is distinct from old.figure_url)) then
    new.id_verified := false; new.id_checked_at := null; new.id_changed_at := now();
    if old.status = 'verified' then perform public.note_admins(format('%s changed the name or the photo after the ID check. Compare it again.', new.display_name), place); end if;
  end if;
  -- "NovaFides writes to you and says how to show the paper" (Today): the administrator has to hear about it
  if old.status = 'verified' and new.insurance_claimed and not old.insurance_claimed and not new.insured then
    perform public.note_admins(format('%s says now that they are insured. Ask for the paper, then mark it on the page.', new.display_name), place);
  end if;
  return new;
end;
$$;
revoke all on function public.pro_id_mark() from public, anon, authenticated;
-- (after pros_clean_words, which cleans the name, and pros_trust_fields, which holds the dates and the pro's own word: they run by the alphabet)
drop trigger if exists pros_trust_id on public.pros;
create trigger pros_trust_id before insert or update of display_name, photo_url, figure_url, id_verified, id_checked_at, id_changed_at, insured on public.pros for each row execute function public.pro_id_mark();

-- A license is confirmed for a name too: the official list names its holder. The pro may change the name later, and so may a company; the number
-- stays theirs, so nothing is closed, but the administrator hears of it and compares once more.
create or replace function public.license_new_name() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb := to_jsonb(old); n jsonb := to_jsonb(new); was text; later text;
begin
  if auth.uid() is null or public.is_admin() then return null; end if;
  was := coalesce(o ->> 'display_name', o ->> 'name'); later := coalesce(n ->> 'display_name', n ->> 'name');
  if not public.same_name(was, later) then
    perform public.note_admins(format('%s has another name now: %s. The license was checked for the old name. Compare the new one with the CSLB list.', was, later),
      case when tg_table_name = 'pros' then '/pro/' else '/company/' end || (n ->> 'slug') || '#nf-team');
  end if;
  return null;
end;
$$;
revoke all on function public.license_new_name() from public, anon, authenticated;
drop trigger if exists pros_license_name on public.pros;
create trigger pros_license_name after update of display_name on public.pros for each row
  when (new.status = 'verified' and new.license_status = 'verified' and new.display_name is distinct from old.display_name) execute function public.license_new_name();
drop trigger if exists companies_license_name on public.companies;
create trigger companies_license_name after update of name on public.companies for each row
  when (new.status = 'verified' and new.name is distinct from old.name) execute function public.license_new_name();

-- (last text: 0064) The mark can go off in the pro's own change; it never goes on there.
drop policy if exists pros_update_self on public.pros;
create policy pros_update_self on public.pros for update using (id = auth.uid() or public.is_admin())
  with check (
    public.is_admin() or (
      license_status = (select p.license_status from public.pros p where p.id = pros.id)
      and (not id_verified or (select p.id_verified from public.pros p where p.id = pros.id))
      and status = (select p.status from public.pros p where p.id = pros.id)
      and company_id is not distinct from (select p.company_id from public.pros p where p.id = pros.id)
    ));

-- The two marks of a pro who is approved already (approve_check gives them only together with the page). `nm`, `face`: the name and the
-- pictures the ID was compared with; `seen`: the marks that stood on the page ("id|both", "|" = none); `ins`: the kind of insurance on the
-- paper, null: none. 'saved'; 'same': they stood there already; 'face-changed': another name or photo now; 'before': the marks were changed,
-- or the page was stopped, in another window. The pro hears only about a mark that really changed.
create or replace function public.admin_marks(who uuid, nm text, face text, seen text, id_ok boolean, ins text default null) returns text
language plpgsql security definer set search_path = public as $$
declare p public.pros; had text; idn boolean := coalesce(id_ok, false);
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if ins is not null and ins not in ('liability', 'workers_comp', 'both') then raise exception 'insurance: pick the kind'; end if;
  select * into p from public.pros where id = who and not coalesce(is_demo, false) for no key update;
  if p.id is null then raise exception 'check: not found'; end if;
  had := case when p.insured then p.insurance_kind end;
  if p.status <> 'verified' then return 'before'; end if;
  if not public.same_name(nm, p.display_name) or face is distinct from public.pro_face(p.photo_url, p.figure_url) then return 'face-changed'; end if; -- (then the ID mark went off too)
  -- (first: they stand there already, also by an earlier press of this very form whose answer was lost; "changed in another window", that one read)
  if idn = p.id_verified and ins is not distinct from had then return 'same'; end if;
  if seen is distinct from (case when p.id_verified then 'id' else '' end || '|' || coalesce(had, '')) then return 'before'; end if;
  if idn and not p.id_verified and not public.face_seen(p.photo_url, p.figure_url, who) then raise exception 'id: no photo'; end if; -- nothing the ID could be compared with
  update public.pros set id_verified = idn, insured = ins is not null, insurance_kind = ins where id = who;
  if idn <> p.id_verified then
    if idn then perform public.notify(who, 'We checked your ID: your page says so now.', '/pro/' || p.slug || '#checked');
    else perform public.notify(who, 'Your page does not say “ID checked” any more. NovaFides writes to you and says how to show your ID again.', '/account'); end if;
    insert into public.admin_log (admin_id, action, target) values (auth.uid(), case when idn then 'ID mark given' else 'ID mark taken off' end, left(p.display_name, 200));
  end if;
  if ins is distinct from had then
    if ins is not null then perform public.notify(who, 'We saw your insurance paper: your page names it now.', '/pro/' || p.slug || '#checked');
    else perform public.notify(who, 'Your page does not name your insurance any more. NovaFides writes to you and says how to show a new paper.', '/account'); end if;
    insert into public.admin_log (admin_id, action, target) values (auth.uid(), case ins when 'liability' then 'Insurance mark: general liability' when 'workers_comp' then 'Insurance mark: workers’ compensation'
      when 'both' then 'Insurance mark: general liability and workers’ compensation' else 'Insurance mark taken off' end, left(p.display_name, 200));
  end if;
  return 'saved';
end;
$$;
revoke all on function public.admin_marks(uuid, text, text, text, boolean, text) from public, anon;
grant execute on function public.admin_marks(uuid, text, text, text, boolean, text) to authenticated;

-- (last text: 0111) The new notes go by email too: to the administrator about the name or the photo, to the pro about a mark.
create or replace function public.note_emailable(link text, body text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(link like '/messages/%' or link like '/orders/%' or link like '/invoice/%' or link like '/friends/job/%' or link like '/client/%'
    or link in ('/admin', '/business', '/business#reviews', '/business#jobs', '/business#team', '/business/board', '/business/team', '/pro', '/account/reviews', '/account/projects', '/my-home#reminders',
                '/account/profile#license', '/account/work#links', '/rules#limits')
    or link like '/admin#%' or link like '/account/projects#p-%' or link like '/pro/%#nf-team' or link like '/company/%#nf-team' or link like '/pro/%#checked'
    or (link = '/account' and public.note_kind(link, body) is null)
    or link like '/friends?tab=friends%' or public.note_kind(link, body) = 'newpros' or body = 'New booking request.'
    or (body like 'NovaFides writes to you: %' and link in ('/account/profile#checks', '/business/profile', '/account/notifications')), false); -- (admin_write below)
$$;
revoke all on function public.note_emailable(text, text) from public, anon, authenticated;

-- 8. Reports and removed records, by what stood on the card ------------------------------------------------------------------------
-- `seen`: the reports that stood on it (null: none did, the administrator removes what he sees). One that came since is read first; when
-- none is open any more, another window has decided.
create or replace function public.reports_still(w text, i text, seen bigint[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if seen is null then return; end if;
  if not exists (select 1 from public.user_reports r where r.what = w and r.thing_id = i and r.status = 'open') then raise exception 'thing: decided meanwhile'; end if;
  if exists (select 1 from public.user_reports r where r.what = w and r.thing_id = i and r.status = 'open' and r.id <> all (seen)) then raise exception 'thing: reported again'; end if;
end;
$$;
revoke all on function public.reports_still(text, text, bigint[]) from public, anon, authenticated;

-- What stands under a removed record. The administrator read neither a comment under a removed post, nor an answer to a removed question, nor a reply in
-- a removed talk: its card said "the writer deleted it already", offered no decision, and the reporter was told that it breaks no rule. With the
-- post put back the comment was public again. He reads them now, and so decides. (last texts: 0094)
drop policy if exists post_comments_read on public.post_comments;
create policy post_comments_read on public.post_comments for select using (hidden_at is null and (public.is_admin() or exists (
  select 1 from public.posts p where p.id = post_comments.post_id and (p.pro_id = auth.uid() or not public.i_blocked(post_comments.user_id)))));
drop policy if exists answers_read on public.answers;
create policy answers_read on public.answers for select using (hidden_at is null and (public.is_admin() or exists (
  select 1 from public.questions q where q.id = answers.question_id and (q.user_id = auth.uid() or not public.i_blocked(answers.pro_id)))));
drop policy if exists lounge_replies_read on public.lounge_replies;
create policy lounge_replies_read on public.lounge_replies for select using (hidden_at is null and (public.is_admin() or exists (
  select 1 from public.lounge_posts p where p.id = lounge_replies.post_id and (p.pro_id = auth.uid() or not public.i_blocked(lounge_replies.pro_id)))));

-- A recommendation outlives the question it was given to and stands on the page of the pro then (0101). Where it was removed or reported, its address went
-- on naming the question that was gone: the administrator read that it stands under something removed, and the writer's "Open it" led to nothing.
create or replace function public.neighbor_ask_gone() returns trigger
language plpgsql security definer set search_path = public as $$
declare ids text[];
begin
  -- (one that was removed stays, unseen: it is not given anew)
  delete from public.neighbor_recs r where r.ask_id = old.id and r.hidden_at is null
     and exists (select 1 from public.neighbor_recs s where s.user_id = r.user_id and s.pro_id = r.pro_id and s.ask_id is null and s.hidden_at is null);
  with moved as (update public.neighbor_recs set ask_id = null, note = '' where ask_id = old.id returning id)
  select array_agg(id::text) into ids from moved;
  update public.removed_things x set link = t.link from unnest(ids) i cross join lateral public.thing('rec', i) t where x.what = 'rec' and x.thing_id = i;
  update public.user_reports x set link = t.link from unnest(ids) i cross join lateral public.thing('rec', i) t where x.what = 'rec' and x.thing_id = i;
  return old;
end;
$$;
revoke all on function public.neighbor_ask_gone() from public, anon, authenticated;
-- (and the ones whose question was deleted before this)
update public.removed_things x set link = t.link from public.neighbor_recs r cross join lateral public.thing('rec', r.id::text) t
 where x.what = 'rec' and x.thing_id = r.id::text and r.ask_id is null and x.link is distinct from t.link;
update public.user_reports x set link = t.link from public.neighbor_recs r cross join lateral public.thing('rec', r.id::text) t
 where x.what = 'rec' and x.thing_id = r.id::text and r.ask_id is null and x.link is distinct from t.link;

-- Whether the record above this one is removed: then nobody sees this one either, whatever is decided about it.
create or replace function public.thing_under_removed(w text, i text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(i, '') !~ '^[1-9][0-9]{0,17}$' then return false; end if;
  return case w when 'comment' then exists (select 1 from public.post_comments t join public.posts p on p.id = t.post_id where t.id = i::bigint and p.hidden_at is not null)
    when 'answer' then exists (select 1 from public.answers t join public.questions p on p.id = t.question_id where t.id = i::bigint and p.hidden_at is not null)
    when 'reply' then exists (select 1 from public.lounge_replies t join public.lounge_posts p on p.id = t.post_id where t.id = i::bigint and p.hidden_at is not null)
    when 'rec' then exists (select 1 from public.neighbor_recs t join public.neighbor_asks p on p.id = t.ask_id where t.id = i::bigint and p.hidden_at is not null)
    else false end;
end;
$$;
revoke all on function public.thing_under_removed(text, text) from public, anon, authenticated;

-- Which of these people have closed their account: the administrator is not told that somebody got a note who is not there any more.
create or replace function public.closed_people(ids uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  select x from unnest(ids) x where public.is_admin() and public.account_closed(x);
$$;
revoke all on function public.closed_people(uuid[]) from public, anon;
grant execute on function public.closed_people(uuid[]) to authenticated;

-- (last text: 0094) `seen`: only these are closed (null: all of them). Returns how many people read about it: whoever has closed the account since does not, and the
-- administrator was told that "the people who sent them got a note".
drop function if exists public.close_reports(text, text, boolean, text);
drop function if exists public.close_reports(text, text, boolean, text, bigint[]);
create or replace function public.close_reports(w text, i text, removed boolean, note text, seen bigint[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int; gone boolean := not removed and not exists (select 1 from public.thing(w, i)); -- its writer deleted it meanwhile
  under boolean := public.thing_under_removed(w, i); -- it breaks no rule, but nobody sees it: what it stood under is removed
begin
  -- (the writer, or somebody who reported it, closes the account at this very moment, 0109: then what was kept goes with this decision)
  perform public.hold_accounts(array(select unnest(array[r.target_id, r.reporter_id]) from public.user_reports r where r.what = w and r.thing_id = i and r.status = 'open'));
  with done as (
    update public.user_reports set status = 'closed', resolution = left(case when removed then 'Removed' when gone then 'Deleted by the writer' else 'Stays' end
        || case when btrim(coalesce(note, '')) <> '' then ': ' || btrim(note) else '' end, 500),
        -- (an account that was closed meanwhile, 0109: its words and photos were kept for this decision only)
        copy = case when public.account_closed(target_id) then null else copy end, photos = case when public.account_closed(target_id) then '{}' else photos end,
        body = case when public.account_closed(reporter_id) then '' else body end
     where what = w and thing_id = i and status = 'open' and (seen is null or id = any (seen)) returning reporter_id, link)
  insert into public.notifications (user_id, body, link)
    select distinct on (reporter_id) reporter_id, case when removed then 'Thank you for your report. What you reported was removed.'
      when gone then 'Thank you for your report. The writer deleted it before we looked.'
      when under then 'We looked at your report. It does not break the rules, but nobody sees it now: what it stood under was removed. You can block this person.'
      else 'We looked at your report. It does not break the rules, so it stays on the site. You can block this person.' end,
      case when removed or gone or under then '/rules#community' else link end
      from done where reporter_id is distinct from auth.uid() and not public.account_closed(reporter_id);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.close_reports(text, text, boolean, text, bigint[]) from public, anon, authenticated;

-- (last text: 0101)
drop function if exists public.remove_thing(text, text, text, text);
create or replace function public.remove_thing(w text, i text, why text, words text default '', seen bigint[] default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare t record; r uuid; best boolean := false; name text := public.thing_name(w); gone boolean;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if why is null or why not in ('rude', 'spam', 'scam', 'unsafe', 'private', 'other') then raise exception 'thing: pick a reason'; end if;
  if why = 'other' and char_length(btrim(coalesce(words, ''))) < 5 then raise exception 'thing: say why'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_thing:' || w || ':' || i, 0));
  perform public.reports_still(w, i, seen);
  select * into t from public.thing(w, i);
  if t.author is null then raise exception 'thing: not found'; end if;
  if t.hidden then raise exception 'thing: removed already'; end if;
  perform public.hold_accounts(array(select t.author union select r.reporter_id from public.user_reports r where r.what = w and r.thing_id = i and r.status = 'open'));
  gone := public.account_closed(t.author); -- nobody is there to read a copy or a note
  if w = 'answer' then update public.questions set best_answer_id = null where best_answer_id = i::bigint; best := found; end if;
  perform public.hide_thing(w, i, true);
  insert into public.removed_things (what, thing_id, author_id, link, body, photos, reason, words, was_best)
    values (w, i, t.author, t.link, case when gone then '' else t.body end, case when gone then '{}' else coalesce(t.photos, '{}') end, why, left(btrim(coalesce(words, '')), 500), best) returning id into r;
  perform public.close_reports(w, i, true, words); -- (all of them: it is gone for everybody)
  if t.author is distinct from auth.uid() and not gone then perform public.notify(t.author, format('Your %s was removed. See why.', name), '/account/removed#r-' || r); end if;
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'Removed: ' || name, left(public.public_name(t.author), 200), left(why || case when btrim(coalesce(words, '')) <> '' then ': ' || btrim(words) else '' end, 500));
  return r;
end;
$$;
revoke all on function public.remove_thing(text, text, text, text, bigint[]) from public, anon;
grant execute on function public.remove_thing(text, text, text, text, bigint[]) to authenticated;

-- (last text: 0094)
drop function if exists public.keep_thing(text, text, text);
drop function if exists public.keep_thing(text, text, text, bigint[]);
create or replace function public.keep_thing(w text, i text, note text default '', seen bigint[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare who uuid; n int;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_thing:' || w || ':' || i, 0)); -- "remove" in another window waits, and finds no open report
  perform public.reports_still(w, i, seen);
  select target_id into who from public.user_reports where what = w and thing_id = i and status = 'open' limit 1;
  if who is null then return 0; end if;
  n := public.close_reports(w, i, false, note, seen);
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), case when exists (select 1 from public.thing(w, i)) then 'Report closed: it stays' else 'Report closed: the writer deleted it' end,
    left(public.public_name(who), 200), nullif(left(btrim(coalesce(note, '')), 500), ''));
  return n;
end;
$$;
revoke all on function public.keep_thing(text, text, text, bigint[]) from public, anon;
grant execute on function public.keep_thing(text, text, text, bigint[]) to authenticated;

-- (last text: 0101) `seen`: the decision the card showed ('none', 'stays', 'back'; null: the card does not say). Another one now: decided in
-- another window, and an old page does not decide against it.
-- With words of the administrator the note opens the card that shows them, also when the record is back: they stood nowhere the writer was led to. And what
-- somebody wrote who has closed the account since does not come back: nothing is left of the words that could be read before the decision.
-- Returns 'under' when it was put back and nobody sees it all the same, because the post or the question it stood under is removed too: the writer read
-- "is back on the site" with a link that opened "not found". Else null.
drop function if exists public.decide_removed(uuid, boolean, text);
drop function if exists public.decide_removed(uuid, boolean, text, text);
create or replace function public.decide_removed(r uuid, back boolean, words text default '', seen text default null) returns text
language plpgsql security definer set search_path = public as $$
declare x public.removed_things; t record; name text; url text := '/account/removed#r-' || r; under boolean := false;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select * into x from public.removed_things where id = r for update;
  if x.id is null then raise exception 'thing: not found'; end if;
  if seen is not null and seen <> coalesce(x.decision, 'none') then raise exception 'thing: decided meanwhile'; end if;
  if x.decision = 'back' then raise exception 'thing: not found'; end if;
  name := public.thing_name(x.what);
  if back then
    select * into t from public.thing(x.what, x.thing_id);
    if t.author is null then raise exception 'thing: not found'; end if;
    if public.account_closed(x.author_id) then raise exception 'thing: writer gone'; end if;
    under := public.thing_under_removed(x.what, x.thing_id);
    if btrim(coalesce(decide_removed.words, '')) = '' and not under then url := t.link; end if; -- where it stands now (a recommendation whose question was deleted stands on the pro's page)
    if x.what = 'answer' and exists (select 1 from public.answers a join public.answers b on b.question_id = a.question_id and b.pro_id = a.pro_id and b.hidden_at is null
      where a.id = x.thing_id::bigint and b.id <> a.id) then raise exception 'thing: another answer'; end if;
    if x.what = 'rec' and exists (select 1 from public.neighbor_recs a join public.neighbor_recs b on b.ask_id is not distinct from a.ask_id and b.pro_id = a.pro_id and b.user_id = a.user_id and b.hidden_at is null
      where a.id = x.thing_id::bigint and b.id <> a.id) then raise exception 'thing: recommended again'; end if;
    perform public.hide_thing(x.what, x.thing_id, false);
    if x.was_best then update public.questions set best_answer_id = x.thing_id::bigint where best_answer_id is null and id = (select question_id from public.answers where id = x.thing_id::bigint); end if;
  end if;
  update public.removed_things set decision = case when back then 'back' else 'stays' end, answer = left(btrim(coalesce(decide_removed.words, '')), 500), decided_at = now() where id = r;
  perform public.notify(x.author_id, case when under then format('Your %s may stand on the site again, but what it stood under was removed, so nobody sees it now.', name)
    when back then format('Your %s is back on the site.', name) else format('We looked again. Your %s stays removed.', name) end, url);
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), case when back then 'Put back: ' else 'Looked again, stays removed: ' end || name, left(public.public_name(x.author_id), 200), nullif(left(btrim(coalesce(words, '')), 500), ''));
  return case when under then 'under' end;
end;
$$;
revoke all on function public.decide_removed(uuid, boolean, text, text) from public, anon;
grant execute on function public.decide_removed(uuid, boolean, text, text) to authenticated;

-- My own records that may stand again and are seen by nobody, because what they stood under is removed (the page "Removed records" of their writer).
create or replace function public.my_removed_under() returns table (id uuid)
language sql stable security definer set search_path = public as $$
  select x.id from public.removed_things x where x.author_id = auth.uid() and x.decision = 'back' and public.thing_under_removed(x.what, x.thing_id);
$$;
revoke all on function public.my_removed_under() from public, anon;
grant execute on function public.my_removed_under() to authenticated;

-- 9. Links to a pro's own profiles on other sites ------------------------------------------------------------------------------------
-- "These are theirs" and "Remove links" about the links that stood on the page (`links`), with the note and the journal in one step.
-- False: they were decided about, or changed, or the page was stopped meanwhile, and nothing is changed.
create or replace function public.links_answer(who uuid, links jsonb, ok boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare p public.pros;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select * into p from public.pros where id = who for no key update;
  if p.id is null or p.status = 'suspended' or p.ext_checked_at is not null or p.ext_links = '{}' or p.ext_links is distinct from links then return false; end if;
  if ok then update public.pros set ext_checked_at = now() where id = who; else update public.pros set ext_links = '{}', ext_checked_at = null where id = who; end if;
  perform public.notify(who, case when ok then 'We checked your profiles on other sites: your page says now that they belong to you.'
    else 'We could not confirm that the review-site links are your profiles, so they were removed. Add the right ones in “Work & chat settings”.' end, '/account/work#links');
  insert into public.admin_log (admin_id, action, target) values (auth.uid(), case when ok then 'Review-site links confirmed' else 'Review-site links removed' end, left(p.display_name, 200));
  return true;
end;
$$;
revoke all on function public.links_answer(uuid, jsonb, boolean) from public, anon;
grant execute on function public.links_answer(uuid, jsonb, boolean) to authenticated;

-- The administrator writes to one person -------------------------------------------------------------------------------------------------------
-- The page of a new pro says that NovaFides writes by email how to show the ID, and the administrator had no way to do it: no address, no button.
-- The words go as a note and by email, and stand in the journal; the address and the phone are for who has to reach the person. `company`: they
-- are about the company of this owner, who may be a pro as well: then its page is named, and the note leads there. An account that is being
-- closed at this moment is held: it is gone, or the words were there before (the journal said "sent" about a note nobody got).
drop function if exists public.admin_write(uuid, text);
create or replace function public.admin_write(who uuid, words text, company boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(regexp_replace(coalesce(words, ''), '[[:space:]]+', ' ', 'g')), 1000); co text; pro boolean; at text;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if char_length(t) < 5 then raise exception 'message: say what'; end if;
  perform public.hold_accounts(array[who]);
  if who is null or who = auth.uid() or not exists (select 1 from public.profiles where id = who) or public.account_closed(who) then raise exception 'message: not found'; end if;
  pro := exists (select 1 from public.pros where id = who);
  if company or not pro then co := (select k.name from public.companies k where k.owner_id = who limit 1); end if;
  at := case when co is not null then '/business/profile' when pro then '/account/profile#checks' else '/account/notifications' end;
  -- (pressed once more because no answer came: the same words within ten minutes are one message)
  if exists (select 1 from public.notifications n where n.user_id = who and n.body = 'NovaFides writes to you: ' || t and n.link = at and n.created_at > now() - interval '10 minutes') then return; end if;
  perform public.notify(who, 'NovaFides writes to you: ' || t, at);
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'Message sent', left(coalesce(co, public.public_name(who)), 200), t);
end;
$$;
revoke all on function public.admin_write(uuid, text, boolean) from public, anon;
grant execute on function public.admin_write(uuid, text, boolean) to authenticated;

-- A warning goes the same way (0103), and only to somebody who can read it: one to a closed account said "sent" and nobody heard it.
create or replace function public.admin_warn(uid uuid, why text) returns void
language plpgsql security definer set search_path = public as $$
declare t text := left(rtrim(btrim(coalesce(why, '')), '. '), 500);
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if char_length(t) < 5 then raise exception 'warning: say why'; end if;
  perform public.hold_accounts(array[uid]); -- (as in admin_write)
  if not exists (select 1 from public.profiles where id = uid) or public.account_closed(uid) then raise exception 'warning: not found'; end if;
  if exists (select 1 from public.notifications n where n.user_id = uid and n.body = format('A warning from NovaFides: %s.', t) and n.created_at > now() - interval '10 minutes') then return; end if; -- (as in admin_write)
  perform public.notify(uid, format('A warning from NovaFides: %s.', t), '/rules#limits');
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'Warning sent', left(public.public_name(uid), 200), t);
end;
$$;
revoke all on function public.admin_warn(uuid, text) from public, anon;
grant execute on function public.admin_warn(uuid, text) to authenticated;

create or replace function public.admin_contact(who uuid) returns table (email text, phone text)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query select u.email::text, coalesce((select nullif(btrim(p.phone), '') from public.profiles p where p.id = who), (select nullif(btrim(p.public_phone), '') from public.pros p where p.id = who),
      (select nullif(btrim(p.phone), '') from public.pro_client_phone p where p.pro_id = who))
    from auth.users u where u.id = who and not public.account_closed(who);
end;
$$;
revoke all on function public.admin_contact(uuid) from public, anon;
grant execute on function public.admin_contact(uuid) to authenticated;
