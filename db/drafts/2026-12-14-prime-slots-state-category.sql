-- DRAFT 2026-12-14 17:20 PT (KEEPITIL web, NEXUSMAC). NOT applied. Follow-up to the APPLIED 2026-12-14-prime-ads-analytics.sql (kil_prime_ads_analytics).
-- Joseph: "prime setup just like FMW. STATE, COUNTY AND CITY." Mirrors fmw.placements: ranks 1-5 per (state, county, city, business type). Replaces the earlier "statewide = random rotation" rule.
--  1. scope adds 'state'; new columns state (2 letters), county, city, category (one of the 8 KEEPITIL industries). The old `region` text stays as a display column that a trigger now fills from state/county/city.
--  2. one active holder per (scope, state, county, city, category, rank); one active slot per profile per (scope, state, county, city, category).
--  3. county/city keep the published grid (county $250..$50, city $125..$25 per month, yearly 10x). A STATE slot has no public price: staff set price_cents (> 0) at grant time ("arranged by invoice", same as FMW).
--  4. folds in Muse's own-storage rule: profile_ads.image_url must be under https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/ (same constraint as 2026-12-14-profile-ads-own-storage.sql; applying both is harmless).
-- PRECHECK (both must return 0: prime_slots is staff-write-only and hours old; otherwise backfill state/category first):
--   select count(*) from public.prime_slots;
--   select count(*) from public.profile_ads where image_url not like 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/%';
begin;

alter table public.prime_slots add column state    char(2);
alter table public.prime_slots add column county   text;
alter table public.prime_slots add column city     text;
alter table public.prime_slots add column category text;
alter table public.prime_slots alter column state set not null;      -- fails loudly if rows exist (PRECHECK)
alter table public.prime_slots alter column category set not null;
alter table public.prime_slots add constraint prime_slots_state_fmt check (state ~ '^[A-Z]{2}$');
alter table public.prime_slots add constraint prime_slots_county_len check (county is null or length(btrim(county)) between 2 and 80);
alter table public.prime_slots add constraint prime_slots_city_len check (city is null or length(btrim(city)) between 2 and 80);
alter table public.prime_slots add constraint prime_slots_category_ok check (category in ('venues','brands','artists','promoters','creators','marketing-media','event-services','communities'));

alter table public.prime_slots drop constraint prime_slots_scope_check;
alter table public.prime_slots add constraint prime_slots_scope_check check (scope in ('state','county','city'));
alter table public.prime_slots add constraint prime_slots_parts check (
     (scope = 'state'  and county is null and city is null)
  or (scope = 'county' and county is not null and city is null)
  or (scope = 'city'   and county is not null and city is not null));
alter table public.prime_slots add constraint prime_slots_state_price check (scope <> 'state' or price_cents > 0);

drop index public.prime_slots_one_holder;
drop index public.prime_slots_one_per_profile;
create unique index prime_slots_one_holder on public.prime_slots (scope, state, lower(btrim(coalesce(county,''))), lower(btrim(coalesce(city,''))), category, rank) where status = 'active';
create unique index prime_slots_one_per_profile on public.prime_slots (profile_slug, scope, state, lower(btrim(coalesce(county,''))), lower(btrim(coalesce(city,''))), category) where status = 'active';

create or replace function public.prime_slot_price_cents(p_scope text, p_rank int, p_period text) returns int
language sql immutable set search_path = '' as $$
  select case p_scope
           when 'county' then (300 - 50 * p_rank) * 100 * (case p_period when 'yearly' then 10 else 1 end)
           when 'city'   then (150 - 25 * p_rank) * 100 * (case p_period when 'yearly' then 10 else 1 end)
           else null end            -- 'state': no public price, staff arrange it
$$;
create or replace function public.prime_slots_price_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  new.state := upper(new.state);
  new.region := case new.scope when 'state' then new.state::text when 'county' then btrim(new.county) || ', ' || new.state else btrim(new.city) || ', ' || new.state end;   -- display text, never typed by callers
  if new.scope = 'state' then
    if new.price_cents is null or new.price_cents <= 0 then raise exception 'a state slot needs the arranged price (price_cents > 0), set by staff' using errcode = 'check_violation'; end if;
  else
    new.price_cents := public.prime_slot_price_cents(new.scope, new.rank, new.period);   -- the grid decides, never the caller
  end if;
  if new.status = 'ended' and new.ends_at is null then new.ends_at := now(); end if;
  return new;
end $$;

do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.profile_ads'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%image_url%' and pg_get_constraintdef(oid) not like '%link_url%'
  loop execute format('alter table public.profile_ads drop constraint %I', c.conname); end loop;
end $$;
alter table public.profile_ads add constraint profile_ads_image_url_ours check (
  image_url like 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/%'
  and image_url ~* '^https://[^\s<>"'']+$' and length(image_url) <= 600 and position('..' in image_url) = 0);

commit;
