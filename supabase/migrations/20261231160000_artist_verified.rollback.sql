-- Undo 20261231160000_artist_verified.sql: puts #764's kil_drop_artist back (no verification) and drops the rest. Run before #764's own rollback.
begin;
create or replace function public.kil_drop_artist(p_uid uuid)
returns text language sql stable security definer set search_path = '' as $$
  select o.profile_slug from public.profile_owners o join public.profile_meta m on m.slug = o.profile_slug
   where o.owner_id = p_uid and m.status = 'published' and (m.entity_category = 'artist' or m.account_type = 'editorial_artist')
   order by o.profile_slug limit 1
$$;
revoke all on function public.kil_drop_artist(uuid) from public, anon, authenticated;
drop function if exists public.kil_admin_artist_list();
drop function if exists public.kil_admin_artist_set(text, boolean);
drop table if exists public.artist_verified;
commit;
