-- DRAFT: NOT APPLIED. Grok applies to keepitil-prod after review, a fresh verified backup, and the PRECHECK below (20261129090000_events_unlisted_link_only.PRECHECK.sql,
-- read-only SELECTs). Rollback beside it (20261129090000_events_unlisted_link_only.rollback.sql).
--
-- UNLISTED EVENTS ARE LINK-ONLY (K2, Grok's priority 2026-11-29).
--   "Show on Explore" off must mean: not in any list a stranger can read, but the event still works for anyone who has its link.
--   Found: the public SELECT policy on public.events is only  status = 'published'  (anon, authenticated), so any client with the public key can
--   list EVERY published event, unlisted ones included, with one request. The site's own lists filter show_on_explore in the query (web #552),
--   but the table itself does not.
--
-- WHAT THIS DOES
--   1. events_public_read (anon, authenticated) becomes  status = 'published' AND show_on_explore IS NOT FALSE.  Owners (events_owner_read: submitter,
--      owner_handle, admin) keep their own access unchanged. Nothing else on the table changes.
--   2. get_public_event(p_id bigint, p_slug text): SECURITY DEFINER, search_path '', returns ONE published event, listed or unlisted, by EXACT id or
--      EXACT slug (no fuzzy match, never a list, never a draft/review/cancelled row). Granted to anon and authenticated only.
--      The event page already reads through get_event_view (SECURITY DEFINER, unaffected); get_public_event replaces the one direct table read by id.
--   3. Three policies read public.events from INSIDE their own check, as the calling role, so the tighter policy would have broken them:
--        ticket_tiers.tiers_public_read   EXISTS (select 1 from events e where e.id = ticket_tiers.event_id and e.status = 'published')
--        and My tickets (event_orders embed events(...)): a buyer's own order could no longer show the event they bought a ticket for.
--        event_orders.event_orders_organizer_read  event_id IN (select events.id from events where events.owner_handle = my_handle())
--        Grok found (2026-11-29) that this one also breaks: its events subquery runs as the caller, so once public_read hides an unlisted event, the
--        organizer of a published+unlisted event can lose sight of its orders unless events_owner_read happens to match. And my_handle() (app_users.handle)
--        and my_profile_slug() (profile_owners.profile_slug, limit 1, no ORDER BY) DIFFER for 4 of 5 owners on prod, so events_owner_read matching is luck.
--        Fix: kil_is_event_organizer(event_id), SECURITY DEFINER, same predicate as events_owner_read minus is_admin():
--          owner_handle = my_handle() OR owner_handle = my_profile_slug() OR submitted_by = auth.uid().
--        NOTE (a deliberate widening, for Grok): the old policy matched owner_handle = my_handle() ONLY. The new one also matches the profile slug and the
--        submitter, so an organizer whose event is stored under their profile slug (or who submitted it) now sees that event's orders. That is the
--        ownership rule events_owner_read already applies to the event row itself; admins are NOT added.
--      Both go through two small SECURITY DEFINER helpers (kil_event_is_published, kil_ticket_holder_of). A policy on events that reads event_orders
--      directly would recurse (event_orders_organizer_read reads events), a SECURITY DEFINER helper does not.
--      Behaviour for a published unlisted event: tiers stay readable (so the link works and tickets can be bought), the buyer keeps seeing their event.
--
-- WHAT DOES NOT CHANGE
--   Explore, the Scene, the homepage calendar and the sitemap already filter show_on_explore and list the same rows. Owners and admins see all
--   their events. get_event_view and every other SECURITY DEFINER path keep reading the table as owner. No data is touched, no column is added.
--
-- KNOWN LIMIT (stated, not hidden): "unlisted" is link-only, not secret. A slug is guessable from the title, and event ids are sequential, so
--   get_public_event can be probed one id at a time. A truly private event needs the existing password protection.
begin;

-- guard: the live objects are exactly what this draft was written against. Refuse to run on anything else.
do $$
declare v_pub text; v_tier text; v_org text; v_cnt int;
begin
  select qual into v_pub from pg_policies where schemaname = 'public' and tablename = 'events' and policyname = 'events_public_read' and cmd = 'SELECT' and roles = '{anon,authenticated}';
  if v_pub is distinct from '(status = ''published''::text)' then
    raise exception 'events_public_read is not the expected definition (got: %)', v_pub; end if;
  select qual into v_tier from pg_policies where schemaname = 'public' and tablename = 'ticket_tiers' and policyname = 'tiers_public_read' and cmd = 'SELECT';
  if v_tier is null or v_tier not like '%e.status = ''published''::text%' then
    raise exception 'tiers_public_read is not the expected definition (got: %)', v_tier; end if;
  select regexp_replace(qual, '\s+', ' ', 'g') into v_org from pg_policies where schemaname = 'public' and tablename = 'event_orders' and policyname = 'event_orders_organizer_read' and cmd = 'SELECT' and roles = '{authenticated}';
  if v_org is distinct from '(event_id IN ( SELECT events.id FROM events WHERE (events.owner_handle = my_handle())))' then
    raise exception 'event_orders_organizer_read is not the expected definition (got: %)', v_org; end if;
  select count(*) into v_cnt from pg_proc where pronamespace = 'public'::regnamespace and proname in ('my_handle', 'my_profile_slug');
  if v_cnt <> 2 then raise exception 'my_handle() / my_profile_slug() are not both present'; end if;
  select count(*) into v_cnt from pg_proc where pronamespace = 'public'::regnamespace and proname = 'my_email';
  if v_cnt <> 1 then raise exception 'public.my_email() is missing'; end if;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('get_public_event', 'kil_event_is_published', 'kil_ticket_holder_of', 'kil_is_event_organizer')) then
    raise exception 'already applied: one of the new functions exists'; end if;
