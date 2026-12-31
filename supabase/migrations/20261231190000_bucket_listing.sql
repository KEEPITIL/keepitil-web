-- DRAFT, NOT APPLIED. Three public buckets let anyone LIST every object. Public files are served by URL without any select policy, so reading is unaffected.
-- playlist-covers and vs-entries: select narrows to the signed-in user's own folder (their upsert, replace and delete need it). agent-posts is written only by edge functions
-- with the service role, so it keeps no select policy at all. Rollback: 20261231190000_bucket_listing.rollback.sql (the policies exactly as they were in production).
begin;
do $g$
declare b text; p text;
begin
  foreach b in array array['playlist-covers', 'agent-posts', 'vs-entries'] loop
    if not exists (select 1 from storage.buckets where id = b and public) then raise exception 'PRECHECK failed: % must be a public bucket, or reads would break', b; end if;
  end loop;
  foreach p in array array['playlist covers are publicly readable', 'agent_posts_public_read', 'vs_media_read'] loop
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = p) then raise exception 'PRECHECK failed: policy "%" is not there', p; end if;
  end loop;
end $g$;
drop policy "playlist covers are publicly readable" on storage.objects;
drop policy "agent_posts_public_read" on storage.objects;
drop policy "vs_media_read" on storage.objects;
create policy "playlist covers own-folder read" on storage.objects for select to authenticated
  using (bucket_id = 'playlist-covers' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "vs_media own-folder read" on storage.objects for select to authenticated
  using (bucket_id = 'vs-entries' and (storage.foldername(name))[1] = auth.uid()::text);
commit;
