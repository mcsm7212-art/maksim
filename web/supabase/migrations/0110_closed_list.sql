-- The list of the photo files is closed (Supabase only; the repo's database tests skip this file like 0002, 0079 and 0096).
-- The photos of pages, requests and jobs open by their address, and the address holds a part nobody can guess. But the read rule
-- of the storage was for everybody, so anybody with the public key of the site, also without signing in, could ask for the list of
-- all folders and files: with the list no address is a secret any more, also not the photo of a client's bathroom in a request.
-- Only the owner of a folder may list it now: closing an account and "Delete" need that. A public address opens as before, without
-- any rule: the bucket is public.
drop policy if exists photos_read on storage.objects;
create policy photos_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
