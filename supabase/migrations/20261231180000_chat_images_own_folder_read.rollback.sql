-- Rollback of 20261231180000_chat_images_own_folder_read: the policy as it stood in production on 2026-12-31 (permissive, select, to public).
begin;
drop policy if exists "chat images own-folder read" on storage.objects;
drop policy if exists "chat images public read" on storage.objects;
create policy "chat images public read" on storage.objects as permissive for select to public
  using (bucket_id = 'chat-images');
commit;
