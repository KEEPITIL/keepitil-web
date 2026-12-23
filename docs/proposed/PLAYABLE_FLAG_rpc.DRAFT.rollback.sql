-- ROLLBACK for PLAYABLE_FLAG_rpc.DRAFT.sql. Removes only what that draft created; public.videos is never touched.
-- BEFORE running: keep the flags if anyone wants them:  \copy (select * from public.video_playable_flags order by reports desc) to 'video_playable_flags.csv' csv header   (sha256 the file)
begin;
revoke execute on function public.flag_video_unplayable(text, int) from anon, authenticated;
drop function if exists public.flag_video_unplayable(text, int);
drop table if exists public.video_playable_flags;
commit;
-- The page keeps calling the RPC after a rollback; that POST just fails (404) and is swallowed. Nothing else depends on it, and no video was ever hidden by it.
