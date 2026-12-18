-- Home page and search (Codex review of the home page work, 18 Dec 2026):
--  * The busy times of many pros in one call. The search list and the home page count "open hours today" asked the
--    database once per pro (150 pros = 150 calls on every visit). The same rows pro_busy_ranges gives for one pro:
--    booked visits (two hours each, not cancelled or done) and the times the pro marked busy; at most 500 pros a call.
--    One row per pro, its times in a list: the API gives at most 1000 rows a call (max_rows), so a row per busy time
--    would be cut without a word once pros have many (an imported calendar alone can have hundreds). Only the next
--    15 days: the search and the home page show open times for 7 days at most (a pro's own page asks pro_busy_ranges).
--    Like pro_busy_ranges, it shows times only: no client, address or job.
--  * "urgent" is a page of the site now (the Urgent tab for guests, /urgent): reserved like the other pages, so no
--    short address (a printed card, a QR code) hides it, and "emergency" with it.

do $$ begin
  if exists (select 1 from public.pros p where p.slug in ('urgent', 'emergency'))
     or exists (select 1 from public.pro_handles h where h.handle in ('urgent', 'emergency')) then
    raise exception 'a pro already has the short address urgent or emergency: look at it before this migration';
  end if;
end $$;

-- (dropped first: a test copy had an earlier draft of it with another result shape)
drop function if exists public.pros_busy_ranges(uuid[]);
create function public.pros_busy_ranges(p_ids uuid[]) returns table (pro_id uuid, ranges jsonb)
language sql stable security definer set search_path = public as $$
  select r.pro_id, jsonb_agg(jsonb_build_array(r.s, r.e) order by r.s) from (
    select b.pro_id, b.starts_at as s, b.starts_at + interval '2 hours' as e from public.bookings b
      where b.pro_id = any (p_ids[1:500]) and b.starts_at > now() - interval '2 hours' and b.starts_at < now() + interval '15 days'
        and b.status not in ('cancelled', 'done')
    union all
    select x.pro_id, x.starts_at, x.ends_at from public.pro_busy x
      where x.pro_id = any (p_ids[1:500]) and x.ends_at > now() and x.starts_at < now() + interval '15 days'
  ) r group by r.pro_id;
$$;
grant execute on function public.pros_busy_ranges(uuid[]) to anon, authenticated;

create or replace function public.is_reserved_handle(h text) returns boolean language sql immutable as $$
  select h = any (array['search','companies','company','pro','online','ask','login','join','account','business','admin','messages',
    'invoice','book','rules','api','auth','lang','invite','about','help','support','privacy','terms','contact','blog','pros','novafides',
    'www','app','static','assets','public','settings','signup','signin','logout','dashboard','map','card','cards','qr','new','edit',
    -- every page of the site (also the newer ones) and a few it may get, so no short address hides one
    'callback','client','clients','community','compare','demo','feed','friends','lounge','mode','my-home','my-pros','near','neighbors',
    'orders','photo','photos','projects','questions','services','social','geo','error','not-found','sitemap','robots','manifest','favicon',
    'home','jobs','job','pricing','faq','explore','notifications','inbox','profile','profiles','user','users','team','teams','pay',
    'payments','billing','checkout','invoices','quote','quotes','reviews','review','verify','report','reports','safety','security',
    'legal','cookies','status','careers','press','partners','webhook','webhooks','oauth','sso','mail','email','media','images','img',
    'uploads','files','cdn','office','tech','techs','technicians','booking','bookings','calendar','schedule','license','licenses','cslb',
    -- 0072: the Urgent tab for guests (/urgent) and a word it may get
    'urgent','emergency']);
$$;
