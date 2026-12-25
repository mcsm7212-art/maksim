-- 0101: "Whom would you recommend?" and questions that wait for an answer (Part 12, package 5).
--
--  1. A client who turned neighbors on asks the neighbors of their own city whom they recommend. The answer is a pro of this
--     site: nobody advertises themselves there, pros and companies answer in Questions.
--  2. The pro's page says how many neighbors recommend the pro and from which cities: numbers only, never a name.
--  3. Once a day a pro hears that questions in their trade wait for an answer, and a neighbor that others ask for advice.
--  4. Both new records can be reported, removed with a reason and put back like every other one (0094).
--  5. Closing an account takes both with it.
--  6. Nobody learns anything about another person by writing in that person's name.

-- 1. Neighbors of one city -----------------------------------------------------------------------------------------------

-- The cities of the site, the same list as in web/lib/areas.ts (tests/run.sh compares the two). A neighbor's city stands on
-- the page of every pro they recommend, so it is one of these and never words of their own.
create or replace function public.site_cities() returns text[]
language sql immutable as $$
  select array['San Francisco', 'Daly City', 'South San Francisco', 'San Bruno', 'Millbrae', 'Burlingame', 'San Mateo', 'Foster City', 'Belmont', 'San Carlos', 'Redwood City', 'Menlo Park',
    'Palo Alto', 'Los Altos', 'Mountain View', 'Sunnyvale', 'Santa Clara', 'Cupertino', 'San Jose', 'Milpitas', 'Fremont', 'Hayward', 'Oakland', 'Half Moon Bay'];
$$;
-- A city as the site writes it; null when it is none of them.
create or replace function public.site_city(t text) returns text
language sql immutable set search_path = public as $$
  select c from unnest(public.site_cities()) c where lower(c) = lower(btrim(t));
$$;
revoke all on function public.site_cities() from public, anon, authenticated;
revoke all on function public.site_city(text) from public, anon, authenticated;

-- How many times somebody did a thing on a day (Pacific time). What was deleted since still counts: the limits are there for
-- the neighbors and pros who hear of it.
create table if not exists public.day_counts (
  user_id uuid not null references public.profiles(id) on delete cascade,
  what text not null,
  day date not null,
  n int not null default 1,
  primary key (user_id, what, day));
alter table public.day_counts enable row level security;
revoke all on public.day_counts from anon, authenticated;
-- Counts this one and says how many there are now, in this day and the days - 1 before it.
create or replace function public.count_day(uid uuid, w text, at_ timestamptz, days int default 1) returns int
language plpgsql security definer set search_path = public as $$
declare d date := (at_ at time zone 'America/Los_Angeles')::date;
begin
  delete from public.day_counts c where c.user_id = uid and c.day < d - 30;
  insert into public.day_counts (user_id, what, day) values (uid, w, d) on conflict (user_id, what, day) do update set n = day_counts.n + 1;
  return (select sum(c.n)::int from public.day_counts c where c.user_id = uid and c.what = w and c.day > d - days and c.day <= d);
end;
$$;
revoke all on function public.count_day(uuid, text, timestamptz, int) from public, anon, authenticated;

-- The city of my settings: one of the site's, and named anew three times a week at most, for its neighbors' questions open with it.
create or replace function public.neighbor_city_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if btrim(coalesce(new.city, '')) = '' then new.city := null; return new; end if;
  new.city := public.site_city(new.city);
  if new.city is null then raise exception 'neighbors: no such city'; end if;
  return new;
end;
$$;
revoke all on function public.neighbor_city_guard() from public, anon, authenticated;
create or replace trigger neighbor_settings_city before insert or update of city on public.neighbor_settings for each row execute function public.neighbor_city_guard();
-- (counted when the row is written: starting over, or two requests at one moment, do not get around it)
create or replace function public.neighbor_city_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or new.city is null or (tg_op = 'UPDATE' and new.city is not distinct from old.city) then return null; end if;
  if public.count_day(new.user_id, 'neighbor_city', now(), 7) > 3 then raise exception 'neighbors limit: 3 cities per week'; end if;
  return null;
end;
$$;
revoke all on function public.neighbor_city_count() from public, anon, authenticated;
create or replace trigger neighbor_settings_city_count after insert or update of city on public.neighbor_settings for each row execute function public.neighbor_city_count();

-- A client who turned neighbors on and named a city.
create or replace function public.open_neighbor(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.neighbor_settings s where s.user_id = uid and s.open and public.site_city(s.city) is not null)
     and not exists (select 1 from public.pros where id = uid)
     and not exists (select 1 from public.company_members where profile_id = uid)
     and not exists (select 1 from public.companies where owner_id = uid);