end $$;

-- helper 1: is this event published (any listing state)? Used inside ticket_tiers.tiers_public_read.
create function public.kil_event_is_published(p_event_id bigint) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event_id and e.status = 'published');
$$;
-- helper 2: does the signed-in user hold an order for this event? Used by the ticket-holder read policy on events.
create function public.kil_ticket_holder_of(p_event_id bigint) returns boolean
  language sql stable security definer set search_path = '' as $$
  select p_event_id is not null and exists (select 1 from public.event_orders o where o.event_id = p_event_id and o.buyer_email = public.my_email());
$$;
-- helper 3: is the signed-in user the organizer of this event? Used by event_orders_organizer_read. The predicate is events_owner_read's, minus is_admin().
create function public.kil_is_event_organizer(p_event_id bigint) returns boolean
  language sql stable security definer set search_path = '' as $$
  select p_event_id is not null and exists (
    select 1 from public.events e
    where e.id = p_event_id
      and ( e.owner_handle = public.my_handle()
         or e.owner_handle = public.my_profile_slug()
         or e.submitted_by = auth.uid() ));
$$;
revoke all on function public.kil_event_is_published(bigint), public.kil_ticket_holder_of(bigint), public.kil_is_event_organizer(bigint) from public;
-- Supabase's default privileges also grant EXECUTE on new public functions to anon directly, which "from public" does not remove: take it away where it is not wanted
revoke all on function public.kil_ticket_holder_of(bigint), public.kil_is_event_organizer(bigint) from anon;
grant execute on function public.kil_event_is_published(bigint) to anon, authenticated;
grant execute on function public.kil_ticket_holder_of(bigint) to authenticated;
grant execute on function public.kil_is_event_organizer(bigint) to authenticated;

-- the single-event read: exact id or exact slug, published only, one row, never a list.
create function public.get_public_event(p_id bigint default null, p_slug text default null)
  returns table (id bigint, slug text, title text, tagline text, description text, venue text, city text, state text, county text, tz text,
                 starts_at timestamptz, ends_at timestamptz, cover_url text, genres text, owner_handle text, listed boolean)
  language sql stable security definer set search_path = '' as $$
  select e.id, e.slug, e.title, e.tagline, e.description, e.venue, e.city, e.state, e.county, e.tz,
         e.starts_at, e.ends_at, e.cover_url, e.genres, e.owner_handle, (e.show_on_explore is not false)
  from public.events e
  where e.status = 'published'
    and ( (p_id is not null and e.id = p_id)
       or (p_id is null and p_slug is not null and e.slug = p_slug) )
  limit 1;
$$;
revoke all on function public.get_public_event(bigint, text) from public;
grant execute on function public.get_public_event(bigint, text) to anon, authenticated;

-- the policy swap
drop policy events_public_read on public.events;
create policy events_public_read on public.events for select to anon, authenticated
  using (status = 'published' and show_on_explore is not false);
-- a buyer keeps reading the events they hold a ticket for (My tickets embeds events(...)), listed or not
create policy events_ticket_holder_read on public.events for select to authenticated
  using (status = 'published' and public.kil_ticket_holder_of(id));

drop policy event_orders_organizer_read on public.event_orders;
create policy event_orders_organizer_read on public.event_orders for select to authenticated
  using (public.kil_is_event_organizer(event_id));

drop policy tiers_public_read on public.ticket_tiers;
create policy tiers_public_read on public.ticket_tiers for select to anon, authenticated
  using (public.kil_event_is_published(event_id));

commit;
