-- DRAFT, NOT APPLIED. "chat images public read" lets anyone LIST every object in chat-images. Files in a public bucket are served by URL without any select policy,
-- so reading is unaffected; listing (and the authenticated download / signed URL calls) narrows to the signed-in user's own folder. No client or edge code lists the bucket.
-- Rollback: 20261231180000_chat_images_own_folder_read.rollback.sql (recreates the old policy exactly).
begin;
do $g$ begin
  if not exists (select 1 from storage.buckets where id = 'chat-images' and public) then raise exception 'PRECHECK failed: chat-images must be a public bucket, or reads would break'; end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'chat images public read') then
    raise exception 'PRECHECK failed: "chat images public read" is not there'; end if;
end $g$;
drop policy "chat images public read" on storage.objects;
create policy "chat images own-folder read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-images' and (storage.foldername(name))[1] = auth.uid()::text);
commit;
