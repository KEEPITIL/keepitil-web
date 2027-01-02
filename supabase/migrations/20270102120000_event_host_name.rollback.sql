-- Undo 20270102120000.
begin;
drop function public.kil_event_host(text);
create or replace function public.kil_my_hosts(p_event_slug text default null) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null then jsonb_build_object('error', 'not_authenticated') else jsonb_build_object(
    'hosts', coalesce((select jsonb_agg(jsonb_build_object('slug', po.profile_slug, 'name', p.name) order by po.created_at)
                         from public.profile_owners po left join public.profiles p on p.slug = po.profile_slug where po.owner_id = auth.uid()), '[]'::jsonb),
    'current', (select e.host_slug from public.events e where e.slug = p_event_slug and public.kil_row_owned(e.id))) end;
$$;

commit;
