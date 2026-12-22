-- DRAFT, NOT APPLIED. 2026-12-21 (v2: the exact old values are kept IN THE ROW, so no file/dump of values is needed). KODE applies it after Muse PASS + sha256 dump.
-- Rule (Muse's decision, handed down by Joe): SeatGeek events on KEEPITIL show the PLAIN BRANDED CARD, no SeatGeek event/performer/venue image.
-- Pairs with the ingest-seatgeek change (pickImage returns null, deployed as v27) and the event.html preconnect removal.
--
-- PRE-STATE COUNTS (read-only, run these first; on 2026-12-21 they returned 1327 / 0 / 6810):
--   select count(*) from events where source = 'seatgeek' and cover_url like 'https://seatgeekimages.com/%' and features->>'cover_source' = 'performer';   -- rows this touches: 1327
--   select count(*) from events where cover_url ilike '%seatgeekimages%' and not (source = 'seatgeek' and cover_url like 'https://seatgeekimages.com/%' and features->>'cover_source' = 'performer');   -- must be 0 (nothing else carries SeatGeek art)
--   select count(*) from events where (source_url ilike '%seatgeek.com%' or source ilike 'seatgeek') and features->>'cover_source' = 'placeholder';   -- already plain: 6810
--
-- APPLY (one transaction; aborts if the row count is not :EXPECTED). Substitute :EXPECTED with 1327 (the first count above) before running; it is a placeholder token, not psql syntax.
-- Each touched row keeps its exact old values in features.cover_prev (old cover_url) and features.cover_source_prev (old cover_source). Nothing in the site or app renders those keys
-- (checked 2026-12-21: event pages read only features.time_tbd and features.cover_source). No DDL, no backup table.
begin;
do $$
declare n int;
begin
  update events
     set features  = features || jsonb_build_object('cover_prev', cover_url, 'cover_source_prev', features->>'cover_source', 'cover_source', 'placeholder'),
         cover_url = 'https://keepitil.com/assets/images/event-placeholder.svg'
   where source = 'seatgeek'
     and cover_url like 'https://seatgeekimages.com/%'
     and features->>'cover_source' = 'performer';
  get diagnostics n = row_count;
  if n <> :EXPECTED then raise exception 'seatgeek plain-card: expected % rows, updated %', :EXPECTED, n; end if;
end $$;
commit;
--
-- POST-STATE (read-only): the first must be 0, the second 1327, the third 8137 (plain total):
--   select count(*) from events where cover_url ilike '%seatgeekimages%';
--   select count(*) from events where features ? 'cover_prev';
--   select count(*) from events where (source_url ilike '%seatgeek.com%' or source ilike 'seatgeek') and features->>'cover_source' = 'placeholder';
--
-- ROLLBACK: db/drafts/2026-12-21-seatgeek-plain-card.rollback.sql (restores each row's own cover_url and cover_source from the row, then drops the two keys).
-- AFTER APPLY: regenerate the prerendered event pages (workflow "regenerate prerendered event pages", or the nightly) so og:image / preload / flyer tags stop pointing at seatgeekimages.com.
-- CLEANUP (optional, later, once Muse is happy; a second UPDATE, not DDL): features = features - 'cover_prev' - 'cover_source_prev' where features ? 'cover_prev'  (this deletes the rollback data).
