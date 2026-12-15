-- DRAFT 2026-12-14 (KEEPITIL web, NEXUSMAC). NOT applied. Apply only after Muse PASS + sha256 dump of the touched tables (none exist yet) + the rollback next to this file.
-- FINAL-SETUP section 3/4/7: (A) Prime ranked grid slots, (B) Prime ad-image swap from the owner's own account, (C) basic analytics for General/Prime.
-- No money moves here. A slot is granted by staff (public.is_admin()) AFTER the payment is confirmed off-site (Stripe links are Joseph's); owners cannot grant themselves a slot.
-- Prices are the ranked grid, enforced by a trigger so a wrong price cannot be stored: county #1-5 $250/$200/$150/$100/$50 per month, city #1-5 $125/$100/$75/$50/$25 per month, yearly = 10x monthly.
begin;

-- ---------- A. Prime ranked slots ----------
create table public.prime_slots (
  id           bigint generated always as identity primary key,
  scope        text not null check (scope in ('county','city')),
  region       text not null check (length(btrim(region)) between 2 and 80),   -- e.g. 'Orange County, CA' or 'Garden Grove, CA'
  rank         int  not null check (rank between 1 and 5),
  profile_slug text not null references public.profile_meta(slug) on update cascade on delete cascade,
  period       text not null default 'monthly' check (period in ('monthly','yearly')),
  price_cents  int  not null,
  status       text not null default 'active' check (status in ('active','ended')),
  starts_at    timestamptz not null default now(),
  ends_at      timestamptz,
  created_at   timestamptz not null default now()
);
-- first come first served: one active holder per rank per region, and one active slot per profile per region
create unique index prime_slots_one_holder on public.prime_slots (scope, lower(btrim(region)), rank) where status = 'active';
create unique index prime_slots_one_per_profile on public.prime_slots (profile_slug, scope, lower(btrim(region))) where status = 'active';
create index prime_slots_profile on public.prime_slots (profile_slug) where status = 'active';

create function public.prime_slot_price_cents(p_scope text, p_rank int, p_period text) returns int
language sql immutable set search_path = '' as $$
  select (case p_scope when 'county' then (300 - 50 * p_rank) else (150 - 25 * p_rank) end) * 100 * (case p_period when 'yearly' then 10 else 1 end)
$$;

create function public.prime_slots_price_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  new.price_cents := public.prime_slot_price_cents(new.scope, new.rank, new.period);   -- the grid decides, never the caller
  if new.status = 'ended' and new.ends_at is null then new.ends_at := now(); end if;
  return new;
end $$;
create trigger prime_slots_price_guard_trg before insert or update on public.prime_slots for each row execute function public.prime_slots_price_guard();

alter table public.prime_slots enable row level security;
create policy prime_slots_read on public.prime_slots for select to anon, authenticated using (status = 'active');
create policy prime_slots_admin_all on public.prime_slots for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.prime_slots to anon, authenticated;
grant insert, update, delete on public.prime_slots to authenticated;   -- RLS limits these to admins

create function public.is_prime(p_slug text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.prime_slots s where s.profile_slug = p_slug and s.status = 'active' and (s.ends_at is null or s.ends_at > now()))
$$;
grant execute on function public.is_prime(text) to anon, authenticated;

-- ---------- B. Prime ad images ----------
create table public.profile_ads (
  id           bigint generated always as identity primary key,
  profile_slug text not null references public.profile_meta(slug) on update cascade on delete cascade,
  placement    text not null check (placement in ('discover','connect','culture','event','city')),
  image_url    text not null check (image_url ~* '^https://[^\s<>"'']+$' and length(image_url) <= 600),
  link_url     text check (link_url is null or (link_url ~* '^https://[^\s<>"'']+$' and length(link_url) <= 600)),
  alt          text check (alt is null or length(alt) <= 140),
  active       boolean not null default true,
  updated_at   timestamptz not null default now(),
  unique (profile_slug, placement)
);
create function public.profile_ads_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.is_admin() then new.updated_at := now(); return new; end if;
  if not public.is_prime(new.profile_slug) then raise exception 'ad images are a Prime feature' using errcode = 'insufficient_privilege'; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger profile_ads_guard_trg before insert or update on public.profile_ads for each row execute function public.profile_ads_guard();

alter table public.profile_ads enable row level security;
-- public sees only live ads of profiles that still hold a Prime slot (a lapsed Prime stops showing at once)
create policy profile_ads_read on public.profile_ads for select to anon, authenticated using (active and public.is_prime(profile_slug));
create policy profile_ads_owner_read on public.profile_ads for select to authenticated using (exists (select 1 from public.profile_owners o where o.profile_slug = profile_ads.profile_slug and o.owner_id = auth.uid()));
create policy profile_ads_owner_write on public.profile_ads for all to authenticated
  using (exists (select 1 from public.profile_owners o where o.profile_slug = profile_ads.profile_slug and o.owner_id = auth.uid()))
  with check (exists (select 1 from public.profile_owners o where o.profile_slug = profile_ads.profile_slug and o.owner_id = auth.uid()));
create policy profile_ads_admin on public.profile_ads for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.profile_ads to anon, authenticated;
grant insert, update, delete on public.profile_ads to authenticated;

-- ---------- C. Basic analytics (views) ----------
create table public.profile_views (
  profile_slug text not null references public.profile_meta(slug) on update cascade on delete cascade,
  day          date not null,
  views        int  not null default 0,
  primary key (profile_slug, day)
);
alter table public.profile_views enable row level security;
create policy profile_views_owner on public.profile_views for select to authenticated using (
  public.is_admin() or exists (select 1 from public.profile_owners o where o.profile_slug = profile_views.profile_slug and o.owner_id = auth.uid()));
grant select on public.profile_views to authenticated;       -- no direct writes for anyone: only the function below

create function public.track_profile_view(p_slug text) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profile_views (profile_slug, day, views)
  select m.slug, (now() at time zone 'utc')::date, 1 from public.profile_meta m where m.slug = p_slug and m.status = 'published'
  on conflict (profile_slug, day) do update set views = public.profile_views.views + 1;
end $$;
grant execute on function public.track_profile_view(text) to anon, authenticated;

create function public.profile_stats(p_slug text, p_days int default 30) returns table(day date, views int)
language sql stable security definer set search_path = '' as $$
  select v.day, v.views from public.profile_views v
   where v.profile_slug = p_slug and v.day >= (now() at time zone 'utc')::date - least(greatest(coalesce(p_days,30),1),365)
     and (public.is_admin() or exists (select 1 from public.profile_owners o where o.profile_slug = p_slug and o.owner_id = auth.uid()))
   order by v.day $$;
grant execute on function public.profile_stats(text, int) to authenticated;

commit;
