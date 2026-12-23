-- Rollback of PLAYABLE_ONLY_hide_videos: every hidden video goes back to the status, check stamp and metadata it had, from public.videos_playable_prestate; then the saved rows (and the table) are removed.
begin;
update public.videos v set embed_status = p.embed_status, health_checked_at = p.health_checked_at, metadata = p.metadata, updated_at = p.updated_at
  from public.videos_playable_prestate p where p.id = v.id;
delete from public.videos_playable_prestate;
drop table if exists public.videos_playable_prestate;
commit;
