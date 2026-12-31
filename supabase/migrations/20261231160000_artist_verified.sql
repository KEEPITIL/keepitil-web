-- DRAFT, NOT APPLIED. Admin "verified artist". Apply AFTER 20261231140000_artist_drops.sql (#764): it replaces that file's public.kil_drop_artist.
-- Rollback: 20261231160000_artist_verified.rollback.sql. Owners can still set their profile type to artist; only an admin can verify, and drop pages need it.
begin;
do $$ begin
  if to_regprocedure('public.kil_drop_artist(uuid)') is null then raise exception 'apply 20261231140000_artist_drops.sql first'; end if;
end $$;
-- the check is stored with the owner it was made for: a profile that changes hands is not verified for the new owner
create table if not exists public.artist_verified (
  profile_slug text primary key,
  owner_id uuid not null,
  verified_by uuid not null,
  verified_at timestamptz not null default now()
);
alter table public.artist_verified enable row level security;
revoke all on public.artist_verified from anon, authenticated;

create or replace function public.kil_drop_artist(p_uid uuid)
returns text language sql stable security definer set search_path = '' as $$
  select o.profile_slug from public.profile_owners o
    join public.profile_meta m on m.slug = o.profile_slug
    join public.artist_verified v on v.profile_slug = o.profile_slug and v.owner_id = o.owner_id
   where o.owner_id = p_uid and m.status = 'published' and (m.entity_category = 'artist' or m.account_type = 'editorial_artist')
   order by o.profile_slug limit 1
$$;

-- admins: every published artist profile that has an owner, unverified first
create or replace function public.kil_admin_artist_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then return jsonb_build_object('error', 'forbidden'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('slug', m.slug, 'name', m.display_name, 'verified', v.profile_slug is not null, 'verified_at', v.verified_at)
                     order by (v.profile_slug is not null), m.slug)
      from public.profile_meta m
      join public.profile_owners o on o.profile_slug = m.slug
      left join public.artist_verified v on v.profile_slug = m.slug and v.owner_id = o.owner_id
     where m.status = 'published' and (m.entity_category = 'artist' or m.account_type = 'editorial_artist')), '[]'::jsonb));
end;
$$;

create or replace function public.kil_admin_artist_set(p_slug text, p_verified boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_owner uuid;
begin
  if not coalesce(public.is_admin(), false) then return jsonb_build_object('error', 'forbidden'); end if;
  if not coalesce(p_verified, false) then
    delete from public.artist_verified where profile_slug = p_slug;
    return jsonb_build_object('ok', true, 'verified', false);
  end if;
  select o.owner_id into v_owner from public.profile_owners o join public.profile_meta m on m.slug = o.profile_slug
   where o.profile_slug = p_slug and m.status = 'published' and (m.entity_category = 'artist' or m.account_type = 'editorial_artist');
  if v_owner is null then return jsonb_build_object('error', 'not_artist'); end if;
  insert into public.artist_verified (profile_slug, owner_id, verified_by) values (p_slug, v_owner, auth.uid())
  on conflict (profile_slug) do update set owner_id = excluded.owner_id, verified_by = excluded.verified_by, verified_at = now();
  return jsonb_build_object('ok', true, 'verified', true);
end;
$$;

revoke all on function public.kil_drop_artist(uuid), public.kil_admin_artist_list(), public.kil_admin_artist_set(text, boolean) from public, anon, authenticated;
grant execute on function public.kil_admin_artist_list(), public.kil_admin_artist_set(text, boolean) to authenticated;
commit;
