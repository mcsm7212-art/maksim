-- 0098: friends and useful pros (Part 12, package 4).
--
--  1. my_friends() also says since when: a request on "Today" shows how long it waits.
--  2. The friends two pros have in common stand on a request and next to a pro who was found: only my own friends are named.
--  3. A pro has one personal link (and its QR code) for a colleague. Whoever opens it and says yes becomes their friend: at
--     once when that pro is checked already, else on the day the owner checks the new profile. It does so once: after a
--     friendship that ended, or a request that was declined, the same link sends an ordinary friend request.

-- 1. Who is who for me, and since when ----------------------------------------------------------------------------------

drop function if exists public.my_friends();
create function public.my_friends() returns table (pro_id uuid, kind text, since timestamptz)
language sql stable security definer set search_path = public as $$
  select coalesce(a.colleague_id, b.pro_id),
         case when a.colleague_id is not null and b.pro_id is not null then 'friend'
              when b.pro_id is null then 'outgoing'
              when exists (select 1 from public.friend_asks x where x.from_id = b.pro_id and x.to_id = auth.uid() and x.declined_at is not null) then 'declined'
              else 'incoming' end,
         greatest(a.created_at, b.created_at)
  from (select colleague_id, created_at from public.pro_contacts where pro_id = auth.uid()) a
  full join (select c.pro_id, c.created_at from public.pro_contacts c where c.colleague_id = auth.uid()) b on a.colleague_id = b.pro_id;
$$;
revoke all on function public.my_friends() from public, anon;
grant execute on function public.my_friends() to authenticated;

-- 2. Friends in common --------------------------------------------------------------------------------------------------

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pro_contacts x where x.pro_id = a and x.colleague_id = b)
     and exists (select 1 from public.pro_contacts x where x.pro_id = b and x.colleague_id = a);
$$;
-- asked about any two people it would tell who knows whom
revoke all on function public.are_friends(uuid, uuid) from public, anon, authenticated;

-- Of these pros: how many friends we have in common, and the first two names. A pro with a block between us (either way) is
-- left out, so the lists of the friends page never offer them; the site does not say why.
create or replace function public.pro_hints(ids uuid[]) returns table (pro_id uuid, common int, names text[])
language sql stable security definer set search_path = public as $$
  with asked as (select distinct p.id from unnest(ids[1:100]) as x(id) join public.pros p on p.id = x.id
                 where p.status = 'verified' and p.id <> auth.uid() and not public.blocked_between(p.id, auth.uid())),
  mine as (select f.id, f.display_name from public.pro_contacts c join public.pros f on f.id = c.colleague_id and f.status = 'verified'
           where c.pro_id = auth.uid() and public.are_friends(auth.uid(), f.id))
  select a.id, count(m.id)::int, (coalesce(array_agg(m.display_name order by m.display_name) filter (where m.id is not null), '{}'))[1:2]
  from asked a left join mine m on m.id <> a.id and public.are_friends(m.id, a.id)
  where auth.uid() is not null
  group by a.id;
$$;
revoke all on function public.pro_hints(uuid[]) from public, anon;
grant execute on function public.pro_hints(uuid[]) to authenticated;

-- 3. A personal link for a colleague ------------------------------------------------------------------------------------

create table if not exists public.pro_links (
  pro_id uuid primary key references public.pros(id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z2-9]{10}$'),
  made_at timestamptz not null default now()
);
-- Who said yes on whose link; done_at: they are friends since then (a new pro first waits for the check).
create table if not exists public.pro_link_yes (
  pro_id uuid not null references public.pros(id) on delete cascade,
  by_id uuid not null references public.pros(id) on delete cascade,
  said_at timestamptz not null default now(),
  done_at timestamptz,
  primary key (pro_id, by_id), check (pro_id <> by_id)
);
create index if not exists pro_link_yes_by_idx on public.pro_link_yes (by_id);
-- read and written only by the functions below
alter table public.pro_links enable row level security;
alter table public.pro_link_yes enable row level security;
revoke all on public.pro_links, public.pro_link_yes from public, anon, authenticated;

