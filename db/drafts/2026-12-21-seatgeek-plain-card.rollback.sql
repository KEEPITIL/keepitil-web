-- ROLLBACK for 2026-12-21-seatgeek-plain-card.sql. DRAFT, NOT APPLIED. Exact: every row gets back ITS OWN old cover_url and old cover_source, then the two keys are removed.
-- Only rows the apply touched (features ? 'cover_prev') are changed; anything else is left alone. Substitute :EXPECTED with the number of rows the apply updated (1327).
begin;
do $$
declare n int;
begin
  update events
     set cover_url = features->>'cover_prev',
         features  = jsonb_set(features - 'cover_prev' - 'cover_source_prev', '{cover_source}', features->'cover_source_prev')
   where features ? 'cover_prev' and features ? 'cover_source_prev';
  get diagnostics n = row_count;
  if n <> :EXPECTED then raise exception 'seatgeek plain-card rollback: expected % rows, restored %', :EXPECTED, n; end if;
end $$;
commit;
