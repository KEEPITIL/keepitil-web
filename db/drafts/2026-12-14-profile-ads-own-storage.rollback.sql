-- Rollback: back to "any https image URL" (the original check from 2026-12-14-prime-ads-analytics.sql).
begin;
alter table public.profile_ads drop constraint if exists profile_ads_image_url_ours;
alter table public.profile_ads add constraint profile_ads_image_url_check check (image_url ~* '^https://[^\s<>"'']+$' and length(image_url) <= 600);
commit;