-- My link (made the first time I look), and how many came by it. `fresh`: a new one, the old one stops working.
create or replace function public.my_pro_link(fresh boolean default false) returns table (code text, came int)
language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid(); abc constant text := 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; b bytea := gen_random_bytes(10); c text := '';
begin
  if not public.is_verified_pro(me) then raise exception 'link: only checked pros'; end if;
  for i in 0..9 loop c := c || substr(abc, get_byte(b, i) % 30 + 1, 1); end loop;
  -- a new link closes the old one for those too who said yes on it and still wait for the check
  if fresh then delete from public.pro_link_yes y where y.by_id = me and y.done_at is null; end if;
  insert into public.pro_links as l (pro_id, code) values (me, c)
    on conflict (pro_id) do update set code = case when fresh then excluded.code else l.code end, made_at = case when fresh then now() else l.made_at end;
  return query select l.code, (select count(*)::int from public.pro_link_yes y where y.by_id = me and y.done_at is not null) from public.pro_links l where l.pro_id = me;
end;
$$;
revoke all on function public.my_pro_link(boolean) from public, anon;
grant execute on function public.my_pro_link(boolean) to authenticated;

-- Whose link it is (the page reads that pro as anyone reads their public page); null: no such link, or its pro is stopped.
create or replace function public.pro_link_from(c text) returns uuid
language sql stable security definer set search_path = public as $$
  select l.pro_id from public.pro_links l where l.code = upper(btrim(c)) and public.is_verified_pro(l.pro_id);
$$;
revoke all on function public.pro_link_from(text) from public;
grant execute on function public.pro_link_from(text) to anon, authenticated;

-- Both said yes: friends. Called for a checked pro, by themselves or on the day of the check.
create or replace function public.link_friends(p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare y record; a uuid; b uuid; new_pro boolean;
begin
  for y in select l.by_id, l.said_at from public.pro_link_yes l where l.pro_id = p and l.done_at is null and public.is_verified_pro(l.by_id) order by l.said_at loop
    perform pg_advisory_xact_lock(hashtextextended('nf_link:' || least(p, y.by_id)::text || greatest(p, y.by_id)::text, 0)); -- two who open each other's link at once
    if public.blocked_between(p, y.by_id) then delete from public.pro_link_yes where pro_id = p and by_id = y.by_id; continue; end if;
    if not public.are_friends(p, y.by_id) then
      -- first the side that does not act right now: for the other one this is then an answer, not a new request
      a := case when auth.uid() = y.by_id then p else y.by_id end; b := case when a = p then y.by_id else p end;
      insert into public.pro_contacts (pro_id, colleague_id) values (a, b) on conflict do nothing;
      insert into public.pro_contacts (pro_id, colleague_id) values (b, a) on conflict do nothing;
      new_pro := auth.uid() is distinct from p;
      perform public.notify(y.by_id, format(case when new_pro then '%s joined NovaFides by your link. You are friends now.' else '%s opened your link. You are friends now.' end, public.public_name(p)), '/friends?tab=friends');
      if new_pro then perform public.notify(p, format('You and %s are friends now.', public.public_name(y.by_id)), '/friends?tab=friends'); end if;
    end if;
    update public.pro_link_yes set done_at = now() where pro_id = p and by_id = y.by_id;
  end loop;
end;
$$;
revoke all on function public.link_friends(uuid) from public, anon, authenticated;

-- "Yes, be friends" on somebody's link: 'friends' (now), 'waits' (my profile is being checked), or 'asked' (we were friends
-- before, or they declined me: they get a request and answer it like any other, with its limits).
create or replace function public.accept_pro_link(c text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); other uuid := public.pro_link_from(c); st text;
begin
  if me is null then raise exception 'not signed in'; end if;
  -- my row is held: a check that is being finished right now is waited for, and one that comes after sees this "yes"
  select status into st from public.pros where id = me for share;
  if other is null then raise exception 'link: not found'; end if;
  if other = me then raise exception 'link: your own'; end if;
  if st is null or st not in ('pending', 'verified') then raise exception 'link: pros only'; end if;
  if exists (select 1 from public.user_blocks where user_id = me and blocked_id = other) then raise exception 'friends: you blocked this person'; end if;
  if public.blocked_between(me, other) then raise exception 'friends: not taking requests'; end if;
  if public.are_friends(me, other) then return 'friends'; end if;
  if exists (select 1 from public.pro_link_yes y where y.pro_id = me and y.by_id = other and y.done_at is not null)
     or exists (select 1 from public.friend_asks a where a.from_id = me and a.to_id = other and (a.declined_at is not null or a.ended_at is not null)) then
    if not exists (select 1 from public.pro_contacts where pro_id = me and colleague_id = other) then insert into public.pro_contacts (pro_id, colleague_id) values (me, other); end if;
    -- they had asked me meanwhile: then this was the answer
    return case when public.are_friends(me, other) then 'friends' else 'asked' end;
  end if;
  insert into public.pro_link_yes (pro_id, by_id) values (me, other) on conflict (pro_id, by_id) do update set said_at = now();
  if st = 'verified' then perform public.link_friends(me); return 'friends'; end if;
  return 'waits';
