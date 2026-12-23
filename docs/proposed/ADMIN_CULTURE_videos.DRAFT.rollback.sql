-- ROLLBACK for ADMIN_CULTURE_videos.DRAFT.sql. Removes only what that draft created. public.videos and public.videos_playable_prestate are never dropped or rewritten here.
-- BEFORE running: keep the audit trail:  \copy (select * from public.admin_video_audit order by id) to 'admin_video_audit.csv' csv header   (sha256 the file)
-- NOTE: states the admin functions changed on videos (hide/unhide/approve/restore) stay as they are; undo them with the audit rows (before/after) if needed.
begin;
drop function if exists public.admin_video_audit_list(int);
drop function if exists public.admin_dismiss_video_flag(text, text);
drop function if exists public.admin_restore_video(uuid, text);
drop function if exists public.admin_set_video_state(uuid, text, text);
drop function if exists public.admin_list_videos(text, text, int, timestamptz, uuid);
drop table if exists public.admin_video_audit;
commit;
