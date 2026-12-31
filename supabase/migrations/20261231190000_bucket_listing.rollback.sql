-- Rollback of 20261231190000_bucket_listing: the three policies as they stood in production on 2026-12-31 (permissive, select, to public).
begin;
drop policy if exists "playlist covers own-folder read" on storage.objects;
drop policy if exists "vs_media own-folder read" on storage.objects;
drop policy if exists "playlist covers are publicly readable" on storage.objects;
drop policy if exists "agent_posts_public_read" on storage.objects;
drop policy if exists "vs_media_read" on storage.objects;
create policy "playlist covers are publicly readable" on storage.objects as permissive for select to public using (bucket_id = 'playlist-covers');
create policy "agent_posts_public_read" on storage.objects as permissive for select to public using (bucket_id = 'agent-posts');
create policy "vs_media_read" on storage.objects as permissive for select to public using (bucket_id = 'vs-entries');
commit;
