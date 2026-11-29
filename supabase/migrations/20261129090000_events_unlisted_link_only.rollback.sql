-- ROLLBACK of 20261129090000_events_unlisted_link_only.sql: restores the policies exactly as they were on keepitil-prod 2026-11-29, then drops what the
-- draft added. After this, unlisted published events are readable from the table by any client again (the hole reopens).
begin;
drop policy if exists event_orders_organizer_read on public.event_orders;
create policy event_orders_organizer_read on public.event_orders for select to authenticated
  using (event_id in (select events.id from public.events where events.owner_handle = public.my_handle()));
drop policy if exists tiers_public_read on public.ticket_tiers;
create policy tiers_public_read on public.ticket_tiers for select to anon, authenticated
  using (exists (select 1 from public.events e where e.id = ticket_tiers.event_id and e.status = 'published'::text));
drop policy if exists events_ticket_holder_read on public.events;
drop policy if exists events_public_read on public.events;
create policy events_public_read on public.events for select to anon, authenticated using (status = 'published'::text);
drop function if exists public.get_public_event(bigint, text);
drop function if exists public.kil_is_event_organizer(bigint);
drop function if exists public.kil_ticket_holder_of(bigint);
drop function if exists public.kil_event_is_published(bigint);
commit;
