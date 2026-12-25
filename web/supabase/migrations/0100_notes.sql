-- 0100: calmer notifications (Part 12, package 6).
--
--  1. Every notification that is not about a visit, a message, money, company work, safety or a check has a kind, and its
--     reader may switch that kind off. The rest always comes.
--  2. Several comments on one post, replies to one Lounge post or answers to one question are one notification with their
--     number, until it is read.
--  3. Notifications about the Lounge open the post they speak of, an idea for the site too.

-- 1. Kinds --------------------------------------------------------------------------------------------------------------

-- Which kind a notification is, told from its page and its words together (both are written by the functions of this
-- database): "Your post is back on the site" opens a post too, and it always comes. Null: a notification of no such kind.
create or replace function public.note_kind(link text, body text) returns text
language sql immutable as $$
  select case
    when link like '/feed/%' and body ~ ' (commented on your post|new comments on your post)[.]$' then 'comments'
    when link like '/lounge%' and body ~ ' (replied in the Lounge|new replies in the Lounge)[.]$' then 'comments'
    when link like '/questions/%' and body ~ ' (answered your question|new answers to your question|picked your answer as the best)[.]$' then 'answers'
    when link like '/feed/%' and (body like 'New post from %' or body ~ ' shared a post with friends[.]$') then 'posts'
    when link like '/friends?tab=friends%' or (link = '/account' and body ~ ' recommends you on their page[.]$') then 'friends'
    when link like '/questions?%' and body ~ '^[0-9]+ questions? waits? for an answer in your trade[.]$' then 'waiting'
    when link like '/neighbors%' and body ~ ' (recommends a pro to you|new recommendations from neighbors|asks? whom you recommend)[.]$' then 'neighbors'
    when link like '/pro/%#neighbors' and body ~ '^A neighbor from .+ recommends you[.]$' then 'neighbors'
    when link like '/pro/%' and body like 'New verified pro on NovaFides: %' then 'newpros'
    when link like '/my-home%' and body like 'Home reminder: %' then 'home'
  end;
$$;
revoke all on function public.note_kind(text, text) from public, anon, authenticated;

alter table public.profiles add column if not exists notes_off text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_notes_off_check;
alter table public.profiles add constraint profiles_notes_off_check
  check (notes_off <@ array['comments', 'answers', 'posts', 'friends', 'waiting', 'neighbors', 'newpros', 'home'] and cardinality(notes_off) <= 8);

-- The kinds I do not want (the whole list at once); a word that is no kind is left out.
create or replace function public.set_notes_off(kinds text[]) returns void
language sql security definer set search_path = public as $$
  update public.profiles set notes_off = coalesce((select array_agg(distinct k order by k) from unnest(kinds) as k
      where k in ('comments', 'answers', 'posts', 'friends', 'waiting', 'neighbors', 'newpros', 'home')), '{}')
   where id = auth.uid();
$$;
revoke all on function public.set_notes_off(text[]) from public, anon;
grant execute on function public.set_notes_off(text[]) to authenticated;

create or replace function public.note_off(uid uuid, link text, body text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = uid and cardinality(p.notes_off) > 0 and public.note_kind(link, body) = any (p.notes_off));
$$;
revoke all on function public.note_off(uuid, text, text) from public, anon, authenticated;

-- One place for every notification: the office's company, a page its person cannot open (0080), and now a switched-off kind.
create or replace function public.notifications_office() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null and (new.link = '/business' or new.link like '/business#%') then
    new.company_id := (select m.company_id from public.company_members m
                        where m.profile_id = new.user_id and m.role in ('owner', 'manager'));
  end if;
  -- A note about a chat, an office or a client's "I've paid" that its person cannot open (note_reader_ok above) is not
  -- written at all: a manager taken off the team at this very moment gets neither the email nor the client's name in
  -- the bell (Codex Part 6 review 19).
  if not public.note_reader_ok(new) then return null; end if;
  if public.note_off(new.user_id, new.link, new.body) then return null; end if;
  return new;
end;
$$;

-- 2. Several of the same are one ------------------------------------------------------------------------------------------

alter table public.notifications add column if not exists times int not null default 1;

-- `one` for the first; `many` ('%s new comments on your post.') while an earlier one about the same page is not read yet:
-- that one says how many there are now, and stands on top again. Two at the same moment: the second counts itself in.
create or replace function public.notify_again(uid uuid, url text, one text, many text) returns void
language plpgsql security definer set search_path = public as $$
declare n public.notifications;
begin
  if uid is null or public.note_off(uid, url, one) then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('nf_note:' || uid::text || ':' || url, 0));
  select * into n from public.notifications t
   where t.user_id = uid and t.link = url and t.read_at is null and public.note_kind(t.link, t.body) = public.note_kind(url, one)
   order by t.id desc limit 1 for update;
  if n.id is null then perform public.notify(uid, one, url); return; end if;
  update public.notifications set times = n.times + 1, body = format(many, n.times + 1), created_at = now() where id = n.id;
end;
$$;
revoke all on function public.notify_again(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.post_comment_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_again(p.pro_id, '/feed/' || p.id, format('%s commented on your post.', new.author_name), '%s new comments on your post.')
    from public.posts p where p.id = new.post_id and p.pro_id <> new.user_id;
  return new;
end;
$$;

create or replace function public.answer_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_again(q.user_id, '/questions/' || q.id, format('%s answered your question.', new.author_name), '%s new answers to your question.')
    from public.questions q where q.id = new.question_id and q.user_id <> new.pro_id;
  return new;
end;
$$;

-- 3. The Lounge -------------------------------------------------------------------------------------------------------------

-- A Lounge post has a page of its own now, /lounge/<id>; the address in a notification stays the one written so far, and the
-- site sends it on there: it opens the post both before and after the new pages are out, and old notifications need no change.
create or replace function public.lounge_reply_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_again(p.pro_id, '/lounge?id=' || p.id || '#' || p.id, format('%s replied in the Lounge.', new.author_name), '%s new replies in the Lounge.')
    from public.lounge_posts p where p.id = new.post_id and p.pro_id <> new.pro_id;
  return new;
end;
$$;

-- An idea for the site: its own post, not the list of ideas, where a new one without votes stands below the others.
create or replace function public.idea_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'idea' then
    insert into public.notifications (user_id, body, link) select id, 'New idea for the site from ' || new.author_name || '.', '/lounge?id=' || new.id || '#' || new.id from public.profiles where role = 'admin';
  end if;
  return new;
end;
$$;

create or replace function public.set_idea_status(p uuid, s text) returns void
language plpgsql security definer set search_path = public as $$
declare author uuid;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if s is not null and s not in ('planned', 'done', 'later') then raise exception 'bad status'; end if;
  update public.lounge_posts set idea_status = s where id = p and kind = 'idea' returning pro_id into author;
  if author is not null and s is not null then
    insert into public.notifications (user_id, body, link)
    values (author, case s when 'planned' then 'Your idea for the site is planned.' when 'done' then 'Your idea for the site is done.' else 'Your idea for the site is set aside for later.' end, '/lounge?id=' || p || '#' || p);
  end if;
end;
$$;
revoke all on function public.set_idea_status(uuid, text) from public, anon;
grant execute on function public.set_idea_status(uuid, text) to authenticated;

-- Older notifications say "/lounge#<id>": they open the post itself now too, also when many newer ones stand above it.
update public.notifications set link = '/lounge?id=' || substr(link, 9, 36) || '#' || substr(link, 9, 36) where link ~ '^/lounge#[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
