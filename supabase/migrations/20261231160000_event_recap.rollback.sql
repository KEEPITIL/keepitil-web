-- Rollback of 20261231160000_event_recap. Drops the playlist links and the recap photo list. event_media rows stay: approved photos remain in the Gallery, waiting ones stay hidden.
begin;
drop function if exists public.kil_recap_remove(bigint);
drop function if exists public.kil_recap_approve(bigint);
drop function if exists public.kil_recap_add(text, text);
drop function if exists public.kil_recap_save(text, text);
drop function if exists public.kil_recap_get(text);
drop function if exists public.kil_recap_event(text);
drop table if exists public.event_recap_photos;
drop table if exists public.event_recaps;
commit;