$$;
-- Two such clients of the same city, each within the reach the other chose; and the same with no block between them.
create or replace function public.near_by(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select x <> y and exists (
      select 1 from public.neighbor_settings a, public.neighbor_settings b
       where a.user_id = x and b.user_id = y and lower(a.city) = lower(b.city) and public.neighbor_reach(a, b) and public.neighbor_reach(b, a))
    and public.open_neighbor(x) and public.open_neighbor(y);
$$;
create or replace function public.city_neighbors(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.near_by(x, y) and not public.blocked_between(x, y);
$$;
-- asked about any two people they would tell who is open and who blocked whom (the first of them, 0094, was open to everybody)
revoke all on function public.neighbors_match(uuid, uuid) from public, anon, authenticated;
revoke all on function public.open_neighbor(uuid) from public, anon, authenticated;
revoke all on function public.near_by(uuid, uuid) from public, anon, authenticated;
revoke all on function public.city_neighbors(uuid, uuid) from public, anon, authenticated;

-- The list of neighbors to talk to, as before (0015), and one more than the two hundred the page shows: it says when there are more.
create or replace function public.my_neighbors(lim int default 60)
returns table (user_id uuid, name text, city text, street text, interests text[], about text)
language sql stable security definer set search_path = public as $$
  select b.user_id, public.public_name(b.user_id), b.city,
    case when a.street is not null and lower(trim(a.street)) = lower(trim(b.street)) and lower(a.city) = lower(b.city) then b.street end,
    b.interests, b.about
  from public.neighbor_settings a join public.neighbor_settings b on b.user_id <> a.user_id
  where a.user_id = auth.uid() and public.neighbors_match(a.user_id, b.user_id)
  order by (lower(b.city) = lower(a.city)) desc, b.updated_at desc
  limit least(coalesce(lim, 60), 201);
$$;
revoke all on function public.my_neighbors(int) from public, anon;
grant execute on function public.my_neighbors(int) to authenticated;

create table if not exists public.neighbor_asks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null default '',
  city text not null default '',
  trade text constraint neighbor_asks_trade_check check (trade in ('plumbing', 'electrical', 'handyman', 'construction')),
  body text not null constraint neighbor_asks_body_check check (char_length(btrim(body)) >= 5 and char_length(body) <= 300),
  found_at timestamptz,
  hidden_at timestamptz,
  created_at timestamptz not null default now());
create index if not exists neighbor_asks_city on public.neighbor_asks (lower(city), created_at desc) where hidden_at is null;
create index if not exists neighbor_asks_user on public.neighbor_asks (user_id, created_at desc);

-- One row: this person recommends this pro, in answer to a question or by the button on the pro's page (no question, no words).
create table if not exists public.neighbor_recs (
  id bigint generated always as identity primary key,
  ask_id uuid references public.neighbor_asks(id) on delete set null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null default '',
  pro_id uuid not null references public.pros(id) on delete cascade,
  city text not null default '',
  narrow boolean not null default false, -- its author was open to one street only: nobody else has read the name with it
  note text not null default '' constraint neighbor_recs_note_check check (char_length(note) <= 300),
  hidden_at timestamptz,
  created_at timestamptz not null default now());
create unique index if not exists neighbor_recs_once on public.neighbor_recs (user_id, pro_id, coalesce(ask_id, '00000000-0000-0000-0000-000000000000'::uuid)) where hidden_at is null;
create index if not exists neighbor_recs_ask on public.neighbor_recs (ask_id);
create index if not exists neighbor_recs_pro on public.neighbor_recs (pro_id) where hidden_at is null;
create index if not exists neighbor_recs_removed on public.neighbor_recs (user_id) where hidden_at is not null;

create or replace function public.neighbor_ask_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.open_neighbor(new.user_id) then raise exception 'neighbors: turn it on first'; end if;
  if public.count_day(new.user_id, 'neighbor_ask', new.created_at) > 3 then raise exception 'neighbors limit: 3 questions per day'; end if;
  new.author_name := public.public_name(new.user_id);
  new.city := (select public.site_city(s.city) from public.neighbor_settings s where s.user_id = new.user_id);
  new.found_at := null;
  return new;
end;
$$;
revoke all on function public.neighbor_ask_before() from public, anon, authenticated;
create trigger a_created_at before insert or update on public.neighbor_asks for each row execute function public.keep_created_at();
create trigger b_open_text before insert or update of body on public.neighbor_asks for each row execute function public.open_text_guard('body');
create trigger neighbor_ask_before before insert on public.neighbor_asks for each row execute function public.neighbor_ask_before();

create or replace function public.neighbor_rec_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare k public.neighbor_asks;
begin
  if not public.open_neighbor(new.user_id) then raise exception 'neighbors: turn it on first'; end if;
  if not exists (select 1 from public.pros p where p.id = new.pro_id and p.status = 'verified' and not coalesce(p.is_demo, false)) then raise exception 'neighbors: only a checked pro'; end if;
  perform public.refuse_blocked(new.user_id, new.pro_id);
  -- taken down as a false one: it does not come back by itself (one removed for its words may be written anew)
  if exists (select 1 from public.neighbor_recs r join public.removed_things x on x.what = 'rec' and x.thing_id = r.id::text and x.decision is distinct from 'back' and x.reason in ('spam', 'scam', 'other')
              where r.user_id = new.user_id and r.pro_id = new.pro_id and r.hidden_at is not null) then raise exception 'neighbors: removed by NovaFides'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_neighbor:' || new.user_id::text, 0)); -- two at one moment are counted one after the other
  if public.count_day(new.user_id, 'neighbor_rec', new.created_at) > 10 then raise exception 'neighbors limit: 10 recommendations per day'; end if;
  select public.site_city(s.city), s.scope = 'street' into new.city, new.narrow from public.neighbor_settings s where s.user_id = new.user_id;
  if new.ask_id is null then
    new.note := ''; -- nobody would read the words
  else
    select * into k from public.neighbor_asks where id = new.ask_id and hidden_at is null for share; -- "I found someone" waits for this answer, or the answer for it
    if k.id is null or (k.user_id <> new.user_id and (lower(k.city) <> lower(new.city) or not public.city_neighbors(new.user_id, k.user_id))) then raise exception 'neighbors: no such question'; end if;
    if k.user_id = new.user_id then raise exception 'neighbors: your own question'; end if;
    if k.found_at is not null then raise exception 'neighbors: found already'; end if;
    if (select count(*) from public.neighbor_recs r where r.ask_id = k.id and r.user_id = new.user_id and r.hidden_at is null) >= 3 then raise exception 'neighbors limit: 3 pros for one question'; end if;
    new.note := btrim(new.note);
  end if;
  new.author_name := public.public_name(new.user_id);
  return new;
end;
$$;
revoke all on function public.neighbor_rec_before() from public, anon, authenticated;
create trigger a_created_at before insert or update on public.neighbor_recs for each row execute function public.keep_created_at();
create trigger b_open_text before insert or update of note on public.neighbor_recs for each row execute function public.open_text_guard('note');
create trigger neighbor_rec_before before insert on public.neighbor_recs for each row execute function public.neighbor_rec_before();

-- The asker hears each answer (several are one notification, 0100), the pro once a day at most; both without a name: the page
-- the asker's note leads to has it, and a closed account leaves none behind.
create or replace function public.neighbor_rec_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare url text := '/pro/' || (select slug from public.pros where id = new.pro_id) || '#neighbors';
begin
  perform public.notify_again(k.user_id, '/neighbors/' || k.id, 'A neighbor recommends a pro to you.', '%s new recommendations from neighbors.')
    from public.neighbor_asks k where k.id = new.ask_id;
  perform pg_advisory_xact_lock(hashtextextended('nf_note:' || new.pro_id::text || ':' || url, 0)); -- two neighbors at one moment: one note
  if not exists (select 1 from public.neighbor_recs r where r.user_id = new.user_id and r.pro_id = new.pro_id and r.id <> new.id)
     and not exists (select 1 from public.notifications n where n.user_id = new.pro_id and n.link = url and n.created_at > now() - interval '1 day') then
    perform public.notify(new.pro_id, format('A neighbor from %s recommends you.', new.city), url);
  end if;
  return new;
end;
$$;
revoke all on function public.neighbor_rec_notify() from public, anon, authenticated;
create trigger neighbor_rec_notify after insert on public.neighbor_recs for each row execute function public.neighbor_rec_notify();

-- A question is deleted: whom its readers recommended stays recommended, without the words that answered the question.
create or replace function public.neighbor_ask_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- (one that was removed stays, unseen: it is not given anew)
  delete from public.neighbor_recs r where r.ask_id = old.id and r.hidden_at is null
     and exists (select 1 from public.neighbor_recs s where s.user_id = r.user_id and s.pro_id = r.pro_id and s.ask_id is null and s.hidden_at is null);
  update public.neighbor_recs set ask_id = null, note = '' where ask_id = old.id;
  return old;
end;
$$;
revoke all on function public.neighbor_ask_gone() from public, anon, authenticated;
create trigger neighbor_ask_gone before delete on public.neighbor_asks for each row execute function public.neighbor_ask_gone();

-- Everybody reads and deletes their own rows; what a neighbor may read of others comes from the functions below. What was
-- removed is read under "Removed posts and comments", and is not deleted to be written again in its place.
alter table public.neighbor_asks enable row level security;
alter table public.neighbor_recs enable row level security;
create policy neighbor_asks_read on public.neighbor_asks for select using (hidden_at is null and (user_id = auth.uid() or public.is_admin()));
create policy neighbor_asks_insert on public.neighbor_asks for insert with check (user_id = auth.uid() and hidden_at is null);
create policy neighbor_asks_delete on public.neighbor_asks for delete using (hidden_at is null and (user_id = auth.uid() or public.is_admin()));
create policy neighbor_recs_read on public.neighbor_recs for select using (hidden_at is null and (user_id = auth.uid() or public.is_admin()));
create policy neighbor_recs_insert on public.neighbor_recs for insert with check (user_id = auth.uid() and hidden_at is null);
create policy neighbor_recs_delete on public.neighbor_recs for delete using (hidden_at is null and (user_id = auth.uid() or public.is_admin()));
revoke all on public.neighbor_asks, public.neighbor_recs from anon, authenticated;
grant select, insert, delete on public.neighbor_asks, public.neighbor_recs to authenticated;

-- How many neighbors would see a question of mine.
create or replace function public.neighbors_near_me() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.neighbor_settings me join public.neighbor_settings s on lower(s.city) = lower(me.city) and s.open
   where me.user_id = auth.uid() and public.city_neighbors(me.user_id, s.user_id);
$$;
revoke all on function public.neighbors_near_me() from public, anon;
grant execute on function public.neighbors_near_me() to authenticated;

-- How a neighbor's recommendation stands before me: 2 with the name; 1 as "a neighbor" (somebody who opened themselves to one
-- street only, and I live elsewhere); 0 not at all: they turned neighbors off, they blocked me, or I blocked them. One given
-- when its author was open to one street only (`narrow`) stays "a neighbor" even when I blocked them: blocking people one by one
-- would tell who it is (not a secret any more once its author opened themselves to the city). One that stood there with the name
-- goes with the block, also when its author hides behind a street later.
create or replace function public.rec_for_me(who uuid, narrow boolean) returns int
language sql stable security definer set search_path = public as $$
  select case when who = auth.uid() or public.is_admin() then 2
              when not public.open_neighbor(who) or exists (select 1 from public.user_blocks b where b.user_id = who and b.blocked_id = auth.uid()) then 0
              when public.near_by(auth.uid(), who) then case when public.i_blocked(who) then 0 else 2 end
              when narrow or not public.i_blocked(who) then 1 else 0 end;
