-- Rollback for 2026-12-14-prime-ads-analytics.sql. The three tables are new, so there is nothing to restore: drop them. (If rows were added after apply, dump first: pg_dump -t public.prime_slots -t public.profile_ads -t public.profile_views.)
begin;
drop function if exists public.profile_stats(text, int);
drop function if exists public.track_profile_view(text);
drop table if exists public.profile_views;
drop table if exists public.profile_ads;       -- its guard trigger and policies go with it
drop function if exists public.profile_ads_guard();
drop table if exists public.prime_slots;
drop function if exists public.prime_slots_price_guard();
drop function if exists public.is_prime(text);
drop function if exists public.prime_slot_price_cents(text, int, text);
commit;
