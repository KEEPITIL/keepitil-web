-- DRAFT: NOT APPLIED. Apply after merge with Muse PASS and a sha256 dump. Rollback beside it. Needs 20270102100000.
-- 1) kil_event_host(p_slug): {slug, name} of the profile an event is hosted as, for the event page. Empty when there is none, the event is not viewable, or the creator does not own that profile.
-- 2) kil_my_hosts read names from public.profiles, which has no row for any owned profile (0 of 9 on 2027-01-02); names live in profile_meta.
begin;
create function public.kil_event_host(p_slug text) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('slug', e.host_slug, 'name', (select nullif(btrim(p.display_name), '') from public.profile_meta p where p.slug = e.host_slug))
      from public.events e
     where e.slug = p_slug and (e.status in ('published', 'cancelled') or public.kil_row_owned(e.id))
       and exists (select 1 from public.profile_owners po where po.profile_slug = e.host_slug and po.owner_id = e.submitted_by)), '{}'::jsonb);
$$;
revoke all on function public.kil_event_host(text) from public;
grant execute on function public.kil_event_host(text) to anon, authenticated;
create or replace function public.kil_my_hosts(p_event_slug text default null) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null then jsonb_build_object('error', 'not_authenticated') else jsonb_build_object(
    'hosts', coalesce((select jsonb_agg(jsonb_build_object('slug', po.profile_slug, 'name', nullif(btrim(p.display_name), '')) order by po.created_at)
                         from public.profile_owners po left join public.profile_meta p on p.slug = po.profile_slug where po.owner_id = auth.uid()), '[]'::jsonb),
    'current', (select e.host_slug from public.events e where e.slug = p_event_slug and public.kil_row_owned(e.id))) end;
$$;

commit;
