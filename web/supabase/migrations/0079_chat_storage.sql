-- Private chat photos (Supabase only; the repo's database tests skip this file like 0002). New chat photos are saved in
-- the "chat" bucket, which is not public: a photo opens only for its sender, for the people of the chat it was sent in
-- and for moderators (public.chat_photo_visible, 0078). The site shows it through its own address /chat-photo/<path>,
-- read with the viewer's session. Chat photos sent before this stay where they were (the public "photos" bucket).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('chat', 'chat', false, 10485760, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists chat_photos_read on storage.objects;
create policy chat_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'chat' and public.chat_photo_visible(name));
drop policy if exists chat_photos_write_own on storage.objects;
create policy chat_photos_write_own on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists chat_photos_delete_own on storage.objects;
create policy chat_photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'chat' and (storage.foldername(name))[1] = auth.uid()::text);