end;
$$;
revoke all on function public.accept_pro_link(text) from public, anon;
grant execute on function public.accept_pro_link(text) to authenticated;

create or replace function public.pros_link_friends() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.link_friends(new.id);
  -- and those who said yes on this pro's own link and were checked while this pro was stopped
  perform public.link_friends(y.pro_id) from public.pro_link_yes y where y.by_id = new.id and y.done_at is null and public.is_verified_pro(y.pro_id);
  return null;
end;
$$;
drop trigger if exists pros_link_friends on public.pros;
create trigger pros_link_friends after update of status on public.pros for each row
  when (new.status = 'verified' and old.status is distinct from 'verified') execute function public.pros_link_friends();

-- Friends by a link have their own words (link_friends above): "accepted your friend request" would tell of a request nobody sent.
create or replace function public.contact_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.friend_asks;
begin
  if exists (select 1 from public.pro_contacts where pro_id = new.colleague_id and colleague_id = new.pro_id) then
    -- friends now: nothing is declined any more, and the note about the request has done its work
    update public.friend_asks set declined_at = null, ended_at = null
     where (from_id = new.pro_id and to_id = new.colleague_id) or (from_id = new.colleague_id and to_id = new.pro_id);
    update public.notifications set read_at = now() where user_id = new.pro_id and read_at is null and link = '/friends?tab=friends#r-' || new.colleague_id;
    if auth.uid() = new.pro_id and not exists (select 1 from public.pro_link_yes y where y.done_at is null and ((y.pro_id = new.pro_id and y.by_id = new.colleague_id) or (y.pro_id = new.colleague_id and y.by_id = new.pro_id))) then
      perform public.notify(new.colleague_id, format('%s accepted your friend request.', public.public_name(new.pro_id)), '/friends?tab=friends');
    end if;
    return new;
  end if;
  if auth.uid() is distinct from new.pro_id then return new; end if;
  select * into a from public.friend_asks where from_id = new.pro_id and to_id = new.colleague_id;
  if a.declined_at is null and (a.told_at is null or a.told_at < now() - interval '30 days') then
    perform public.notify(new.colleague_id, format('%s wants to add you as a friend.', public.public_name(new.pro_id)), '/friends?tab=friends#r-' || new.pro_id);
    update public.friend_asks set told_at = now() where from_id = new.pro_id and to_id = new.colleague_id;
  end if;
  return new;
end;
$$;
