-- Rollback of 20261231140000_artist_drops. DELETES every drop page and its notify list: dump artist_drops and drop_signups first.
begin;
drop function if exists public.kil_drop_get(text);
drop function if exists public.kil_drop_leave(text, text);
drop function if exists public.kil_drop_artist(uuid);
drop function if exists public.kil_drop_notify(text, text, text, text);
drop function if exists public.kil_drop_save(text, text, text, text, timestamptz, boolean);
drop function if exists public.kil_drop_mine();
drop function if exists public.kil_drop_list(text);
drop function if exists public.kil_drop_delete(text);
drop table if exists public.drop_signups;
drop table if exists public.artist_drops;
commit;
