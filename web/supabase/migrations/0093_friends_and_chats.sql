-- 0093: friends, chats between two pros and notes about posts work the way people expect (Part 12, package 1).
--
--  1. Two pros have one chat, whoever writes first. A pro who asks another pro for WORK is a client there, as anyone.
--  2. A friend who was removed does not come back as a request; a declined request stays away, and nobody is told "no".
--  3. A request is told about once, and only checked pros send requests, up to 20 new ones a day.
--  4. A post for friends is told about to friends only, and the note opens that very post.
--  5. A neighbor's street is kept without the house or flat number, whatever was typed.

-- 1. One chat for two pros ------------------------------------------------------------------------------------------

-- A chat of two checked pros is a chat of colleagues until the one who opened it asks the other for WORK: a visit, or a
-- request sent as a client (work_requests; the site now writes one for every pro who asks another pro for an estimate or
-- a call). Then it is a client chat, with its quotes and its rules. Only the one who asks can turn it: a quote sent by
-- the other side changes nothing, or it would open a chat with somebody who takes no messages from colleagues.
-- (A pro the owner has stopped stays a colleague in the chats they have.)
create or replace function public.is_colleague_chat(c public.conversations) returns boolean
language sql stable security definer set search_path = public as $$
  select c.pro_id is not null and c.peer_id is null
    and (select count(*) from public.pros x where x.id in (c.client_id, c.pro_id) and x.status <> 'pending') = 2
    and not exists (select 1 from public.bookings b where b.client_id = c.client_id and b.pro_id = c.pro_id)
    and not exists (select 1 from public.work_requests w where w.client_id = c.client_id and w.pro_id = c.pro_id);
$$;
-- Asked about any two people it would tell whether one of them hired the other: only the rules below use it. The pages ask
-- the next one, about their own chats (as a column: select "between_pros" from conversations).
revoke all on function public.is_colleague_chat(public.conversations) from public, anon, authenticated;
create or replace function public.between_pros(c public.conversations) returns boolean
language sql stable security definer set search_path = public as $$
  select (c.client_id = auth.uid() or c.pro_id = auth.uid()) is true and public.is_colleague_chat(c);
$$;
revoke all on function public.between_pros(public.conversations) from public, anon;
grant execute on function public.between_pros(public.conversations) to authenticated;
create index if not exists work_requests_pair_idx on public.work_requests (client_id, pro_id);
-- Chats that already have a quote in them were about work, and so were those with a request sent from the forms (the old
-- pages wrote down only some of them; they begin with these signs): they stay client chats. 0099 asks this once more.
insert into public.work_requests (client_id, pro_id, conversation_id)
select distinct on (c.client_id, c.pro_id) c.client_id, c.pro_id, c.id from public.conversations c
 where c.pro_id is not null and c.peer_id is null
   and (exists (select 1 from public.quotes q where q.conversation_id = c.id)
     or (exists (select 1 from public.pros x where x.id = c.client_id)
       and exists (select 1 from public.messages m where m.conversation_id = c.id and m.sender_id = c.client_id and (m.body like '📋 %' or m.body like '📞 Call-back request%'))))
   and not exists (select 1 from public.work_requests w where w.client_id = c.client_id and w.pro_id = c.pro_id);

-- The chat with a pro: the one we already have, whoever opened it, else a new one. Two people who tap "Message" at the
-- same moment get the same chat (the second waits for the first).
create or replace function public.open_pro_chat(p uuid) returns uuid
language plpgsql security invoker set search_path = public as $$
declare me uuid := auth.uid(); cid uuid;
begin
  if me is null or p is null or p = me then raise exception 'nobody to write to'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_chat:' || least(me, p)::text || ':' || greatest(me, p)::text, 0));
  select c.id into cid from public.conversations c
   where c.company_id is null and c.peer_id is null and ((c.client_id = me and c.pro_id = p) or (c.client_id = p and c.pro_id = me))
   order by c.last_message_at desc, c.id limit 1;
  if cid is null then
    insert into public.conversations (client_id, pro_id) values (me, p) returning id into cid;
  end if;
  return cid;
end;
$$;
revoke all on function public.open_pro_chat(uuid) from public, anon;
grant execute on function public.open_pro_chat(uuid) to authenticated;

