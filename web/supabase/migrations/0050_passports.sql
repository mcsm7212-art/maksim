-- Stage 3 "Two passports": the pro's passport (numbers from finished jobs), reminders in "My home",
-- reviews from past clients on a separate shelf, and one rating update after a problem was solved.

-- 2) Reviews from past clients (work done before or outside NovaFides). A separate shelf: never part of the rating.
create table if not exists public.outside_reviews (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid not null references public.pros (id) on delete cascade,
  client_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  author_name text not null default 'Client',
  rating smallint not null check (rating between 1 and 5),
  job text not null check (char_length(job) between 3 and 200),
  body text check (char_length(body) <= 1000),
  job_year int check (job_year between 1990 and 2100),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (pro_id, client_id), check (pro_id <> client_id)
);
create index if not exists outside_reviews_pro_idx on public.outside_reviews (pro_id, created_at desc);
alter table public.outside_reviews enable row level security;
drop policy if exists outside_reviews_read on public.outside_reviews;
create policy outside_reviews_read on public.outside_reviews for select using (not hidden or client_id = auth.uid() or public.is_admin());
drop policy if exists outside_reviews_admin on public.outside_reviews;
create policy outside_reviews_admin on public.outside_reviews for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists outside_reviews_own_delete on public.outside_reviews;
create policy outside_reviews_own_delete on public.outside_reviews for delete using (client_id = auth.uid() or public.is_admin());
grant select, delete on public.outside_reviews to authenticated;
grant select on public.outside_reviews to anon;
grant update (hidden) on public.outside_reviews to authenticated;

create or replace function public.add_outside_review(p uuid, stars int, what text, words text default null, yr int default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); nm text; rid uuid; parts text[];
begin
  if me is null then raise exception 'sign in first'; end if;
  if me = p then raise exception 'own profile'; end if;
  if not exists (select 1 from public.pros x where x.id = p and x.status = 'verified' and x.is_demo is not true) then raise exception 'pro not found'; end if;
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
$$;
grant execute on function public.add_outside_review(uuid, int, text, text, int) to authenticated;

-- 1) Pro passport: built only from finished jobs. No client names, addresses or prices.
create or replace function public.pro_passport(p uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not exists (select 1 from public.pros x where x.id = p and x.status = 'verified' and x.is_demo is not true) then null else jsonb_build_object(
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
$$;
grant execute on function public.pro_passport(uuid) to anon, authenticated;

-- 3) One rating update after the problem with the job was solved.
create or replace function public.update_review_after_fix(b_id uuid, s1 int, s2 int, s3 int, s4 int, s5 int, words text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reviews;
begin
  select * into r from public.reviews where booking_id = b_id and client_id = auth.uid();
  if r.id is null then raise exception 'no review'; end if;
  if r.updated_once then raise exception 'already updated'; end if;
  if not exists (select 1 from public.problems pr where pr.booking_id = b_id and pr.status = 'resolved') then raise exception 'no solved problem'; end if;
  if least(s1, s2, s3, s4, s5) < 1 or greatest(s1, s2, s3, s4, s5) > 5 then raise exception 'bad rating'; end if;
  update public.reviews set punctuality = s1, workmanship = s2, cleanliness = s3, communication = s4, pricing = s5,
    body = coalesce(nullif(btrim(coalesce(words, '')), ''), body), resolved = true, updated_once = true where id = r.id;
  perform public.notify(r.pro_id, 'A client updated the review after the problem was solved.', '/account/reviews');
end;
$$;
grant execute on function public.update_review_after_fix(uuid, int, int, int, int, int, text) to authenticated;

-- 4) "My home" reminders: "check the water heater in a year". Shown on the page; a notification on the day.
create table if not exists public.home_reminders (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  booking_id uuid references public.bookings (id) on delete set null,
  title text not null check (char_length(title) between 2 and 160),
  due date not null,
  notified boolean not null default false,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists home_reminders_user_idx on public.home_reminders (user_id, due);
create index if not exists home_reminders_due_idx on public.home_reminders (due) where not notified and done_at is null;
alter table public.home_reminders enable row level security;
drop policy if exists home_reminders_own on public.home_reminders;
create policy home_reminders_own on public.home_reminders for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.home_reminders to authenticated;

create or replace function public.home_reminders_before() returns trigger
language plpgsql as $$
begin
  if (select count(*) from public.home_reminders where user_id = new.user_id and done_at is null) >= 30 then raise exception 'reminder limit: 30'; end if;
  return new;
end;
$$;
drop trigger if exists home_reminders_before on public.home_reminders;
create trigger home_reminders_before before insert on public.home_reminders for each row execute function public.home_reminders_before();

create or replace function public.send_due_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  for r in select id, user_id, title from public.home_reminders
           where not notified and done_at is null and due <= (now() at time zone 'America/Los_Angeles')::date limit 500 loop
    perform public.notify(r.user_id, 'Home reminder: ' || r.title, '/my-home#reminders');
    update public.home_reminders set notified = true where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.send_due_reminders() from public, anon, authenticated;

-- Once a day at 9:00 Bay Area time (16:00/17:00 UTC), when the database has a scheduler.
do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'home-reminders';
  perform cron.schedule('home-reminders', '0 17 * * *', 'select public.send_due_reminders()');
exception when others then raise notice 'pg_cron is not available here: reminders show on the page only';
end $$;
