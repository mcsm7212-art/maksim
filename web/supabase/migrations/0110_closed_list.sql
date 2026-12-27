-- The list of the photo files is closed (Supabase only; the repo's database tests skip this file like 0002, 0079 and 0096).
-- The photos of pages, requests and jobs open by their address, and the address holds a part nobody can guess. But the read rule
-- of the storage was for everybody, so anybody with the public key of the site, also without signing in, could ask for the list of
-- all folders and files: with the list no address is a secret any more, also not the photo of a client's bathroom in a request.
-- Only the owner of a folder may list it now: closing an account and "Delete" need that. A public address opens as before, without
-- any rule: the bucket is public. (And a photo taken at a job only as long as that job is theirs to read: photo_listed, 0109.)
drop policy if exists photos_read on storage.objects;
create policy photos_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text and public.photo_listed(name));

-- And a photo that a record shows stays the photo it was. The site gives every file a name of its own and never writes over one, but the
-- rules let the owner of a folder do it past the site: another face beside "ID checked", another picture than the one the client agreed
-- to. No writing over a file any more, and no new file under a name that a record shows (photo_name_free, 0109).
drop policy if exists photos_update_own on storage.objects;
drop policy if exists photos_write_own on storage.objects;
create policy photos_write_own on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text and public.photo_name_free(name));

-- The same in the private bucket of the chats (0079). A photo that was sent stays in the chat as the other side got it, also after a report:
-- its sender could take the file away past the site and put another one under its name. (The site itself deletes nothing in this bucket.)
drop policy if exists chat_photos_write_own on storage.objects;
create policy chat_photos_write_own on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and (storage.foldername(name))[1] = auth.uid()::text and public.photo_name_free(name));
drop policy if exists chat_photos_delete_own on storage.objects;
create policy chat_photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'chat' and (storage.foldername(name))[1] = auth.uid()::text and public.photo_name_free(name));

-- And in the bucket of the pages: the photos of a request lie here, and they stand in the chat of every pro it went to (photo_may_go, 0109).
-- What the site deletes goes as before: the photos of a deleted record, the files of a closed account (without those in its chats).
drop policy if exists photos_delete_own on storage.objects;
create policy photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text and public.photo_may_go(name));

-- And in the closed storage (0096): as before one's own file that no record and no open report holds, and not while one is being written with it.
drop policy if exists closed_photos_delete_own on storage.objects;
create policy closed_photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'closed' and (storage.foldername(name))[1] = auth.uid()::text and public.closed_may_go(name));

-- Does the file of this address lie in the storage (asked by photos_own, 0109, before a post, a talk, a question or a project names it)?
create or replace function public.photo_lies(u text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from storage.objects o where o.name = substring(u from '[^/]+/[^/]+$')
    and o.bucket_id = case when u like '/closed-photo/%' then 'closed' when u like '/chat-photo/%' then 'chat' else 'photos' end);
$$;
revoke all on function public.photo_lies(text) from public, anon, authenticated;

-- The photos of a closed account that waited in an open report (photo_left_over, 0109): the administrator finds and deletes them once that
-- report is decided. No other file of anybody opens to them by this.
drop policy if exists left_over_photos_read on storage.objects;
create policy left_over_photos_read on storage.objects for select to authenticated
  using (bucket_id in ('photos', 'closed') and (select public.is_admin()) and public.photo_left_over(name));
drop policy if exists left_over_photos_delete on storage.objects;
create policy left_over_photos_delete on storage.objects for delete to authenticated
  using (bucket_id in ('photos', 'closed') and (select public.is_admin()) and public.photo_left_over(name));

-- Which files these are. The storage may not answer in the very moment of the decision, or when somebody closes their account: the records are
-- changed by then, and nobody knows any more what they showed. So the list is made anew each time, from the folders of the closed accounts.
-- The administrator's section asks for it behind every visit and takes these files away (lib/photo-place.ts dropLeftOver); the rest comes
-- with the next visit. (The range of names is a folder: '0' is the sign after '/'. So the index over the names answers.)
create or replace function public.left_over_files(most int default 300) returns table (bucket text, file text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then return; end if;
  return query
    select o.bucket_id::text, o.name::text from auth.users u join storage.objects o on o.name ~>=~ (u.id || '/') and o.name ~<~ (u.id || '0')
     where u.email like 'deleted-%@deleted.novafides.invalid' and o.bucket_id in ('photos', 'closed') and public.photo_left_over(o.name)
     order by o.bucket_id, o.name limit greatest(1, least(coalesce(most, 300), 1000));
end;
$$;
revoke all on function public.left_over_files(int) from public, anon, authenticated;
grant execute on function public.left_over_files(int) to authenticated;
