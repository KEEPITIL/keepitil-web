# DRAFT (not deployed): ingest-seatgeek stores SeatGeek's "time TBD" flag

Why: SeatGeek files a time-TBD event at 03:30 local and sets `time_tbd: true` on the event. The site now hides the time for those rows
(display rule in kil-event-facts.js `isTbdTime`: the 3-30-am listing address, or `features.time_tbd === true`). The flag makes it explicit for NEW rows.

## Edge function change (ingest.mjs, buildRow) — KODE deploys
```diff
-    features: { cover_source: img ? img.source : (ph ? 'placeholder' : 'none'), ingested_at: nowIso },
+    features: Object.assign({ cover_source: img ? img.source : (ph ? 'placeholder' : 'none'), ingested_at: nowIso }, e?.time_tbd ? { time_tbd: true } : {}),
```
No other change; no new column (features is the existing jsonb).

## Backfill (existing rows) — pre-state, apply, rollback
The listing address carries the placeholder, so the flag is derivable from source_url.
```sql
-- PRE-STATE (expect ~47 upcoming rows)
select count(*) from events where source='seatgeek' and starts_at>now() and source_url ~ '-20\d\d-\d\d-\d\d-3-30-am(/|$)' and coalesce(features->>'time_tbd','')<>'true';
-- save ids for rollback
create table if not exists _bak_time_tbd_20261221 as select id, features from events where source='seatgeek' and source_url ~ '-20\d\d-\d\d-\d\d-3-30-am(/|$)';
-- APPLY
update events set features = coalesce(features,'{}'::jsonb) || '{"time_tbd":true}'::jsonb
 where source='seatgeek' and source_url ~ '-20\d\d-\d\d-\d\d-3-30-am(/|$)';
-- ROLLBACK
update events e set features = b.features from _bak_time_tbd_20261221 b where e.id=b.id;
```
The site does not need the backfill (it reads the address); it only makes the flag consistent.
