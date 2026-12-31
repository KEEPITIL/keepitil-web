-- Rollback of 20261231170000_event_recap. Drops the playlist links and the recap photo list. event_media rows stay: approved photos remain in the Gallery, waiting ones stay hidden, and their private files stay in event-media/recap/.
begin;
drop function if exists public.kil_recap_remove(bigint);
drop function if exists public.kil_recap_queue();
drop function if exists public.kil_recap_approve(bigint, text);
drop policy if exists "kil recap pending upload own event" on storage.objects;
drop policy if exists "kil recap pending read own or admin" on storage.objects;
drop policy if exists "kil recap pending delete own or admin" on storage.objects;
drop function if exists public.kil_recap_add(text, text);
drop function if exists public.kil_recap_save(text, text);
drop function if exists public.kil_recap_get(text);
drop function if exists public.kil_recap_can_upload(text);
drop function if exists public.kil_recap_event(text);
drop table if exists public.event_recap_photos;
drop table if exists public.event_recaps;
commit;
