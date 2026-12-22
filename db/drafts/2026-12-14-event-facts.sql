-- DRAFT (not applied): event facts for the EDM-Train-style event page and cards. Muse live check 2026-12-14 09:13 PT.
-- Needs KODE + Muse PASS, a sha256 dump of public.events and get_event_view, and the rollback file next to this one. NOT applied to prod by the web PR.
-- What the code already does with these (assets/js/kil-event-facts.js, event-page.js, index.html): shows them when present, hides each part when empty.
--   street_address      -> "Venue · 601 F St NW, Washington, DC" on the hero line, the Where fact and JSON-LD streetAddress
--   price_min_cents / price_max_cents / price_currency / is_free -> price or FREE chip on the event page, price on cards, button label (RSVP / Tickets on <seller>)
--   lineup (text[])     -> Lineup section (the title's "with A, B and more" list is parsed when this is empty)
-- After this is applied, ONE follow-up code change adds price_min_cents,price_max_cents,is_free to the home list select (index.html evxPage) and the pinned tests (events-client-reads, discover-feed-order); cards show no price until then.
-- DATA is separate from this DDL: the importer (seatgeek / ticketmaster ingest, outside this repo) must fill the columns, and write a real performer/event image into cover_url
-- instead of features.cover_source = 'placeholder' (1,807 of 1,816 upcoming events carry the generic placeholder today). No flyer, address, price or lineup is guessed in code.

begin;

alter table public.events
  add column if not exists street_address  text,
  add column if not exists price_min_cents integer check (price_min_cents is null or price_min_cents >= 0),
  add column if not exists price_max_cents integer check (price_max_cents is null or price_max_cents >= 0),
  add column if not exists price_currency  text    default 'usd',
  add column if not exists is_free         boolean,
  add column if not exists lineup          text[];

-- get_event_view returns the new columns (appended, so existing callers that read by name are unaffected). RETURNS TABLE changes, so drop and recreate; keep the same grants.
drop function if exists public.get_event_view(text);
create function public.get_event_view(p_slug text)
 returns table(id bigint, slug text, title text, tagline text, description text, venue text, city text, starts_at timestamp with time zone, genres text, cover_url text, status text, reg_questions jsonb, show_lineup boolean, show_gallery boolean, show_feed boolean, series_id uuid, owner_handle text, owner_name text, is_external boolean, source_url text, state text, county text, tz text, ends_at timestamp with time zone,
               street_address text, price_min_cents integer, price_max_cents integer, price_currency text, is_free boolean, lineup text[])
 language sql
 stable security definer
 set search_path to ''
as $function$
  select e.id, e.slug, e.title, e.tagline, e.description, e.venue, e.city, e.starts_at, e.genres,
         e.cover_url, e.status, e.reg_questions,
         e.show_lineup, e.show_gallery, e.show_feed, e.series_id,
         e.owner_handle,
         coalesce((select u.display_name from public.app_users u where u.handle=e.owner_handle),
                  (select m.display_name from public.profile_meta m where m.slug=e.owner_handle)),
         (e.source_url is not null and btrim(e.source_url) <> ''),
         e.source_url,
         e.state, e.county, e.tz, e.ends_at,
         e.street_address, e.price_min_cents, e.price_max_cents, e.price_currency, e.is_free, e.lineup
  from public.events e
  where ( e.slug = p_slug
          or regexp_replace(lower(e.slug),'[^a-z0-9]','','g') = regexp_replace(lower(p_slug),'[^a-z0-9]','','g') )
    and ( e.status in ('published', 'cancelled')
          or e.owner_handle = (select handle from public.app_users where id = auth.uid())
          or public.is_admin() )
  order by (e.slug = p_slug) desc
  limit 1;
$function$;

-- Same grants the old function had (check with: select grantee, privilege_type from information_schema.routine_privileges where routine_name='get_event_view'; KODE to confirm before apply).
grant execute on function public.get_event_view(text) to anon, authenticated;

-- The home list reads public.events directly with the anon key: if column-level grants are used on events, grant select on the three price columns too.
-- grant select (price_min_cents, price_max_cents, is_free) on public.events to anon, authenticated;   -- ONLY if events uses column grants

commit;
