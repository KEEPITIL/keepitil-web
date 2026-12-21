# DRAFT (not deployed): ingest-seatgeek stores SeatGeek's "time TBD" flag

Why: SeatGeek files a time-TBD event at 03:30 local and sets `time_tbd: true` on the event. The site now hides the time for those rows
(display rule in kil-event-facts.js `isTbdTime`: the 3-30-am listing address, or `features.time_tbd === true`). The flag makes it explicit for NEW rows.

## Edge function change
The one-line change is now a real commit on `supabase/functions/ingest-seatgeek/ingest.mjs` in this PR (commit 1 = the deployed v26 source as served, commit 2 = the change). KODE deploys what merged.

## Backfill (existing rows) — pre-state, apply, rollback
The listing address carries the placeholder, so the flag is derivable from source_url. Only the `time_tbd` key is touched; the backup holds only ids and is NOT exposed:
it lives in the `private_backups` schema (no grants to anon/authenticated, never in the API's exposed schemas) with RLS on as well.
```sql
-- PRE-STATE (expect ~47 upcoming rows)
select count(*) from events where source='seatgeek' and starts_at>now() and source_url ~ '-20\d\d-\d\d-\d\d-3-30-am(/|$)' and coalesce(features->>'time_tbd','')<>'true';
-- BACKUP: ids that do NOT already carry the key (only these will be changed), in a non-exposed schema
create schema if not exists private_backups;
revoke all on schema private_backups from public, anon, authenticated;
create table private_backups.time_tbd_20261221 as
  select id from events where source='seatgeek' and source_url ~ '-20\d\d-\d\d-\d\d-3-30-am(/|$)' and not (coalesce(features,'{}'::jsonb) ? 'time_tbd');
alter table private_backups.time_tbd_20261221 enable row level security;       -- no policies = no access except service role / owner
revoke all on private_backups.time_tbd_20261221 from public, anon, authenticated;
-- APPLY
update events set features = coalesce(features,'{}'::jsonb) || '{"time_tbd":true}'::jsonb
 where id in (select id from private_backups.time_tbd_20261221);
-- ROLLBACK: removes ONLY the time_tbd key from exactly those rows; every other features key (and later edits to them) is untouched
update events set features = features - 'time_tbd' where id in (select id from private_backups.time_tbd_20261221);
-- after the rollback or once confirmed: drop table private_backups.time_tbd_20261221;
```
The site does not need the backfill (it reads the address); it only makes the flag consistent.