$$;
revoke all on function public.rec_for_me(uuid, boolean) from public, anon, authenticated;

-- The questions I may read, newest first: my own, and those of the neighbors above. One by its id: the owner of the site too.
create or replace function public.neighbor_asks_here(p_id uuid default null, p_lim int default 11)
returns table (id uuid, user_id uuid, name text, city text, trade text, body text, created_at timestamptz, found boolean, mine boolean, recs int, did boolean)
language sql stable security definer set search_path = public as $$
  select k.id, k.user_id, k.author_name, k.city, k.trade, k.body, k.created_at, k.found_at is not null, k.user_id = auth.uid(),
         (select count(*)::int from public.neighbor_recs r join public.pros p on p.id = r.pro_id and p.status = 'verified' where r.ask_id = k.id and r.hidden_at is null and public.rec_for_me(r.user_id, r.narrow) > 0),
         exists (select 1 from public.neighbor_recs r where r.ask_id = k.id and r.user_id = auth.uid() and r.hidden_at is null)
    from public.neighbor_asks k
   where auth.uid() is not null and k.hidden_at is null and (p_id is null or k.id = p_id)
     and (k.user_id = auth.uid()
          or (exists (select 1 from public.neighbor_settings s where s.user_id = auth.uid() and lower(s.city) = lower(k.city)) and public.city_neighbors(auth.uid(), k.user_id))
          or (p_id is not null and public.is_admin()))
   order by k.created_at desc, k.id
   limit least(greatest(coalesce(p_lim, 11), 1), 201);
