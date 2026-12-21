-- Part 6, package 3: honest reviews.
--   1) A client reviews a job once they confirmed it is complete (or the 5-day self-confirm did, which now tells them).
--      The database checks it, fills the job's own pro, company and service, the author's public name and the day
--      the review goes public: nothing a client sends can change those.
--   2) Nothing is prefilled: a review has one overall star rating (required for new reviews); the five skills are
--      optional. Older reviews without the overall rating keep the average of their five skills.
--   3) Fair counting: the patterns count different pros (the "competitor" pattern needs low ratings of two DIFFERENT
--      other pros, two reviews of one pro are one opinion); only public reviews are compared and weighted; pro_stats says how many reviews count (the site shows stars from three that count) and
--      how many reviews have each number of stars.
--   4) Notifications: the pro hears at once that a review came and when they will see it; the client, the pro and the
--      office hear when it goes public; the client hears when the pro replies. Every link opens the page about it.
--   5) One report per review per person.

-- 1. -----------------------------------------------------------------------------------------------------------------
alter table public.reviews add column if not exists overall smallint check (overall between 1 and 5);
alter table public.reviews
  alter column punctuality drop not null, alter column workmanship drop not null, alter column cleanliness drop not null,
  alter column communication drop not null, alter column pricing drop not null;
alter table public.reviews drop constraint if exists reviews_has_score;
alter table public.reviews add constraint reviews_has_score check (overall is not null
  or (punctuality is not null and workmanship is not null and cleanliness is not null and communication is not null and pricing is not null));
-- The "now public" notes went out (reviews public before this migration count as told).
alter table public.reviews add column if not exists public_noted boolean not null default false;
update public.reviews set public_noted = true where publish_at <= now() and not public_noted;

-- A review's score: the overall stars, or (older reviews) the average of the skills it has.
create or replace function public.review_score(r public.reviews) returns numeric
language sql immutable as $$
  select coalesce(r.overall::numeric,
    (select avg(x) from unnest(array[r.punctuality, r.workmanship, r.cleanliness, r.communication, r.pricing]::numeric[]) x))
$$;

