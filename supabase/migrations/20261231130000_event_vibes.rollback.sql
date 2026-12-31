-- Rollback of 20261231130000_event_vibes. Drops the tags that were set.
begin;
drop function if exists public.kil_set_event_vibes(text, text[]);
alter table public.events drop column if exists vibe_tags;
commit;
