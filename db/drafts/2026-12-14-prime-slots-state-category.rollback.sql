-- Rollback for 2026-12-14-prime-slots-state-category.sql: back to the applied county/city-only table. Requires no 'state'-scope rows (end/delete them first) and, if rows exist, they keep their region text.
begin;
delete from public.prime_slots where scope = 'state';
-- rows that differ only by state/category cannot exist under the old one-holder rules: keep the oldest of each clash (DUMP the table first, this drops the others)
delete from public.prime_slots a using public.prime_slots b
 where a.status = 'active' and b.status = 'active' and a.id > b.id
   and ((a.scope = b.scope and lower(btrim(a.region)) = lower(btrim(b.region)) and a.rank = b.rank)
     or (a.profile_slug = b.profile_slug and a.scope = b.scope and lower(btrim(a.region)) = lower(btrim(b.region))));
alter table public.profile_ads drop constraint if exists profile_ads_image_url_ours;
alter table public.profile_ads add constraint profile_ads_image_url_check check (image_url ~* '^https://[^\s<>"'']+$' and length(image_url) <= 600);
create or replace function public.prime_slot_price_cents(p_scope text, p_rank int, p_period text) returns int
language sql immutable set search_path = '' as $$
  select (case p_scope when 'county' then (300 - 50 * p_rank) else (150 - 25 * p_rank) end) * 100 * (case p_period when 'yearly' then 10 else 1 end)
$$;
create or replace function public.prime_slots_price_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  new.price_cents := public.prime_slot_price_cents(new.scope, new.rank, new.period);
  if new.status = 'ended' and new.ends_at is null then new.ends_at := now(); end if;
  return new;
end $$;
drop index if exists public.prime_slots_one_holder;
drop index if exists public.prime_slots_one_per_profile;
create unique index prime_slots_one_holder on public.prime_slots (scope, lower(btrim(region)), rank) where status = 'active';
create unique index prime_slots_one_per_profile on public.prime_slots (profile_slug, scope, lower(btrim(region))) where status = 'active';
alter table public.prime_slots drop constraint if exists prime_slots_state_price;
alter table public.prime_slots drop constraint if exists prime_slots_parts;
alter table public.prime_slots drop constraint if exists prime_slots_scope_check;
alter table public.prime_slots add constraint prime_slots_scope_check check (scope in ('county','city'));
alter table public.prime_slots drop constraint if exists prime_slots_category_ok;
alter table public.prime_slots drop constraint if exists prime_slots_city_len;
alter table public.prime_slots drop constraint if exists prime_slots_county_len;
alter table public.prime_slots drop constraint if exists prime_slots_state_fmt;
alter table public.prime_slots drop column category;
alter table public.prime_slots drop column city;
alter table public.prime_slots drop column county;
alter table public.prime_slots drop column state;
commit;
