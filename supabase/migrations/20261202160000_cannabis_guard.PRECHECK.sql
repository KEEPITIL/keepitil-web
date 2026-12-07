-- PRECHECK for 20261202160000_cannabis_guard.sql (read-only, run BEFORE applying). Expect 0 rows; any row listed would be refused on its next edit.
select id, slug, title from public.events
where (source in ('organizer','community') or submitted_by is not null)
  and (concat_ws(' ', title, tagline, description, venue, genres) ~* '\m(cannabis|cannabinoids?|marijuana|marihuana|weeds?|thc|ganja|kush|dispensar(y|ies)|pre-?rolls?|bongs?|mary jane|420[ -]friendly|4/20|four[ -]twenty|smoke session|dab (rig|bar)s?|high times)\M|\m420[ -](party|session|event|fest|festival|cup|day|vibes|meetup)\M');
