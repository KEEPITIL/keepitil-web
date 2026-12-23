-- ROLLBACK for PLAYABLE_FLAG_rpc.DRAFT.sql. Removes only what that draft created; public.videos is never touched.
begin;
drop function if exists public.flag_video_unplayable(text, int);
drop table if exists public.video_playable_flags;
commit;
