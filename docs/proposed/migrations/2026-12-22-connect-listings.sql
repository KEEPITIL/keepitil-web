-- DRAFT, NOT APPLIED. Connect becomes LISTINGS (Artist / Brand / Venue). See ../CONNECT-LISTINGS-PLAN.md.
-- Apply only by KODE after Muse PASS + sha256 dump + rollback in hand (../migrations/2026-12-22-connect-listings.rollback.sql).
-- Adds: profile_meta.created_via, connect_submissions.profile_slug, listing_claims (+RLS), approve_listing_claim(), create_listing_from_submission(),
-- and the connect_listings view. Changes NO existing row, NO existing policy, NO price. Expected counts are in the :EXPECTED guards at the bottom.
begin;

-- 1. provenance of a listing: 'self' (member made it), 'staff_from_submission' (we built it from the free artist form), 'staff_from_article' (backfill of a featured artist)
alter table public.profile_meta add column if not exists created_via text not null default 'self';
alter table public.profile_meta drop constraint if exists profile_meta_created_via_chk;
alter table public.profile_meta add constraint profile_meta_created_via_chk check (created_via in ('self', 'staff_from_submission', 'staff_from_article'));

-- 2. which listing a free-artist-form submission became (null until staff creates it)
alter table public.connect_submissions add column if not exists profile_slug text;

-- 3. claims: a member asks to own an EXISTING unowned listing; staff approves. One owner per listing is already enforced by profile_owners' primary key (profile_slug).
create table if not exists public.listing_claims (
  id          bigint generated always as identity primary key,
  profile_slug text not null,
  claimant_id uuid not null,
  contact     text not null check (length(contact) between 3 and 200),   -- how staff reaches them (email or phone), never shown publicly
  note        text check (note is null or length(note) <= 1000),          -- proof: official link, booking email domain, social handle
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by  uuid,
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists listing_claims_one_pending on public.listing_claims (profile_slug, claimant_id) where status = 'pending';
create index if not exists listing_claims_slug on public.listing_claims (profile_slug);
alter table public.listing_claims enable row level security;

drop policy if exists listing_claims_insert_own on public.listing_claims;
create policy listing_claims_insert_own on public.listing_claims for insert to authenticated
  with check (claimant_id = auth.uid() and status = 'pending' and decided_by is null and decided_at is null);
drop policy if exists listing_claims_read_own on public.listing_claims;
create policy listing_claims_read_own on public.listing_claims for select to authenticated using (claimant_id = auth.uid());
drop policy if exists listing_claims_withdraw_own on public.listing_claims;
create policy listing_claims_withdraw_own on public.listing_claims for update to authenticated
  using (claimant_id = auth.uid() and status = 'pending') with check (claimant_id = auth.uid() and status = 'withdrawn');
drop policy if exists listing_claims_admin_all on public.listing_claims;
create policy listing_claims_admin_all on public.listing_claims for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.listing_claims from anon;
grant select, insert, update on public.listing_claims to authenticated;

-- 4. staff approves a claim: the claimant becomes the owner (profile_owners), the claim is closed. Refuses if the listing already has an owner.
create or replace function public.approve_listing_claim(p_id bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.listing_claims%rowtype;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select * into c from public.listing_claims where id = p_id for update;
  if not found then raise exception 'no such claim'; end if;
  if c.status <> 'pending' then raise exception 'claim is %', c.status; end if;
  if exists (select 1 from public.profile_owners where profile_slug = c.profile_slug) then raise exception 'listing already has an owner'; end if;
  if not exists (select 1 from public.profile_meta where slug = c.profile_slug) then raise exception 'listing does not exist'; end if;
  insert into public.profile_owners (profile_slug, owner_id) values (c.profile_slug, c.claimant_id);
  update public.listing_claims set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = p_id;
  update public.listing_claims set status = 'rejected', decided_by = auth.uid(), decided_at = now() where profile_slug = c.profile_slug and status = 'pending' and id <> p_id;
  return c.profile_slug;
end $$;
revoke all on function public.approve_listing_claim(bigint) from public, anon;
grant execute on function public.approve_listing_claim(bigint) to authenticated;   -- the function itself checks is_admin()

-- 5. staff turns a free-artist-form submission into a FREE, published, unowned (claimable) listing. The article is written separately (blog_articles).
create or replace function public.create_listing_from_submission(p_submission bigint, p_slug text, p_type text default 'artist')
returns text language plpgsql security definer set search_path = '' as $$
declare s public.connect_submissions%rowtype; v_slug text := trim(both '-' from lower(regexp_replace(coalesce(p_slug, ''), '[^a-z0-9]+', '-', 'g')));
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  if p_type not in ('artist', 'brand', 'venue') then raise exception 'type must be artist, brand or venue'; end if;
  if length(v_slug) < 2 then raise exception 'slug too short'; end if;
  select * into s from public.connect_submissions where id = p_submission for update;
  if not found then raise exception 'no such submission'; end if;
  if s.profile_slug is not null then raise exception 'already listed as %', s.profile_slug; end if;
  if exists (select 1 from public.profile_meta where slug = v_slug) then raise exception 'slug taken'; end if;
  insert into public.profile_meta (slug, display_name, location, entity_category, account_type, status, plan_tier, created_via)
  values (v_slug, coalesce(nullif(s.stage_name, ''), s.real_name), s.city_state, p_type, 'editorial_' || p_type, 'published', 'free', 'staff_from_submission');
  update public.connect_submissions set profile_slug = v_slug, status = 'listed' where id = p_submission;
  return v_slug;
end $$;
revoke all on function public.create_listing_from_submission(bigint, text, text) from public, anon;
grant execute on function public.create_listing_from_submission(bigint, text, text) to authenticated;   -- is_admin() inside

-- 6. ONE read model for Connect: published listings of the three types + (transitional) featured artists that only exist as an article. claimable = no owner yet.
create or replace view public.connect_listings with (security_invoker = true) as
  select p.slug, p.entity_category as type, p.display_name as name, p.location as city, coalesce(p.cover_url, p.avatar_url) as image,
         '/profile?slug=' || p.slug as href, p.plan_tier,
         not exists (select 1 from public.profile_owners o where o.profile_slug = p.slug) as claimable
    from public.profile_meta p
   where p.status = 'published' and p.entity_category in ('artist', 'brand', 'venue')
  union all
  select * from (
    select distinct on (a.artist_slug) a.artist_slug as slug, 'artist'::text as type, coalesce(a.artist_name, a.title) as name, a.artist_city as city,
           coalesce(a.artist_avatar, a.image_url) as image, '/article/artist/' || a.artist_slug || '/' as href, 'free'::text as plan_tier, true as claimable
      from public.blog_articles a
     where a.artist_slug is not null and a.status = 'published' and a.published is true
       and not exists (select 1 from public.profile_meta p where p.slug = a.artist_slug)
     order by a.artist_slug, a.published_at desc
  ) art;
grant select on public.connect_listings to anon, authenticated;

-- 7. guard: the draft must not have touched existing data
do $$ begin
  if (select count(*) from public.profile_meta) <> :EXPECTED_PROFILE_META then raise exception 'profile_meta row count changed'; end if;
end $$;
commit;
