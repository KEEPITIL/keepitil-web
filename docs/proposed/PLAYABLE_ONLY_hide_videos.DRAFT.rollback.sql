-- Rollback of PLAYABLE_ONLY_hide_videos. A hidden video goes back to the status, check stamp, metadata and updated_at it had (from public.videos_playable_prestate) ONLY IF it still matches what the hide set:
-- embed_status 'unavailable' and updated_at = the moment it was hidden (prestate.hidden_at; the hide ran in one transaction, so both are the same now()). A row changed since (by check-playable, an admin, ingest)
-- is SKIPPED, left exactly as it is, and reported below (its saved state stays in the table). Only restored rows are forgotten; the table is dropped only when nothing is left in it.
begin;
create temp table pv_restored (id uuid) on commit drop;
with r as (
  update public.videos v set embed_status = p.embed_status, health_checked_at = p.health_checked_at, metadata = p.metadata, updated_at = p.updated_at
    from public.videos_playable_prestate p
   where p.id = v.id and v.embed_status = 'unavailable' and v.updated_at = p.hidden_at
  returning v.id)
insert into pv_restored select id from r;
do $pvr$ declare s record; begin
  for s in select p.id, p.external_id from public.videos_playable_prestate p where p.id not in (select id from pv_restored) loop
    raise notice 'rollback SKIPPED % (%): changed since it was hidden, or no longer there; its saved state is kept in public.videos_playable_prestate', s.id, s.external_id;
  end loop;
end $pvr$;
delete from public.videos_playable_prestate where id in (select id from pv_restored);
do $pvd$ begin
  if not exists (select 1 from public.videos_playable_prestate) then drop table public.videos_playable_prestate; end if;
end $pvd$;
drop table if exists public.playable_run_lock;   -- the run lock (check-playable stops running 429/503 once it is gone: take the function off its schedule first)
commit;