-- "Messages from clients" on Today: a pro who hired this pro is a client too (only chats of colleagues stay out).
create or replace function public.pro_waiting_chats()
returns table (conversation_id uuid, client_id uuid, client_name text, since timestamptz, quiet boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.client_id, coalesce(nullif(trim(p.full_name), ''), (select x.display_name from public.pros x where x.id = c.client_id)), t.at, coalesce(c.quiet, false)
  from public.conversations c
  cross join lateral (
    select max(m.created_at) as at from public.messages m
     where m.conversation_id = c.id and m.sender_id = c.client_id and not coalesce(m.auto, false)
  ) t
  left join public.profiles p on p.id = c.client_id
  where auth.uid() is not null and c.pro_id = auth.uid() and c.peer_id is null and t.at is not null
    and not public.is_colleague_chat(c)
    and not exists (select 1 from public.user_blocks b where b.user_id = auth.uid() and b.blocked_id = c.client_id)
    and t.at > coalesce((select max(m.created_at) from public.messages m
                          where m.conversation_id = c.id and m.sender_id is distinct from c.client_id and not coalesce(m.auto, false)), '-infinity')
    and t.at > coalesce((select max(q.created_at) from public.quotes q where q.conversation_id = c.id), '-infinity')
  order by t.at;
$$;

-- "Not taking jobs" quiets new clients, not a colleague who writes.
create or replace function public.conversation_quiet() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.quiet := new.pro_id is not null and new.peer_id is null and not public.pro_accepting(new.pro_id)
    and not exists (select 1 from public.bookings b where b.pro_id = new.pro_id and b.client_id = new.client_id)
    and not public.is_colleague_chat(new);
  return new;
end;
$$;

-- What the site says about a pro's work with clients (how fast they answer, new chats this month) leaves chats of
-- colleagues out.
create or replace function public.recalc_response(p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare med numeric; n int;
begin
  select percentile_cont(0.5) within group (order by extract(epoch from (answered - asked)) / 60), count(*) into med, n
  from (
    select (select min(m.created_at) from public.messages m where m.conversation_id = c.id and m.sender_id = c.client_id) as asked,
           (select min(m.created_at) from public.messages m where m.conversation_id = c.id and m.sender_id = p and not m.auto) as answered
    from public.conversations c where c.pro_id = p and c.peer_id is null and c.created_at > now() - interval '90 days' and not public.is_colleague_chat(c)
  ) x where asked is not null and answered > asked;
  if n >= 3 then update public.pros set response_minutes = least(greatest(round(med)::int, 1), 2880) where id = p and is_demo is not true; end if;
end;
$$;
create or replace function public.pro_stats() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'views', coalesce((select sum(views) from public.pro_views where pro_id = auth.uid() and day > (now() at time zone 'America/Los_Angeles')::date - 30), 0),
    'chats', (select count(*) from public.conversations c where c.pro_id = auth.uid() and c.peer_id is null and c.created_at > now() - interval '30 days' and not public.is_colleague_chat(c)),
    'jobs', (select count(*) from public.bookings where pro_id = auth.uid() and status <> 'cancelled' and created_at > now() - interval '30 days'),
    'done', (select count(*) from public.bookings where pro_id = auth.uid() and status = 'done' and done_at > now() - interval '30 days'));
$$;

-- Passing a client's job on starts in a chat with a client, never in a chat of two colleagues.
create or replace function public.offer_handoff(conv uuid, colleague uuid, words text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.conversations; h uuid; w text := left(btrim(coalesce(words, '')), 600);
begin
  select * into c from public.conversations where id = conv and pro_id = auth.uid() and company_id is null and peer_id is null;
  if c.id is null or public.is_colleague_chat(c) then raise exception 'not your client chat'; end if;
  if colleague = auth.uid() or not public.is_verified_pro(colleague) then raise exception 'pick a verified colleague'; end if;
  if not exists (select 1 from public.pro_contacts where pro_id = auth.uid() and colleague_id = colleague) then raise exception 'add this pro to your colleagues first'; end if;
  if colleague = c.client_id then raise exception 'pick a verified colleague'; end if;
  if public.bad_text(w) then raise exception 'please keep it polite'; end if;
  if (select count(*) from public.handoffs where from_pro = auth.uid() and created_at > now() - interval '1 day') >= 10 then raise exception 'handoff limit: 10 per day'; end if;
  if exists (select 1 from public.handoffs where conversation_id = conv and status = 'asked') then raise exception 'already waiting for the client'; end if;
  insert into public.handoffs (conversation_id, client_id, from_pro, to_pro, note) values (conv, c.client_id, auth.uid(), colleague, w) returning id into h;
  insert into public.notifications (user_id, body, link)
  values (c.client_id, public.public_name(auth.uid()) || ' cannot take your job and suggests ' || public.public_name(colleague) || '. Your answer is needed.', '/messages/' || conv);
  return h;
end;
$$;

-- The client who agrees to be passed on asks the new pro for work (also when this client is a pro, too).
create or replace function public.answer_handoff(h uuid, yes boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.handoffs; nc uuid; me text := public.public_name(auth.uid());
begin
  select * into r from public.handoffs where id = h and client_id = auth.uid() and status = 'asked' for update;
  if r.id is null then raise exception 'nothing to answer'; end if;
  if not coalesce(yes, false) then
    update public.handoffs set status = 'declined', answered_at = now() where id = h;
    insert into public.notifications (user_id, body, link) values (r.from_pro, me || ' prefers not to be passed to a colleague.', '/messages/' || r.conversation_id);
    return null;
  end if;
  if not public.is_verified_pro(r.to_pro) then raise exception 'this pro is not available any more'; end if;
  insert into public.work_requests (client_id, pro_id) values (auth.uid(), r.to_pro);
  select id into nc from public.conversations where client_id = auth.uid() and pro_id = r.to_pro and company_id is null and peer_id is null limit 1;
  if nc is null then
    insert into public.conversations (client_id, pro_id) values (auth.uid(), r.to_pro) returning id into nc;
  end if;
  insert into public.messages (conversation_id, sender_id, body)
  values (nc, auth.uid(), 'Passed on by ' || public.public_name(r.from_pro) || case when r.note <> '' then ': ' || r.note else '.' end);
  update public.handoffs set status = 'agreed', answered_at = now(), new_conversation_id = nc where id = h;
  insert into public.notifications (user_id, body, link) values
    (r.from_pro, me || ' agreed: the job goes to ' || public.public_name(r.to_pro) || '.', '/messages/' || r.conversation_id),
    (r.to_pro, public.public_name(r.from_pro) || ' passed you a job. The client agreed and is waiting for your answer.', '/messages/' || nc);
  return nc;
end;
$$;

-- 2 and 3. Friend requests ------------------------------------------------------------------------------------------

-- One of the two blocked the other.
create or replace function public.blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks u where (u.user_id = a and u.blocked_id = b) or (u.user_id = b and u.blocked_id = a));
$$;
revoke all on function public.blocked_between(uuid, uuid) from public, anon, authenticated;

-- pro_contacts says who added whom (both rows: friends). This keeps what happened to a request: when it was sent (the
-- daily limit counts these, so taking a request back and sending it again wins nothing), when the other was told, whether
-- they declined, and whether "to" ended the friendship. Nobody reads it but the functions here.
create table if not exists public.friend_asks (
  from_id uuid not null references public.pros(id) on delete cascade,
  to_id uuid not null references public.pros(id) on delete cascade,
  asked_at timestamptz not null default now(),
  told_at timestamptz,
  declined_at timestamptz,
  ended_at timestamptz,
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create index if not exists friend_asks_day_idx on public.friend_asks (from_id, asked_at desc);
create index if not exists friend_asks_to_idx on public.friend_asks (to_id) where declined_at is not null;
-- "who added me" is asked on Today, the friends page and every page of a pro
create index if not exists pro_contacts_colleague_idx on public.pro_contacts (colleague_id);
alter table public.friend_asks enable row level security;
revoke all on public.friend_asks from anon, authenticated;

create or replace function public.pro_contacts_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare back boolean := exists (select 1 from public.pro_contacts where pro_id = new.colleague_id and colleague_id = new.pro_id);
begin
  -- what the site itself brings (no person, or the other side of an answered invitation) is not a request
  if auth.uid() is distinct from new.pro_id then return new; end if;
  if not public.is_verified_pro(new.pro_id) then raise exception 'friends: only checked pros'; end if;
  if not public.is_verified_pro(new.colleague_id) then raise exception 'friends: pick a checked pro'; end if;
  if exists (select 1 from public.user_blocks where user_id = new.pro_id and blocked_id = new.colleague_id) then raise exception 'friends: you blocked this person'; end if;
  if public.blocked_between(new.pro_id, new.colleague_id) then raise exception 'friends: not taking requests'; end if;
  if back then return new; end if; -- an answer to their request
  perform pg_advisory_xact_lock(hashtextextended('nf_friends:' || new.pro_id::text, 0));
  if (select count(*) from public.friend_asks a where a.from_id = new.pro_id and a.to_id <> new.colleague_id and a.asked_at > now() - interval '1 day') >= 20 then
    raise exception 'friend limit: 20 per day';
  end if;
  insert into public.friend_asks (from_id, to_id) values (new.pro_id, new.colleague_id)
    on conflict (from_id, to_id) do update set asked_at = now();
  return new;
end;
$$;
revoke all on function public.pro_contacts_before() from public, anon, authenticated;
create or replace trigger pro_contacts_before before insert on public.pro_contacts for each row execute function public.pro_contacts_before();

-- The bell: one note for a request (again only after 30 days, and never after a "no"), one for an accepted request.
create or replace function public.contact_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.friend_asks;
begin
  if exists (select 1 from public.pro_contacts where pro_id = new.colleague_id and colleague_id = new.pro_id) then
    -- friends now: nothing is declined any more, and the note about the request has done its work
    update public.friend_asks set declined_at = null, ended_at = null
     where (from_id = new.pro_id and to_id = new.colleague_id) or (from_id = new.colleague_id and to_id = new.pro_id);
    update public.notifications set read_at = now() where user_id = new.pro_id and read_at is null and link = '/friends?tab=friends#r-' || new.colleague_id;
    if auth.uid() = new.pro_id then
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

-- Ends a friendship, or takes my own request back. Both sides go, so a removed friend is not left behind as a request.
-- The other one is not told.
create or replace function public.remove_friend(other uuid) returns void
language plpgsql security definer set search_path = public as $$
declare friends boolean := exists (select 1 from public.pro_contacts where pro_id = other and colleague_id = auth.uid());
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from public.pro_contacts where pro_id = auth.uid() and colleague_id = other) then return; end if;
  delete from public.pro_contacts where (pro_id = auth.uid() and colleague_id = other) or (pro_id = other and colleague_id = auth.uid());
  -- a request taken back leaves no note behind that opens an empty list (and a new one is told about again)
  delete from public.notifications where user_id = other and read_at is null and link = '/friends?tab=friends#r-' || auth.uid();
  if found then update public.friend_asks set told_at = null where from_id = auth.uid() and to_id = other; end if;
  -- I ended a friendship: my personal link, if they still have it, does not bring it back by itself (0098)
  if friends then
    insert into public.friend_asks (from_id, to_id, asked_at, ended_at) values (other, auth.uid(), now() - interval '1 day', now())
      on conflict (from_id, to_id) do update set ended_at = now();
  end if;
end;
$$;
revoke all on function public.remove_friend(uuid) from public, anon;
grant execute on function public.remove_friend(uuid) to authenticated;

-- "Decline": the request leaves my list and does not come back; the sender still sees "waiting", never a "no". Adding them
-- myself later makes us friends at once.
create or replace function public.decline_friend(other uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from public.pro_contacts where pro_id = other and colleague_id = auth.uid())
     or exists (select 1 from public.pro_contacts where pro_id = auth.uid() and colleague_id = other) then return; end if;
  insert into public.friend_asks (from_id, to_id, asked_at, told_at, declined_at) values (other, auth.uid(), now() - interval '1 day', now(), now())
    on conflict (from_id, to_id) do update set declined_at = now();
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null and link = '/friends?tab=friends#r-' || other;
end;
$$;
revoke all on function public.decline_friend(uuid) from public, anon;
grant execute on function public.decline_friend(uuid) to authenticated;

-- kind: friend (both added), outgoing (I asked), incoming (they asked), declined (they asked, I said no: only I see it).
create or replace function public.my_friends() returns table (pro_id uuid, kind text)
language sql stable security definer set search_path = public as $$
  select coalesce(a.colleague_id, b.pro_id),
         case when a.colleague_id is not null and b.pro_id is not null then 'friend'
              when b.pro_id is null then 'outgoing'
              when exists (select 1 from public.friend_asks x where x.from_id = b.pro_id and x.to_id = auth.uid() and x.declined_at is not null) then 'declined'
              else 'incoming' end
  from (select colleague_id from public.pro_contacts where pro_id = auth.uid()) a
  full join (select pro_id from public.pro_contacts where colleague_id = auth.uid()) b on a.colleague_id = b.pro_id;
$$;

-- 4. Notes about posts ----------------------------------------------------------------------------------------------

-- A post for friends: to friends only (people who saved the page cannot open it). A public post: to those who saved the
-- page, as before. The post of a page still being checked is visible to nobody else yet, so nobody is told.
create or replace function public.post_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  if not public.is_verified_pro(new.pro_id) then return new; end if;
  select display_name into who from public.pros where id = new.pro_id;
  if new.audience = 'friends' then
    perform public.notify(a.colleague_id, format('%s shared a post with friends.', who), '/feed/' || new.id)
      from public.pro_contacts a join public.pro_contacts b on b.pro_id = a.colleague_id and b.colleague_id = a.pro_id
     where a.pro_id = new.pro_id and not public.blocked_between(a.colleague_id, new.pro_id);
  else
    perform public.notify(s.user_id, format('New post from %s.', who), '/feed/' || new.id)
      from public.pro_saves s where s.pro_id = new.pro_id and s.status = 'saved' and not public.blocked_between(s.user_id, new.pro_id);
  end if;
  return new;
end;
$$;

-- 5. A street without its number --------------------------------------------------------------------------------------

-- "1234 Elm St, apt 5" is "Elm St", "Elm Street 1234 #5" is "Elm Street". Numbers that belong to the name stay: "5th Ave",
-- "22nd St", "Highway 1", "Avenue 64".
create or replace function public.street_only(t text) returns text
language plpgsql immutable set search_path = public as $$
declare s text := regexp_replace(coalesce(t, ''), '[[:space:]]+', ' ', 'g'); w text; bare text; prev text := ''; res text := '';
begin
  -- "apt 5", "unit B2", "#5", "кв. 12", "дом 4"
  s := regexp_replace(s, '(^|[ ,;(])(apartment|apt|unit|suite|ste|building|bldg|floor|room|apto|depto|dpto|piso|número|numero|núm|num|no|int|квартира|кв|корпус|корп|дом|д|этаж|подъезд)[.]?[ ]*[-#№]?[ ]*([0-9]+[a-zа-я]?|[a-z][0-9]+|[a-z])(?=$|[ ,;)])', '\1', 'gi');
  s := regexp_replace(s, '[#№][ ]*[0-9a-zа-я]+(-[0-9a-zа-я]+)?', ' ', 'gi');
  foreach w in array regexp_split_to_array(s, ' ') loop
    bare := btrim(w, ',;.()');
    if bare ~* '^[0-9]+[a-zа-я]?([-/]([0-9]+[a-zа-я]?|[a-zа-я]))*$'
       -- "Highway 1", "Route 84"
       and not (bare ~ '^[0-9]{1,3}$' and prev ~* '^(highway|hwy|route|rte|sr|cr|us|ca|i|interstate|carretera|шоссе)$')
       -- "Avenue 64", "N Road 200", "Calle 24": the number is the name (after "Elm Avenue" it is a house)
       and res !~* '^( (n|s|e|w|north|south|east|west)[.]?)?( county)? (avenue|ave|road|rd|calle|avenida)[.]?$' then
      -- a house, flat or ZIP number: left out, with the comma after it
      continue;
    end if;
    res := res || ' ' || w; prev := bare;
  end loop;
  res := regexp_replace(res, '([ ]*[,;])+(?=[ ]*([,;]|$))', '', 'g');
  return nullif(btrim(res, ' ,;-'), '');
end;
$$;
create or replace function public.neighbor_street_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  new.street := public.street_only(new.street);
  return new;
end;
$$;
revoke all on function public.neighbor_street_guard() from public, anon, authenticated;
create or replace trigger neighbor_settings_street before insert or update of street on public.neighbor_settings for each row execute function public.neighbor_street_guard();
update public.neighbor_settings set street = public.street_only(street) where street is distinct from public.street_only(street);
