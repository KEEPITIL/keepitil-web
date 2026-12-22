-- DRAFT, NOT APPLIED. 2026-12-21. KODE applies it after Muse PASS + sha256 dump + the SAVED COPY below. Nothing here has been run against prod.
-- Rule (Muse's decision, handed down by Joe): SeatGeek events on KEEPITIL show the PLAIN BRANDED CARD, no SeatGeek event/performer/venue image.
-- Pairs with the ingest-seatgeek change (pickImage returns null, so new rows already get the placeholder) and the event.html preconnect removal.
--
-- PRE-STATE COUNTS (read-only, run these first; on 2026-12-21 they returned 1327 / 0 / 6810):
--   select count(*) from events where source = 'seatgeek' and cover_url like 'https://seatgeekimages.com/%' and features->>'cover_source' = 'performer';   -- rows this touches: 1327
--   select count(*) from events where cover_url ilike '%seatgeekimages%' and not (source = 'seatgeek' and cover_url like 'https://seatgeekimages.com/%' and features->>'cover_source' = 'performer');   -- must be 0 (nothing else carries SeatGeek art)
--   select count(*) from events where (source_url ilike '%seatgeek.com%' or source ilike 'seatgeek') and features->>'cover_source' = 'placeholder';   -- already plain: 6810
--
-- STEP 1, SAVED COPY (read-only SELECT; run it, paste its single output cell into a file, take the sha256, keep it with the dump). It is the exact rollback input:
--   select 'update events e set cover_url = v.c, features = jsonb_set(e.features, ''{cover_source}'', to_jsonb(v.s::text)) from (values ' ||
--          string_agg(format('(%s, %L, %L)', id, cover_url, features->>'cover_source'), ', ' order by id) ||
--          ') as v(id, c, s) where e.id = v.id;' as rollback_sql, count(*) as rows_saved
--   from events where source = 'seatgeek' and cover_url like 'https://seatgeekimages.com/%' and features->>'cover_source' = 'performer';
--   (rows_saved must equal the count above. Running that saved rollback_sql restores each row's old cover_url and old cover_source exactly.)
--
-- STEP 2, APPLY (one transaction; aborts if the row count is not what STEP 1 saved). Replace :EXPECTED with the rows_saved number from STEP 1 (1327 on 12-21).
begin;
do $$
declare n int;
begin
  update events
     set cover_url = 'https://keepitil.com/assets/images/event-placeholder.svg',
         features  = jsonb_set(features, '{cover_source}', '"placeholder"')
   where source = 'seatgeek'
     and cover_url like 'https://seatgeekimages.com/%'
     and features->>'cover_source' = 'performer';
  get diagnostics n = row_count;
  if n <> :EXPECTED then raise exception 'seatgeek plain-card: expected % rows, updated %', :EXPECTED, n; end if;
end $$;
commit;
--
-- POST-STATE (read-only): the first query below must now return 0, the second 1327 more than before (8137 total plain):
--   select count(*) from events where cover_url ilike '%seatgeekimages%';
--   select count(*) from events where (source_url ilike '%seatgeek.com%' or source ilike 'seatgeek') and features->>'cover_source' = 'placeholder';
--
-- ROLLBACK: run the rollback_sql text saved in STEP 1 (a single UPDATE ... FROM (VALUES ...) keyed on id, restoring cover_url and features.cover_source per row).
-- No DDL anywhere (no backup table): the saved copy is a values list, per the no-DDL-on-prod rule.
-- AFTER APPLY: the prerendered event pages and sitemap regenerate on the nightly run (or trigger the "regenerate prerendered event pages" workflow) so the og:image / preload / flyer tags stop pointing at seatgeekimages.com.
-- NOTE: `:EXPECTED` is a placeholder token, not psql syntax; substitute the number before running it.
