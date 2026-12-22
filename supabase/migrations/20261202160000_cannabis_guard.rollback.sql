-- Rollback of 20261202160000_cannabis_guard.sql: removes both triggers and the three functions. Nothing else is touched.
begin;
drop trigger if exists kil_cannabis_tier_guard on public.ticket_tiers;
drop trigger if exists kil_cannabis_guard on public.events;
drop function if exists public.kil_cannabis_tier_guard();
drop function if exists public.kil_cannabis_guard();
drop function if exists public.kil_cannabis_text(text);
commit;