$$;
revoke all on function public.neighbor_asks_here(uuid, int) from public, anon;
grant execute on function public.neighbor_asks_here(uuid, int) to authenticated;

-- Whom they recommend under a question I may read, or one answer by its number, with the name or without it (rec_for_me).
create or replace function public.ask_recs(p_ask uuid, p_rec bigint default null)
returns table (id bigint, ask_id uuid, pro_id uuid, user_id uuid, name text, note text, created_at timestamptz, mine boolean, had_job boolean)
language sql stable security definer set search_path = public as $$
  select r.id, r.ask_id, r.pro_id, case when v.how = 2 then r.user_id end, case when v.how = 2 then r.author_name end, r.note, r.created_at, r.user_id = auth.uid(),
         exists (select 1 from public.bookings b where b.client_id = r.user_id and b.pro_id = r.pro_id and b.status = 'done')
    from public.neighbor_asks_here(coalesce(p_ask, (select x.ask_id from public.neighbor_recs x where x.id = p_rec)), 1) k
    join public.neighbor_recs r on r.ask_id = k.id and r.hidden_at is null and (p_rec is null or r.id = p_rec) and (p_ask is not null or p_rec is not null)
    join public.pros p on p.id = r.pro_id and p.status = 'verified'
    cross join lateral (select public.rec_for_me(r.user_id, r.narrow) as how) v
   where v.how > 0
   order by r.created_at, r.id;
$$;
revoke all on function public.ask_recs(uuid, bigint) from public, anon;
grant execute on function public.ask_recs(uuid, bigint) to authenticated;

-- "I found someone": the question stays, neighbors are not asked about it any more.
create or replace function public.ask_found(p_ask uuid, yes boolean) returns void
language sql security definer set search_path = public as $$
  update public.neighbor_asks set found_at = case when yes then coalesce(found_at, now()) end where id = p_ask and user_id = auth.uid();
$$;
revoke all on function public.ask_found(uuid, boolean) from public, anon;
grant execute on function public.ask_found(uuid, boolean) to authenticated;

-- 2. The pro's page: how many neighbors, from which cities, and how many of them had a finished job with this pro here -------

-- (Whoever blocked the pro is not counted. Whom the pro blocked still is: a number that goes down with one block names the person.)
create or replace function public.neighbor_recs_of(p_pro uuid) returns table (city text, people int, jobs int)
language sql stable security definer set search_path = public as $$
  with last as (
    select distinct on (r.user_id) r.city, exists (select 1 from public.bookings b where b.client_id = r.user_id and b.pro_id = p_pro and b.status = 'done') as job
      from public.neighbor_recs r
     where r.pro_id = p_pro and r.hidden_at is null and public.open_neighbor(r.user_id) and not exists (select 1 from public.user_blocks b where b.user_id = r.user_id and b.blocked_id = p_pro)
       and exists (select 1 from public.pros p where p.id = p_pro and p.status = 'verified')
     order by r.user_id, r.created_at desc, r.id desc)
  select l.city, count(*)::int, (count(*) filter (where l.job))::int from last l group by l.city order by count(*) desc, l.city;