-- What a client sends is checked against the job (an API caller only: the platform's own inserts are trusted).
-- Runs before reviews_clean and reviews_publish (triggers fire in name order), so "both rated" can still publish it now.
create or replace function public.review_check_insert() returns trigger
language plpgsql set search_path = public as $$
declare b record;
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  select id, client_id, pro_id, company_id, service_id, tier, status, client_confirmed_at into b
    from public.bookings where id = new.booking_id;
  if b.id is null or b.pro_id is null or b.client_id is distinct from auth.uid() or new.client_id is distinct from auth.uid() then
    raise exception 'not your job' using errcode = '42501';
  end if;
  if b.status <> 'done' then raise exception 'the job is not finished yet'; end if;
  if b.client_confirmed_at is null then raise exception 'confirm the job first'; end if;
  if new.overall is null then raise exception 'choose a star rating'; end if;
  new.pro_id := b.pro_id; new.company_id := b.company_id; new.service_id := b.service_id; new.tier := coalesce(b.tier, 'standard');
  if b.company_id is null then new.office_score := null; end if;
  -- First name and the initial of the last name, as the form says (also for a pro who reviews as a client: a pro's
  -- public name is their full display name).
  new.author_name := coalesce((select nullif(regexp_replace(btrim(pf.full_name), '^(\S+)\s.*?(\S)\S*$', '\1 \2.'), '')
                                 from public.profiles pf where pf.id = auth.uid()), public.public_name(auth.uid()), 'Client');
  new.created_at := now(); new.publish_at := now() + interval '14 days';
  new.updated_once := false; new.public_noted := false;
  return new;
end;
$$;
drop trigger if exists reviews_a_check on public.reviews;
create trigger reviews_a_check before insert on public.reviews for each row execute function public.review_check_insert();

-- 2. Fair counting -----------------------------------------------------------------------------------------------------
-- Only public reviews are compared, on both sides: a review nobody can read yet changes no one's weight.
drop function if exists public.review_devs(uuid);
create function public.review_devs(cid uuid)
returns table (id uuid, pro_id uuid, s numeric, dev numeric, resolved boolean)
language sql stable security definer set search_path = public as $$
  select r.id, r.pro_id, public.review_score(r), case when o.n >= 3 then public.review_score(r) - o.m end, r.resolved
  from public.reviews r
  left join lateral (
    select count(*) filter (where x.weight > 0) as n, sum(x.weight * public.review_score(x)) / nullif(sum(x.weight), 0) as m from public.reviews x
    where x.pro_id = r.pro_id and x.client_id <> r.client_id and not x.hidden and x.publish_at <= now()
  ) o on true
  where r.client_id = cid and not r.hidden and r.publish_at <= now()
$$;
revoke execute on function public.review_devs(uuid) from public, anon, authenticated;

create or replace function public.review_recalc_client(cid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  k int; mean_dev numeric; praised int; praised_only int; trashed int; flag text;
begin
  -- Patterns are about different pros: two reviews of one pro (two jobs) are one opinion about that pro.
  -- "competitor": praises one pro and gives two or more DIFFERENT other pros 2 stars or less; "harsh" / "praise": far
  -- below / above everyone else on average over three or more different comparable pros.
  -- A pro praised for one job and marked low for another counts on both sides, but never as one of their own "other"
  -- pros: praise for a pro, then low marks for that pro and one more, is no pattern (Codex Part 6 review 10).
  select count(*) filter (where t.pd is not null), avg(t.pd), count(*) filter (where t.pr), count(*) filter (where t.pr and not t.tr),
         count(*) filter (where t.tr)
    into k, mean_dev, praised, praised_only, trashed
  from (select d.pro_id, avg(d.dev) as pd, bool_or(d.s >= 4.5) as pr, bool_or(d.s <= 2 and d.dev <= -2) as tr
        from public.review_devs(cid) d group by d.pro_id) t;

  flag := case
    -- a praised pro who is not among the low-marked ones and two low-marked pros, or a praised pro who is and two more
    when (praised_only >= 1 and trashed >= 2) or (praised >= 1 and trashed >= 3) then 'competitor'
    when k >= 3 and mean_dev <= -1.5 then 'harsh'
    when k >= 3 and mean_dev >= 1.5 then 'praise'
  end;

  update public.reviews r set weight = v.w, weight_reason = v.why, needs_review = coalesce(v.why in ('competitor', 'harsh', 'praise'), false)
  from (
    select d.id,
      case when flag = 'competitor' then 'competitor'
           when flag = 'harsh' and d.dev <= -1.5 then 'harsh'
           when flag = 'praise' and d.dev >= 1.5 then 'praise'
           when d.resolved and d.s <= 3 then 'resolved' end as why,
      case when flag = 'competitor' then 0
           when flag = 'harsh' and d.dev <= -1.5 then 0.25
           when flag = 'praise' and d.dev >= 1.5 then 0.25
           when d.resolved and d.s <= 3 then 0.5 else 1 end as w
    from public.review_devs(cid) d
  ) v
  where r.id = v.id and not r.weight_by_admin
    and (r.weight, r.weight_reason) is distinct from (v.w, v.why);
end;
$$;
revoke execute on function public.review_recalc_client(uuid) from public, anon, authenticated;

-- Weights from before: reviews not public yet start again at full weight (they are weighed when they go public).
update public.reviews set weight = 1, weight_reason = null, needs_review = false
 where publish_at > now() and not weight_by_admin and (weight <> 1 or weight_reason is not null or needs_review);
do $$ declare c uuid; begin
  for c in select distinct client_id from public.reviews loop perform public.review_recalc_client(c); end loop;
end $$;

drop trigger if exists reviews_weights on public.reviews;
create trigger reviews_weights after insert or update of overall, punctuality, workmanship, cleanliness, communication, pricing, hidden, resolved, publish_at
  on public.reviews for each row execute function public.review_weights_trigger();

-- Each change that bears on weights is stamped (stars, hidden or shown again, a problem resolved, the day it goes public,
-- gone public, an admin's decision): the review upkeep (below) weighs again every client such a change of the last half
-- hour concerns. Two changes saved at the same moment (two pros rating one client, two reviews of one pro hidden at
-- once) are each weighed without the other: the upkeep weighs with both in view (Codex Part 6 reviews 11 and 12). The
-- stamp is the database's own: a value sent with a review is not kept.
alter table public.reviews add column if not exists changed_at timestamptz;
create index if not exists reviews_changed_at on public.reviews (changed_at);
create or replace function public.reviews_stamp_change() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT'
     or (new.overall, new.punctuality, new.workmanship, new.cleanliness, new.communication, new.pricing, new.hidden, new.resolved,
         new.publish_at, new.public_noted, new.weight_by_admin)
        is distinct from (old.overall, old.punctuality, old.workmanship, old.cleanliness, old.communication, old.pricing, old.hidden,
         old.resolved, old.publish_at, old.public_noted, old.weight_by_admin)
     or (new.weight_by_admin and new.weight is distinct from old.weight) then
    new.changed_at := now();
  else
    new.changed_at := old.changed_at;
  end if;
  return new;
end;
$$;
drop trigger if exists reviews_z_stamp on public.reviews;
create trigger reviews_z_stamp before insert or update on public.reviews for each row execute function public.reviews_stamp_change();

-- Clients whose weighing had to be left for later (a review it had to change was held by someone else right then): the
-- review upkeep weighs them on its next run, however long ago that was (Codex Part 6 review 13). Only ever added to,
-- with no unique key, so adding a client never waits for anyone.
create table if not exists public.review_weigh_due (client_id uuid not null, at timestamptz not null default now());
create index if not exists review_weigh_due_client on public.review_weigh_due (client_id);
alter table public.review_weigh_due enable row level security;
revoke all on public.review_weigh_due from public, anon, authenticated;

-- Weighs one client again, waiting at most a moment for a review someone else holds: when that is not enough, nothing of
-- this weighing is kept, the client goes on the list above and the change behind it goes through. Two people changing
-- reviews of one client at the same moment (two admins hiding two of their low marks), each weighing the client while
-- the other holds a review it changes, so never wait for each other in a circle, which ended one of the two changes
-- with an error (Codex Part 6 review 13). The weighing changes only the reviews whose weight changes, as before.
create or replace function public.review_weigh(c uuid) returns boolean
language plpgsql security definer set search_path = public set lock_timeout = '50ms' as $$
begin
  -- (a client on the list who is weighed now leaves it; if the weighing does not go through, they are put back)
  delete from public.review_weigh_due where client_id = c;
  perform public.review_recalc_client(c);
  return true;
exception when lock_not_available or deadlock_detected then
  insert into public.review_weigh_due (client_id) values (c);
  return false;
end;
$$;
revoke execute on function public.review_weigh(uuid) from public, anon, authenticated;

-- The weighing right after a change: every client of the same pro and the client, in client order, each waiting at most a
-- moment for a review someone else holds (review_weigh above). Inside the review upkeep it waits for the upkeep's own
-- weighing at its end (below).
create or replace function public.review_weights_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  if current_setting('nf.review_upkeep', true) = 'on' then return null; end if;
  for c in select distinct client_id from public.reviews where pro_id = new.pro_id or client_id = new.client_id order by 1 loop
    perform public.review_weigh(c);
  end loop;
  return null;
end;
$$;

-- Ratings: as before, plus how many reviews count (weight above 0) and how many have each number of stars.
-- A skill's average counts only the reviews that rated that skill.
create or replace view public.pro_stats with (security_invoker = true) as
with pub as (
  select r.*, public.review_score(r) as s from public.reviews r where r.publish_at <= now() and not r.hidden
)
select p.id as pro_id,
       count(r.id) as reviews,
       round(sum(r.weight * r.s) / nullif(sum(r.weight), 0), 2) as rating,
       round(sum(r.weight * r.punctuality) / nullif(sum(r.weight) filter (where r.punctuality is not null), 0) * 20) as punctuality,
       round(sum(r.weight * r.workmanship) / nullif(sum(r.weight) filter (where r.workmanship is not null), 0) * 20) as workmanship,
       round(sum(r.weight * r.cleanliness) / nullif(sum(r.weight) filter (where r.cleanliness is not null), 0) * 20) as cleanliness,
       round(sum(r.weight * r.communication) / nullif(sum(r.weight) filter (where r.communication is not null), 0) * 20) as communication,
       round(sum(r.weight * r.pricing) / nullif(sum(r.weight) filter (where r.pricing is not null), 0) * 20) as pricing,
       (select coalesce(sum(jobs_count), 0) from public.pro_services ps where ps.pro_id = p.id) as jobs,
       count(r.id) filter (where r.weight < 1) as not_full,
       round((3 * 4.2 + coalesce(sum(r.weight * r.s), 0)) / (3 + coalesce(sum(r.weight), 0)), 3) as rank_score,
       count(r.id) filter (where r.weight > 0) as counted,
       count(r.id) filter (where round(r.s) = 5) as stars5,
       count(r.id) filter (where round(r.s) = 4) as stars4,
       count(r.id) filter (where round(r.s) = 3) as stars3,
       count(r.id) filter (where round(r.s) = 2) as stars2,
       count(r.id) filter (where round(r.s) = 1) as stars1
from public.pros p
left join pub r on r.pro_id = p.id
group by p.id;
grant select on public.pro_stats to anon, authenticated;

-- Job history: the rating of each job's review (the overall stars, or the old skills' average).
create or replace function public.pro_jobs(p uuid, lim integer DEFAULT 40)
 RETURNS TABLE(id uuid, day date, service_id text, rating numeric, review text, author text, before_urls text[], after_urls text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select b.id, (coalesce(b.starts_at, b.created_at) at time zone 'America/Los_Angeles')::date, b.service_id,
    round(public.review_score(r), 1), left(r.body, 500), r.author_name,
    array(select ph.url from public.pro_photos ph where ph.booking_id = b.id and ph.kind = 'before' and ph.public and not ph.client_hidden order by ph.created_at),
    array(select ph.url from public.pro_photos ph where ph.booking_id = b.id and ph.kind = 'after' and ph.public and not ph.client_hidden order by ph.created_at)
  from public.bookings b
  left join public.reviews r on r.booking_id = b.id and r.publish_at <= now() and not r.hidden
  where b.pro_id = p and b.status = 'done' and exists (select 1 from public.pros x where x.id = p and x.status in ('verified', 'pending'))
  order by 2 desc limit least(greatest(lim, 1), 100);
$function$;

-- A reply: one, calm, after an hour when the rating is low; its time is the database's.
create or replace function public.reply_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.reviews;
begin
  select * into r from public.reviews where id = new.review_id;
  if public.review_score(r) < 3 and now() < r.created_at + interval '1 hour' then
    raise exception 'cool-off: you can reply 1 hour after a low rating';
  end if;
  new.author_id := auth.uid(); new.created_at := now(); new.publish_at := now(); new.edited := false;
  return new;
end;
$$;

-- One update after the problem was solved: the overall stars again, the skills optional, and the words can be
-- replaced or cleared (an empty text removes the old words).
drop function if exists public.update_review_after_fix(uuid, int, int, int, int, int, text);
create or replace function public.update_review_after_fix(b_id uuid, stars int, words text default null,
  s1 int default null, s2 int default null, s3 int default null, s4 int default null, s5 int default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reviews;
begin
  select * into r from public.reviews where booking_id = b_id and client_id = auth.uid() for update;
  if r.id is null then raise exception 'no review'; end if;
  if r.updated_once then raise exception 'already updated'; end if;
  if not exists (select 1 from public.problems pr where pr.booking_id = b_id and pr.status = 'resolved') then raise exception 'no solved problem'; end if;
  if stars is null or stars not between 1 and 5
     or exists (select 1 from unnest(array[s1, s2, s3, s4, s5]) x where x is not null and x not between 1 and 5) then
    raise exception 'bad rating';
  end if;
  update public.reviews set overall = stars, punctuality = s1, workmanship = s2, cleanliness = s3, communication = s4, pricing = s5,
    body = left(nullif(btrim(coalesce(words, '')), ''), 2000), resolved = true, updated_once = true where id = r.id;
  perform public.notify(r.pro_id, 'A client updated the review after the problem was solved.', '/account/reviews');
end;
$$;
revoke execute on function public.update_review_after_fix(uuid, int, text, int, int, int, int, int) from public, anon;
grant execute on function public.update_review_after_fix(uuid, int, text, int, int, int, int, int) to authenticated, service_role;

-- 3. Notifications -------------------------------------------------------------------------------------------------------
-- A new review: the pro learns it came and when they will see it (double-blind: not what it says). A reply: the client.
create or replace function public.review_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.reviews;
begin
  if tg_table_name = 'reviews' then
    if new.publish_at > now() then
      perform public.notify(new.pro_id, format('%s left a review for the job. You will see it when you rate the client too, or on %s.',
        new.author_name, to_char(new.publish_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD')), '/orders/' || new.booking_id);
    end if;
  else
    select * into r from public.reviews where id = new.review_id;
    perform public.notify(r.client_id, format('%s replied to your review.', coalesce(public.public_name(new.author_id), 'The pro')),
      '/orders/' || r.booking_id);
  end if;
  return new;
end;
$$;

-- A review goes public (both rated, its 14 days passed, or a moderator showed it again): weights are worked out with
-- it, and the client, the pro and the company office hear about it once.
create or replace function public.review_went_public(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reviews; c uuid; who text; st int;
begin
  update public.reviews set public_noted = true
   where id = rid and not public_noted and publish_at <= now() and not hidden
  returning * into r;
  if r.id is null then return; end if;
  -- (inside the review upkeep, its own weighing at its end weighs them: below)
  if coalesce(current_setting('nf.review_upkeep', true), '') <> 'on' then
    for c in select distinct x.client_id from public.reviews x where x.pro_id = r.pro_id or x.client_id = r.client_id order by 1 loop
      perform public.review_weigh(c);
    end loop;
  end if;
  st := round(public.review_score(r));
  who := coalesce(public.public_name(r.pro_id), 'your pro');
  perform public.notify(r.client_id, format('Your review of %s is now public.', who), '/orders/' || r.booking_id);
  perform public.notify(r.pro_id, format('The review from %s is now public: %s of 5 stars. You can reply once.', r.author_name, st), '/account/reviews');
  if r.company_id is not null then
    perform public.notify(m.profile_id, format('New public review of %s: %s of 5 stars.', who, st), '/business#reviews')
      from public.company_members m where m.company_id = r.company_id and m.role in ('owner', 'manager') and m.profile_id <> r.pro_id;
  end if;
end;
$$;
revoke execute on function public.review_went_public(uuid) from public, anon, authenticated;

create or replace function public.reviews_public_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.publish_at <= now() and not new.public_noted and not new.hidden then perform public.review_went_public(new.id); end if;
  return null;
end;
$$;
drop trigger if exists reviews_public on public.reviews;
create trigger reviews_public after insert or update of publish_at, hidden on public.reviews
  for each row execute function public.reviews_public_trigger();

-- Reviews whose 14 days passed: every 15 minutes (pg_cron), as the booking upkeep does. Also a review and the pro's
-- rating of the client saved at the same moment (each missed the other, so neither made the review public): it goes
-- public now, as it would have.
create or replace function public.review_upkeep() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; c uuid; was text := current_setting('nf.review_upkeep', true);
begin
  -- While the upkeep runs, the review triggers leave the weighing to its end (review_weights_trigger and
  -- review_went_public above); the mark is put back as it was when the upkeep ends (an error undoes it with the rest).
  -- It is set here with set_config: a custom setting in the function's own SET clause needs a superuser, and the live
  -- database's owner is not one ("permission denied to set parameter").
  perform set_config('nf.review_upkeep', 'on', true);
  -- Review by review, leaving out one someone holds right now (the next run takes it).
  for r in select x.id from public.reviews x
            where x.publish_at > now() and not x.hidden and not x.public_noted
              and exists (select 1 from public.client_ratings c where c.booking_id = x.booking_id)
            order by x.id for update of x skip locked loop
    update public.reviews set publish_at = now() where id = r.id;
    n := n + 1;
  end loop;
  for r in select id from public.reviews where not public_noted and publish_at <= now() and not hidden
            order by publish_at limit 500 for update skip locked loop
    perform public.review_went_public(r.id);
    n := n + 1;
  end loop;
  -- The weighing: every client that a change of the last half hour concerns (the same pro or the same client, as after
  -- each change) is weighed again with every review in view, also for the reviews this run made public. Two changes
  -- saved at the same moment were each weighed without the other: here they are weighed with both (Codex Part 6 review
  -- 11). The upkeep waits at most a moment for a review someone else holds: a client with a review held right now is put
  -- on the list of clients left for later (review_weigh above), so the upkeep and a person changing a review never wait
  -- for each other in a circle (Codex Part 6 review 12). Every client on that list is weighed too, also after the half
  -- hour has passed, so a client left out on two runs in a row is never lost (Codex Part 6 review 13).
  for c in select x.client_id from public.reviews x
            where x.pro_id in (select y.pro_id from public.reviews y where y.changed_at > now() - interval '30 minutes')
               or x.client_id in (select y.client_id from public.reviews y where y.changed_at > now() - interval '30 minutes')
           union
           select d.client_id from public.review_weigh_due d
           order by 1 loop
    perform public.review_weigh(c);
  end loop;
  perform set_config('nf.review_upkeep', coalesce(was, ''), true);
  return n;
end;
$$;
revoke execute on function public.review_upkeep() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'review-upkeep';
  perform cron.schedule('review-upkeep', '*/15 * * * *', 'select public.review_upkeep()');
exception when others then raise notice 'pg_cron is not available here: run public.review_upkeep() by hand';
end $$;

-- The 5-day self-confirm tells the client: the job counts as complete and they can rate it.
create or replace function public.auto_confirm_done() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  -- Job by job in id order, leaving out a job another step holds right now (the next run takes it): the payment
  -- reminders (0076, run at the same minute) lock jobs in id order too, so the two never wait for each other in a
  -- circle (Codex Part 6 review 9).
  for r in select b.id, b.client_id, b.pro_id from public.bookings b
            where b.status = 'done' and b.client_confirmed_at is null and b.done_at < now() - interval '5 days'
              and not exists (select 1 from public.problems p where p.booking_id = b.id and p.status = 'open')
            order by b.id for update of b skip locked loop
    -- The list above was read when the run began. A problem reported while the earlier jobs were being confirmed is
    -- seen here, once the job is held (from now on a new report on it waits for this run): the job is left as it is
    -- (Codex Part 6 review 10).
    if exists (select 1 from public.problems p where p.booking_id = r.id and p.status = 'open') then continue; end if;
    update public.bookings set client_confirmed_at = now(), auto_confirmed = true where id = r.id;
    insert into public.booking_events (booking_id, actor_id, type) values (r.id, r.client_id, 'auto_confirmed');
    perform public.notify(r.client_id, format('Your job with %s now counts as complete: it was marked done 5 days ago and no problem was reported. You can rate the work.',
      coalesce(public.public_name(r.pro_id), 'your pro')), '/orders/' || r.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Emails: review notes for the pro open their reviews page; that page is emailed too.
create or replace function public.notifications_email() returns trigger
language plpgsql security definer set search_path = public as $$
declare url text; secret text; em text; p public.profiles;
begin
  select value into url from public.app_config where key = 'notify_url';
  select value into secret from public.app_config where key = 'notify_secret';
  if url is null or secret is null then return null; end if;
  if not (new.link like '/messages/%' or new.link like '/orders/%' or new.link like '/invoice/%'
          or new.link in ('/admin', '/business', '/business#reviews', '/pro', '/account/reviews') or new.body = 'New booking request.') then return null; end if;
  select * into p from public.profiles where id = new.user_id;
  if p.id is null or not p.email_notify or public.in_quiet_hours(p.quiet_from, p.quiet_to) then return null; end if;
  if new.link like '/messages/%' and exists (select 1 from public.notifications n where n.user_id = new.user_id and n.link = new.link
       and n.emailed and n.id <> new.id and n.created_at > now() - interval '15 minutes') then return null; end if;
  select email into em from auth.users where id = new.user_id;
  if em is null then return null; end if;
  begin
    perform net.http_post(url := url, headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret),
      body := jsonb_build_object('to', em, 'name', coalesce(p.full_name, ''), 'lang', p.lang, 'body', new.body, 'link', coalesce(new.link, '/account')));
    update public.notifications set emailed = true where id = new.id;
  exception when others then null;
  end;
  return null;
end;
$$;

-- 4. One open report per review per person (repeated open reports from the same person become one; a report the
--    moderator already decided stays in the history) ---------------------------------------------------------------------
delete from public.review_reports a using public.review_reports b
 where a.review_id = b.review_id and a.reporter_id = b.reporter_id and a.id > b.id and a.status = 'open' and b.status = 'open';
create unique index if not exists review_reports_once on public.review_reports (review_id, reporter_id) where status = 'open';

-- 5. Hiding a review from the admin page is one step (Codex Part 6 review 14): the review is hidden and its case closed
--    together, so a hidden review never stays in the queue of suspicious patterns (needs_review) and a report is never
--    closed with its review still shown. A review taken from the queue keeps the admin's word on its weight, as the
--    "keep" decision does; the report it came from, and any other open report of the review, is closed as upheld. Any
--    error leaves all of it as it was.
create or replace function public.admin_review_hide(rid uuid, report bigint default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.reviews set hidden = true, weight_by_admin = weight_by_admin or needs_review, needs_review = false where id = rid;
  if not found then raise exception 'no such review'; end if;
  update public.review_reports set status = 'upheld' where review_id = rid and (status = 'open' or id = report);
end;
$$;
revoke execute on function public.admin_review_hide(uuid, bigint) from public, anon;
grant execute on function public.admin_review_hide(uuid, bigint) to authenticated, service_role;

-- A report about a review the moderator already hid is not taken (one sent from a page opened before the hide): its
-- case is closed, and a new open report would put the hidden review back in the admin's queue. The review is held while
-- this is checked, so a report and the hide never cross: a report sent while the review is being hidden waits and is
-- refused, and a hide that comes while a report is being sent waits and closes it too (Codex Part 6 review 15).
create or replace function public.review_report_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.reviews r where r.id = new.review_id and not r.hidden for share;
  if not found then raise exception 'review hidden: a moderator already hid this review'; end if;
  return new;
end;
$$;
revoke execute on function public.review_report_before() from public, anon, authenticated;
drop trigger if exists review_report_before on public.review_reports;
create trigger review_report_before before insert on public.review_reports for each row execute function public.review_report_before();
