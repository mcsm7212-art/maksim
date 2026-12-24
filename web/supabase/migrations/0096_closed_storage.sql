-- The storage of closed photos (Supabase only; the repo's database tests skip this file like 0002 and 0079). A file is
-- written once by a pro into the folder with their id, under the name the site gives it, and is never changed.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('closed', 'closed', false, 10485760, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists closed_photos_read on storage.objects;
create policy closed_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'closed' and public.closed_photo_visible(name));
drop policy if exists closed_photos_write_own on storage.objects;
create policy closed_photos_write_own on storage.objects for insert to authenticated
  with check (bucket_id = 'closed' and (storage.foldername(name))[1] = auth.uid()::text
    and name ~ '^[0-9a-f-]{36}/(post|lounge)-[0-9]{12,14}-[a-z0-9]{5}\.jpg$'
    and exists (select 1 from public.pros p where p.id = auth.uid()));
drop policy if exists closed_photos_delete_own on storage.objects;
-- one's own file, once no record and no open report holds it: a reported photo waits for the moderator (0095)
create policy closed_photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'closed' and (storage.foldername(name))[1] = auth.uid()::text
    and exists (select 1 from public.loose_photos(array['/closed-photo/' || name])));