$$;
revoke all on function public.neighbor_recs_of(uuid) from public;
grant execute on function public.neighbor_recs_of(uuid) to anon, authenticated;
-- Each recommendation behind that number, for the owner of the site only: a false one is removed from there. `counted`: whoever
-- gave it is in the number now.
create or replace function public.votes_of(p_pro uuid, p_lim int default 11)
returns table (id bigint, name text, city text, note text, ask_id uuid, created_at timestamptz, counted boolean)
language sql stable security definer set search_path = public as $$
  select r.id, public.public_name(r.user_id), r.city, r.note, r.ask_id, r.created_at,
         public.open_neighbor(r.user_id) and exists (select 1 from public.pros p where p.id = p_pro and p.status = 'verified') and not exists (select 1 from public.user_blocks b where b.user_id = r.user_id and b.blocked_id = p_pro)
    from public.neighbor_recs r where public.is_admin() and r.pro_id = p_pro and r.hidden_at is null
   order by r.created_at desc, r.id desc limit least(greatest(coalesce(p_lim, 11), 1), 201);
$$;
revoke all on function public.votes_of(uuid, int) from public, anon;
grant execute on function public.votes_of(uuid, int) to authenticated;

-- 3. Questions that wait, once a day -----------------------------------------------------------------------------------------

-- Without an answer yet, in this pro's trade or in none; not the pro's own, no block between them.
create or replace function public.waiting_for(pro uuid) returns setof public.questions
language sql stable security definer set search_path = public as $$
  select q.* from public.questions q join public.pros p on p.id = pro
   where q.hidden_at is null and q.user_id <> pro and (q.trade is null or q.trade = p.trade)
     and not exists (select 1 from public.answers a where a.question_id = q.id and a.hidden_at is null)
     and not public.blocked_between(q.user_id, pro);
$$;
revoke all on function public.waiting_for(uuid) from public, anon, authenticated;
create or replace function public.my_waiting() returns setof public.questions
language sql stable security definer set search_path = public as $$
  select q.* from public.waiting_for(auth.uid()) q where public.is_verified_pro(auth.uid());
$$;
revoke all on function public.my_waiting() from public, anon;
grant execute on function public.my_waiting() to authenticated;

-- One such note at a time: nothing when nothing new came since the last one (a question that was being saved while the last
-- one was sent is new). The one still unread always says today's number, and is read once nobody waits any more (`newest` null).
create or replace function public.note_waiting(uid uuid, url text, say text, newest timestamptz) returns int
language plpgsql security definer set search_path = public as $$
declare n public.notifications;
begin
  select * into n from public.notifications t where t.user_id = uid and t.link = url and public.note_kind(t.link, t.body) = public.note_kind(url, say)
   order by t.created_at desc, t.id desc limit 1 for update;
  if newest is null then
    if n.read_at is null then update public.notifications set read_at = now() where id = n.id; end if;
    return 0;
  end if;
  if n.created_at - interval '5 seconds' >= newest then
    if n.read_at is null and n.body <> say then update public.notifications set body = say where id = n.id; end if;
    return 0;
  end if;
  if n.id is not null and n.read_at is null then update public.notifications set body = say, created_at = now() where id = n.id;
  else perform public.notify(uid, say, url); end if;
  return 1;
end;
$$;
revoke all on function public.note_waiting(uuid, text, text, timestamptz) from public, anon, authenticated;

create or replace function public.send_waiting_notes() returns int
language plpgsql security definer set search_path = public as $$
declare w record; n int; newest timestamptz; sent int := 0;
begin
  -- pros at work now (not on a pause, not stopped)
  for w in select p.id from public.pros p where p.status = 'verified' and not coalesce(p.is_demo, false) and public.pro_accepting(p.id)
             and not public.note_off(p.id, '/questions?show=trade', '1 question waits for an answer in your trade.') order by p.id loop
    select count(*), max(q.created_at) into n, newest from public.waiting_for(w.id) q;
    sent := sent + public.note_waiting(w.id, '/questions?show=trade', case when n = 1 then '1 question waits for an answer in your trade.' else n || ' questions wait for an answer in your trade.' end, newest);
  end loop;
  -- neighbors, about the questions of the last two weeks they have not answered
  for w in select s.user_id as id, s.city from public.neighbor_settings s where s.open and public.open_neighbor(s.user_id)
             and (exists (select 1 from public.neighbor_asks k where lower(k.city) = lower(s.city) and k.hidden_at is null and k.found_at is null and k.created_at > now() - interval '14 days')
               or exists (select 1 from public.notifications t where t.user_id = s.user_id and t.link = '/neighbors' and t.read_at is null))
             and not public.note_off(s.user_id, '/neighbors', '1 neighbor asks whom you recommend.') order by s.user_id loop
    select count(*), max(a.newest) into n, newest from (select k.user_id, max(k.created_at) as newest from public.neighbor_asks k
      where lower(k.city) = lower(w.city) and k.hidden_at is null and k.found_at is null and k.created_at > now() - interval '14 days' and k.user_id <> w.id
        and not exists (select 1 from public.neighbor_recs r where r.ask_id = k.id and r.user_id = w.id) group by k.user_id) a
     where public.city_neighbors(w.id, a.user_id);
    sent := sent + public.note_waiting(w.id, '/neighbors', case when n = 1 then '1 neighbor asks whom you recommend.' else n || ' neighbors ask whom you recommend.' end, newest);
  end loop;
  return sent;
end;
$$;
revoke all on function public.send_waiting_notes() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'waiting-notes';
  perform cron.schedule('waiting-notes', '10 17 * * *', 'select public.send_waiting_notes()');
exception when others then
  raise notice 'pg_cron is not available here: run public.send_waiting_notes() by hand';
end $$;

-- 4. Reports, removal and the way back ----------------------------------------------------------------------------------------

