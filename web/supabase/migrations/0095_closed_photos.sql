-- Closed photos (Part 12, package 2). Photos of posts "for friends" and of the Pro Lounge were files in the public photo
-- storage: whoever had the address of a picture could open it, friend or not. New ones go to a storage of their own, the
-- bucket "closed" (0096, Supabase only), and open through the site's address "/closed-photo/<path>", read with the
-- visitor's session. The storage asks closed_photo_visible(): a photo opens for its owner, for moderators, and for whoever
-- may read a record of the owner's that holds it. So it closes by itself when a friendship ends, after a block, and when
-- the record is deleted or removed.
-- The rights are those of the reader on purpose (no "security definer"): the read rules of posts and lounge_posts decide.
create or replace function public.closed_photo_visible(object_name text) returns boolean
language sql stable set search_path = public as $$
  with x as (select split_part(object_name, '/', 1) as folder, array['/closed-photo/' || object_name] as address),
       o as (select x.folder::uuid as id, x.address from x where x.folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  select coalesce((select auth.uid() is not null and (o.id = auth.uid() or public.is_admin()
      -- only a record of the photo's own owner opens it: another person's post that names the address does not
      or exists (select 1 from public.posts p where p.pro_id = o.id and p.photos @> o.address)
      or exists (select 1 from public.lounge_posts l where l.pro_id = o.id and l.photos @> o.address))
    from o), false);
$$;
revoke execute on function public.closed_photo_visible(text) from public, anon;
grant execute on function public.closed_photo_visible(text) to authenticated, service_role;
create index if not exists lounge_posts_pro_idx on public.lounge_posts (pro_id, created_at desc);

-- An empty place in a list of photos (only a call past the forms makes one) stops the page that shows the record.
update public.posts set photos = array_remove(photos, null) where array_position(photos, null) is not null;
update public.questions set photos = array_remove(photos, null) where array_position(photos, null) is not null;
update public.lounge_posts set photos = array_remove(photos, null) where array_position(photos, null) is not null;
update public.client_projects set photos = array_remove(photos, null) where array_position(photos, null) is not null and cardinality(array_remove(photos, null)) > 0;
alter table public.posts drop constraint if exists posts_photos_whole, add constraint posts_photos_whole check (array_position(photos, null) is null);
alter table public.questions drop constraint if exists questions_photos_whole, add constraint questions_photos_whole check (array_position(photos, null) is null);
alter table public.lounge_posts drop constraint if exists lounge_posts_photos_whole, add constraint lounge_posts_photos_whole check (array_position(photos, null) is null);
alter table public.client_projects drop constraint if exists client_projects_photos_whole, add constraint client_projects_photos_whole check (array_position(photos, null) is null) not valid;

-- "Its photos go too": after a person deletes a post, a question, a project or a Lounge post, the site deletes the files
-- as well. Which of them may go: the person's own, uploaded for such a record, and not held by any of their records any more,
-- nor by an open report (the moderator still has to see what was reported).
create or replace function public.loose_photos(urls text[]) returns setof text
language sql stable security definer set search_path = public as $$
  select distinct u from unnest(urls[1:20]) u
  where auth.uid() is not null and u ~ ('/' || auth.uid()::text || '/(post|lounge|question|project)-[0-9a-z.-]+\.jpg$')
    and not exists (select 1 from public.posts r where r.pro_id = auth.uid() and r.photos @> array[u])
    and not exists (select 1 from public.questions r where r.user_id = auth.uid() and r.photos @> array[u])
    and not exists (select 1 from public.lounge_posts r where r.pro_id = auth.uid() and r.photos @> array[u])
    and not exists (select 1 from public.client_projects r where r.client_id = auth.uid() and r.photos @> array[u])
    and not exists (select 1 from public.user_reports r where r.target_id = auth.uid() and r.status = 'open' and r.photos @> array[u]);
$$;
revoke execute on function public.loose_photos(text[]) from public, anon;
grant execute on function public.loose_photos(text[]) to authenticated, service_role;
