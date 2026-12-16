-- New pros are shown to clients right away (owner's decision, 16 Dec 2026).
-- A profile that waits for the NovaFides check (status 'pending') is public, carries a "New · not checked yet"
-- label in the app, and can be booked. A profile that was not approved ('suspended') stays hidden.
-- The legal limits do not depend on this status: until NovaFides checks the CSLB license (license_status),
-- the pro takes only jobs under $1,000 with no permit (bookings in the app, quotes in quotes_license_guard).
-- Things that lend NovaFides' trust stay for checked pros only: recommendations and "popular" lists,
-- colleague recommendations, the pros' lounge and community, client ratings, posts in the public feed,
-- "new verified pro" notices, and companies (they still go public after the check).

drop policy if exists pros_read on public.pros;
create policy pros_read on public.pros for select using (
  status in ('verified', 'pending') or id = auth.uid()
  or (company_id is not null and public.is_company_staff(company_id)) or public.is_admin());

drop policy if exists pro_photos_read on public.pro_photos;
create policy pro_photos_read on public.pro_photos for select using (
  pro_id = auth.uid() or public.is_admin()
  or ((kind = 'portfolio' or public) and exists (select 1 from public.pros p where p.id = pro_photos.pro_id and p.status in ('verified', 'pending')))
  or (booking_id is not null and exists (select 1 from public.bookings b where b.id = pro_photos.booking_id)));

drop policy if exists client_projects_read on public.client_projects;
create policy client_projects_read on public.client_projects for select using (
  client_id = auth.uid() or pro_id = auth.uid() or public.is_admin()
  or (status = 'confirmed' and exists (select 1 from public.pros p where p.id = client_projects.pro_id and p.status in ('verified', 'pending'))));

-- The same visible pros can be booked, viewed (view counter), tagged in a client's project, shared in a list,
-- show their finished jobs and job record, and get a review from a past client.
create or replace function public.add_outside_review(p uuid, stars integer, what text, words text DEFAULT NULL::text, yr integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := auth.uid(); nm text; rid uuid; parts text[];
begin
  if me is null then raise exception 'sign in first'; end if;
  if me = p then raise exception 'own profile'; end if;
  if not exists (select 1 from public.pros x where x.id = p and x.status in ('verified', 'pending') and x.is_demo is not true) then raise exception 'pro not found'; end if;
  if exists (select 1 from public.pros x where x.id = me) then raise exception 'pros cannot review'; end if;
  if (select count(*) from public.outside_reviews where pro_id = p) >= 40 then raise exception 'shelf is full'; end if;
  if (select count(*) from public.outside_reviews where client_id = me and created_at > now() - interval '30 days') >= 5 then raise exception 'too many'; end if;
  if public.bad_text(concat_ws(' ', what, words)) then raise exception 'inappropriate words'; end if;
  select full_name into nm from public.profiles where id = me;
  parts := regexp_split_to_array(btrim(coalesce(nm, '')), '\s+');
  nm := case when coalesce(parts[1], '') = '' then 'Client' when array_length(parts, 1) > 1 then parts[1] || ' ' || left(parts[array_length(parts, 1)], 1) || '.' else parts[1] end;
  insert into public.outside_reviews (pro_id, client_id, author_name, rating, job, body, job_year)
  values (p, me, nm, stars, btrim(what), nullif(btrim(coalesce(words, '')), ''), yr)
  on conflict (pro_id, client_id) do update set rating = excluded.rating, job = excluded.job, body = excluded.body, job_year = excluded.job_year
  returning id into rid;
  perform public.notify(p, nm || ' confirmed a past job and left a review.', '/account/reviews');
  return rid;
end;
$function$;

create or replace function public.booking_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.pro_id is not null then
    select company_id into new.company_id from public.pros where id = new.pro_id and status in ('verified', 'pending');
    if not found then raise exception 'this pro is not available'; end if;
  elsif not exists (select 1 from public.companies where id = new.company_id and status = 'verified') then
    raise exception 'this company is not available';
  end if;
  return new;
end;
$function$;

create or replace function public.client_project_before()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if exists (select 1 from public.pros where id = new.client_id) then raise exception 'only clients post projects'; end if;
  if not exists (select 1 from public.pros where id = new.pro_id and status in ('verified', 'pending') and not is_demo) then raise exception 'pick a verified pro'; end if;
  if (select count(*) from public.client_projects where client_id = new.client_id and created_at > now() - interval '1 day') >= 3 then
    raise exception 'project limit: 3 per day';
  end if;
  new.status := 'pending'; new.decided_at := null;
  new.author_name := public.public_name(new.client_id);
  return new;
end;
$function$;

create or replace function public.count_pro_view(p uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is not distinct from p then return; end if; -- the pro's own visits do not count
  insert into public.pro_views (pro_id, views) select id, 1 from public.pros where id = p and status in ('verified', 'pending') and is_demo is not true
  on conflict (pro_id, day) do update set views = public.pro_views.views + 1;
end;
$function$;

create or replace function public.pro_jobs(p uuid, lim integer DEFAULT 40)
 RETURNS TABLE(id uuid, day date, service_id text, rating numeric, review text, author text, before_urls text[], after_urls text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select b.id, (coalesce(b.starts_at, b.created_at) at time zone 'America/Los_Angeles')::date, b.service_id,
    round((r.punctuality + r.workmanship + r.cleanliness + r.communication + r.pricing) / 5.0, 1), left(r.body, 500), r.author_name,
    array(select ph.url from public.pro_photos ph where ph.booking_id = b.id and ph.kind = 'before' and ph.public and not ph.client_hidden order by ph.created_at),
    array(select ph.url from public.pro_photos ph where ph.booking_id = b.id and ph.kind = 'after' and ph.public and not ph.client_hidden order by ph.created_at)
  from public.bookings b
  left join public.reviews r on r.booking_id = b.id and r.publish_at <= now() and not r.hidden
  where b.pro_id = p and b.status = 'done' and exists (select 1 from public.pros x where x.id = p and x.status in ('verified', 'pending'))
  order by 2 desc limit least(greatest(lim, 1), 100);
$function$;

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
    'by_service', coalesce((select jsonb_agg(jsonb_build_object('service_id', t.service_id, 'n', t.n) order by t.n desc, t.service_id)
      from (select b.service_id, count(*) n from public.bookings b where b.pro_id = p and b.status = 'done' group by b.service_id) t), '[]'::jsonb),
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

create or replace function public.shared_pros(t text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'owner', split_part(public.public_name(l.user_id), ' ', 1),
    'pros', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', p.slug, 'name', p.display_name, 'trade', p.trade, 'area', p.area, 'photo', p.photo_url, 'accent', p.accent,
        'hired', exists (select 1 from public.bookings b where b.client_id = l.user_id and b.pro_id = p.id and b.status = 'done')
      ) order by p.trade, p.display_name)
      from public.pro_saves s join public.pros p on p.id = s.pro_id
      where s.user_id = l.user_id and s.status = 'saved' and p.status in ('verified', 'pending')), '[]'::jsonb))
  from public.pro_lists l where l.token = t and char_length(t) >= 12;
$function$;