alter table public.user_reports drop constraint if exists user_reports_what_check;
alter table public.user_reports add constraint user_reports_what_check check (what in ('chat', 'post', 'comment', 'question', 'answer', 'lounge', 'reply', 'project', 'ask', 'rec'));
alter table public.removed_things drop constraint if exists removed_things_what_check;
alter table public.removed_things add constraint removed_things_what_check check (what in ('post', 'comment', 'question', 'answer', 'lounge', 'reply', 'project', 'ask', 'rec'));

-- the name of a record in the notes and in the owner's journal
create or replace function public.thing_name(w text) returns text
language sql immutable as $$
  select case w when 'lounge' then 'Lounge post' when 'reply' then 'Lounge reply' when 'ask' then 'question to neighbors' when 'rec' then 'recommendation' else w end;
$$;
revoke all on function public.thing_name(text) from public, anon, authenticated;

create or replace function public.thing(w text, i text) returns table (author uuid, body text, photos text[], link text, hidden boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if w in ('post', 'question', 'lounge', 'project', 'ask') then
    if coalesce(i, '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return; end if;
  elsif w in ('comment', 'answer', 'reply', 'rec') then
    -- one way to write a number: "012" would be a second report of the record 12
    if coalesce(i, '') !~ '^[1-9][0-9]{0,17}$' then return; end if;
  else return;
  end if;
  case w
    when 'post' then return query select t.pro_id, t.body, t.photos, '/feed/' || t.id, t.hidden_at is not null from public.posts t where t.id = i::uuid;
    when 'comment' then return query select t.user_id, t.body, '{}'::text[], '/feed/' || t.post_id || '#c-' || t.id, t.hidden_at is not null from public.post_comments t where t.id = i::bigint;
    when 'question' then return query select t.user_id, t.title || case when btrim(t.body) <> '' then E'\n\n' || t.body else '' end, t.photos, '/questions/' || t.id, t.hidden_at is not null from public.questions t where t.id = i::uuid;
    when 'answer' then return query select t.pro_id, t.body, '{}'::text[], '/questions/' || t.question_id || '#a-' || t.id, t.hidden_at is not null from public.answers t where t.id = i::bigint;
    -- (an address that works before and after the Lounge's new pages are out, as in 0100)
    when 'lounge' then return query select t.pro_id, t.body, t.photos, '/lounge?id=' || t.id || '#' || t.id, t.hidden_at is not null from public.lounge_posts t where t.id = i::uuid;
    when 'reply' then return query select t.pro_id, t.body, '{}'::text[], '/lounge?id=' || t.post_id || '#r-' || t.id, t.hidden_at is not null from public.lounge_replies t where t.id = i::bigint;
    when 'ask' then return query select t.user_id, t.body, '{}'::text[], '/neighbors/' || t.id, t.hidden_at is not null from public.neighbor_asks t where t.id = i::uuid;
    -- who is recommended, then the words, if any; one given by the button stands on the pro's page
    when 'rec' then return query select t.user_id, p.display_name || case when btrim(t.note) <> '' then E'\n\n' || t.note else '' end, '{}'::text[],
        case when t.ask_id is null then '/pro/' || p.slug || '#neighbors' else '/neighbors/' || t.ask_id || '#r-' || t.id end, t.hidden_at is not null
      from public.neighbor_recs t join public.pros p on p.id = t.pro_id where t.id = i::bigint;
    else return query select t.client_id, t.body, t.photos, '/client/' || t.client_id, t.hidden_at is not null from public.client_projects t where t.id = i::uuid;
  end case;
end;
$$;
revoke all on function public.thing(text, text) from public, anon, authenticated;

create or replace function public.hide_thing(w text, i text, yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t timestamptz := case when yes then now() end;
begin
  case w
    when 'post' then update public.posts set hidden_at = t, pinned = pinned and not yes where id = i::uuid;
    when 'comment' then update public.post_comments set hidden_at = t where id = i::bigint;
    when 'question' then update public.questions set hidden_at = t where id = i::uuid;
    when 'answer' then update public.answers set hidden_at = t where id = i::bigint;
    when 'lounge' then update public.lounge_posts set hidden_at = t where id = i::uuid;
    when 'reply' then update public.lounge_replies set hidden_at = t where id = i::bigint;
    when 'ask' then update public.neighbor_asks set hidden_at = t where id = i::uuid;
    when 'rec' then update public.neighbor_recs set hidden_at = t where id = i::bigint;
    else update public.client_projects set hidden_at = t where id = i::uuid;
  end case;
end;
$$;
revoke all on function public.hide_thing(text, text, boolean) from public, anon, authenticated;

create or replace function public.remove_thing(w text, i text, why text, words text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare t record; r uuid; best boolean := false; name text := public.thing_name(w);
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if why is null or why not in ('rude', 'spam', 'scam', 'unsafe', 'private', 'other') then raise exception 'thing: pick a reason'; end if;
  if why = 'other' and char_length(btrim(coalesce(words, ''))) < 5 then raise exception 'thing: say why'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_thing:' || w || ':' || i, 0));
  select * into t from public.thing(w, i);
  if t.author is null then raise exception 'thing: not found'; end if;
  if t.hidden then raise exception 'thing: removed already'; end if;
  if w = 'answer' then update public.questions set best_answer_id = null where best_answer_id = i::bigint; best := found; end if;
  perform public.hide_thing(w, i, true);
  insert into public.removed_things (what, thing_id, author_id, link, body, photos, reason, words, was_best)
    values (w, i, t.author, t.link, t.body, coalesce(t.photos, '{}'), why, left(btrim(coalesce(words, '')), 500), best) returning id into r;
  perform public.close_reports(w, i, true, words);
  if t.author is distinct from auth.uid() then perform public.notify(t.author, format('Your %s was removed. See why.', name), '/account/removed#r-' || r); end if;
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), 'Removed: ' || name, left(public.public_name(t.author), 200), left(why || case when btrim(coalesce(words, '')) <> '' then ': ' || btrim(words) else '' end, 500));
  return r;
end;
$$;
revoke all on function public.remove_thing(text, text, text, text) from public, anon;
grant execute on function public.remove_thing(text, text, text, text) to authenticated;

create or replace function public.decide_removed(r uuid, back boolean, words text default '') returns void
language plpgsql security definer set search_path = public as $$
declare x public.removed_things; t record; name text; url text := '/account/removed#r-' || r;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  select * into x from public.removed_things where id = r for update;
  if x.id is null or x.decision = 'back' then raise exception 'thing: not found'; end if;
  name := public.thing_name(x.what);
  if back then
    select * into t from public.thing(x.what, x.thing_id);
    if t.author is null then raise exception 'thing: not found'; end if;
    url := t.link; -- where it stands now (a recommendation whose question was deleted stands on the pro's page)
    if x.what = 'answer' and exists (select 1 from public.answers a join public.answers b on b.question_id = a.question_id and b.pro_id = a.pro_id and b.hidden_at is null
      where a.id = x.thing_id::bigint and b.id <> a.id) then raise exception 'thing: another answer'; end if;
    if x.what = 'rec' and exists (select 1 from public.neighbor_recs a join public.neighbor_recs b on b.ask_id is not distinct from a.ask_id and b.pro_id = a.pro_id and b.user_id = a.user_id and b.hidden_at is null
      where a.id = x.thing_id::bigint and b.id <> a.id) then raise exception 'thing: recommended again'; end if;
    perform public.hide_thing(x.what, x.thing_id, false);
    if x.was_best then update public.questions set best_answer_id = x.thing_id::bigint where best_answer_id is null and id = (select question_id from public.answers where id = x.thing_id::bigint); end if;
  end if;
  update public.removed_things set decision = case when back then 'back' else 'stays' end, answer = left(btrim(coalesce(decide_removed.words, '')), 500), decided_at = now() where id = r;
  perform public.notify(x.author_id, case when back then format('Your %s is back on the site.', name) else format('We looked again. Your %s stays removed.', name) end, url);
  insert into public.admin_log (admin_id, action, target, note) values (auth.uid(), case when back then 'Put back: ' else 'Looked again, stays removed: ' end || name, left(public.public_name(x.author_id), 200), nullif(left(btrim(coalesce(words, '')), 500), ''));
end;
$$;
revoke all on function public.decide_removed(uuid, boolean, text) from public, anon;
grant execute on function public.decide_removed(uuid, boolean, text) to authenticated;

create or replace function public.admin_queue_note() returns trigger
language plpgsql security definer set search_path = public as $$
declare msg text := case tg_table_name when 'user_reports' then 'New report from a chat.' when 'pros' then 'A new pro is waiting for a check.' else 'A new company is waiting for a check.' end;
begin
  if tg_table_name = 'user_reports' then
    if new.what <> 'chat' then
      -- ten people report one record: one note is enough
      if exists (select 1 from public.user_reports r where r.what = new.what and r.thing_id = new.thing_id and r.status = 'open' and r.id <> new.id) then return null; end if;
      msg := case new.what when 'post' then 'New report: a post.' when 'comment' then 'New report: a comment.' when 'question' then 'New report: a question.' when 'answer' then 'New report: an answer.'
        when 'lounge' then 'New report: a Lounge post.' when 'reply' then 'New report: a Lounge reply.' when 'ask' then 'New report: a question to neighbors.' when 'rec' then 'New report: a neighbor''s recommendation.'
        else 'New report: a client''s project.' end;
    end if;
  end if;
  insert into public.notifications (user_id, body, link) select id, msg, '/admin' from public.profiles where role = 'admin';
  return null;
end;
$$;

-- only a record this person may read (the read policies and the two functions above answer that)
drop policy if exists user_reports_things on public.user_reports;
create policy user_reports_things on public.user_reports for insert with check (reporter_id = auth.uid() and conversation_id is null and case what
  when 'post' then exists (select 1 from public.posts t where t.id = thing_id::uuid)
  when 'comment' then exists (select 1 from public.post_comments t where t.id = thing_id::bigint)
  when 'question' then exists (select 1 from public.questions t where t.id = thing_id::uuid)
  when 'answer' then exists (select 1 from public.answers t where t.id = thing_id::bigint)
  when 'lounge' then exists (select 1 from public.lounge_posts t where t.id = thing_id::uuid)
  when 'reply' then exists (select 1 from public.lounge_replies t where t.id = thing_id::bigint)
  when 'project' then exists (select 1 from public.client_projects t where t.id = thing_id::uuid)
  when 'ask' then exists (select 1 from public.neighbor_asks_here(thing_id::uuid))
  when 'rec' then exists (select 1 from public.ask_recs(null, thing_id::bigint))
  else false end);

-- 5. Closing an account takes both with it (what others recommended in answer stays recommended) ----------------------------

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.pros where id = uid) or exists (select 1 from public.company_members where profile_id = uid)
     or exists (select 1 from public.companies where owner_id = uid) or exists (select 1 from public.profiles where id = uid and role in ('admin', 'pro', 'company')) then
    raise exception 'account: pro or company';
  end if;
  if exists (select 1 from public.bookings where client_id = uid and status not in ('done', 'cancelled')) then raise exception 'account: open orders'; end if;
  if exists (select 1 from public.invoices where client_id = uid and status = 'sent' and client_paid_at is null) then raise exception 'account: unpaid bills'; end if;

  -- what only this person needs: removed
  delete from public.pro_saves where user_id = uid;
  delete from public.pro_lists where user_id = uid;
  delete from public.home_reminders where user_id = uid;
  delete from public.notifications where user_id = uid;
  delete from public.saved_searches where user_id = uid;
  delete from public.neighbor_recs where user_id = uid;
  delete from public.neighbor_asks where user_id = uid;
  delete from public.neighbor_settings where user_id = uid;
  delete from public.day_counts where user_id = uid;
  delete from public.neighbor_blocks where user_id = uid or blocked_id = uid;
  delete from public.user_blocks where user_id = uid or blocked_id = uid;
  delete from public.answer_votes where user_id = uid;
  delete from public.post_likes where user_id = uid;
  delete from public.review_helpful where user_id = uid;
  delete from public.trade_requests where user_id = uid;
  delete from public.work_requests where client_id = uid;
  delete from public.client_projects where client_id = uid;
  -- the copies kept for reports and removed records
  update public.removed_things set body = '', photos = '{}', objection = null where author_id = uid;
  update public.user_reports set copy = null, photos = '{}' where target_id = uid;
  update public.user_reports set body = '' where reporter_id = uid;
  -- what pros wrote about this client for themselves (notes, how the client was to work with)
  delete from public.pro_client_notes where client_id = uid;
  delete from public.client_ratings where client_id = uid;
  -- the full address of each job (the client's own copy; a pro keeps what the job showed them)
  delete from public.booking_address a using public.bookings b where b.id = a.booking_id and b.client_id = uid;
  -- the request photos and question photos (the files themselves are removed by the site before this call)
  update public.bookings set photos = '{}' where client_id = uid and photos <> '{}';
  update public.questions set photos = '{}' where user_id = uid and photos <> '{}';

  -- words this person wrote for others stay, under "Former client" (honest reviews are never removed)
  update public.reviews set author_name = 'Former client' where client_id = uid;
  update public.outside_reviews set author_name = 'Former client' where client_id = uid;
  update public.questions set author_name = 'Former client' where user_id = uid;
  update public.post_comments set author_name = 'Former client', author_slug = null where user_id = uid;
  update public.profiles set full_name = 'Former client', phone = null, email_notify = false, quiet_from = null, quiet_to = null, notes_off = '{}' where id = uid;

  -- sign-in: no email or phone left, blocked for good, every session ended
  update auth.users set email = 'deleted-' || uid::text || '@deleted.novafides.invalid', phone = null, email_change = '', phone_change = '',
         raw_user_meta_data = '{}'::jsonb, banned_until = '2999-01-01 00:00:00+00' where id = uid;
  delete from auth.identities where user_id = uid;
  delete from auth.one_time_tokens where user_id = uid;
  delete from auth.refresh_tokens where user_id = uid::text;
  delete from auth.sessions where user_id = uid;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- 6. In one's own name only ----------------------------------------------------------------------------------------------------

-- A policy refuses a row written for somebody else, but it looks at the row after the triggers have, and their refusals speak of
-- the person in it: "you blocked this person", "this is your own", "turn neighbors on first". So this one looks first, and says
-- what the policy says. What the site's own functions write for people is not concerned.
create or replace function public.own_name_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and to_jsonb(new) ->> tg_argv[0] is distinct from auth.uid()::text then
    raise exception 'new row violates row-level security policy for table "%"', tg_table_name using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.own_name_only() from public, anon, authenticated;
do $$
declare t text[];
begin
  foreach t slice 1 in array array[['post_comments', 'user_id'], ['post_likes', 'user_id'], ['answers', 'pro_id'], ['answer_votes', 'user_id'], ['lounge_replies', 'pro_id'], ['client_projects', 'client_id'],
    ['work_requests', 'client_id'], ['pro_recommendations', 'pro_id'], ['conversations', 'client_id'], ['user_reports', 'reporter_id'], ['neighbor_settings', 'user_id'], ['neighbor_asks', 'user_id'], ['neighbor_recs', 'user_id']] loop
    -- by its name it runs right after a_created_at and before every other one
    execute format('create or replace trigger a_own_name before insert on public.%I for each row execute function public.own_name_only(%L)', t[1], t[2]);
  end loop;
end $$;

-- 7. One question for a whole list of people -----------------------------------------------------------------------------------

-- Of these pros, the ones who take no messages from me as a colleague (0015, asked about them one by one so far).
create or replace function public.chats_closed_to_me(ids uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from public.pros p where p.id = any (ids[1:500]) and p.status = 'verified' and auth.uid() is not null and not public.pro_chat_allowed(auth.uid(), p.id);
$$;
revoke all on function public.chats_closed_to_me(uuid[]) from public, anon;
grant execute on function public.chats_closed_to_me(uuid[]) to authenticated;
