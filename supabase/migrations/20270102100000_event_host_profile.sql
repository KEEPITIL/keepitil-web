-- DRAFT: NOT APPLIED. Apply only after the web PR is merged, Muse PASS and a sha256 dump. Rollback beside it (.rollback.sql). Read-only PRECHECK: .PRECHECK.sql
--
-- AN EVENT CAN BE HOSTED UNDER A PROFILE THE CREATOR OWNS.
--   kil_publish_own_event stores the ACCOUNT handle in events.owner_handle (it ignores the "Hosting as" choice), so for most owners (profile slug <> handle)
--   their events never reach their public host profile. owner_handle is NOT changed here: create-checkout finds the payout account by it.
--   New column events.host_slug; get_profile_events also lists by it, only when the event's creator owns that profile (a value written any other way lists nothing).
--   Builds on 20270102090000_profile_events_hide_unlisted: apply that first.
begin;
alter table public.events add column host_slug text;

create function public.kil_my_hosts(p_event_slug text default null) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null then jsonb_build_object('error', 'not_authenticated') else jsonb_build_object(
    'hosts', coalesce((select jsonb_agg(jsonb_build_object('slug', po.profile_slug, 'name', p.name) order by po.created_at)
                         from public.profile_owners po left join public.profiles p on p.slug = po.profile_slug where po.owner_id = auth.uid()), '[]'::jsonb),
    'current', (select e.host_slug from public.events e where e.slug = p_event_slug and public.kil_row_owned(e.id))) end;
$$;

create function public.kil_set_event_host(p_slug text, p_host text) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if auth.uid() is null then return public.kil_err('not_authenticated', 'Sign in to edit an event.'); end if;
  select e.id into v_id from public.events e where e.slug = p_slug;
  if v_id is null or not public.kil_row_owned(v_id) then return public.kil_err('forbidden', 'This is not your event.'); end if;
  if p_host is not null and not exists (select 1 from public.profile_owners po where po.profile_slug = p_host and po.owner_id = auth.uid()) then
    return public.kil_err('not_your_profile', 'You can only host as a profile you own.'); end if;
  update public.events set host_slug = p_host where id = v_id;
  return jsonb_build_object('slug', p_slug, 'host', p_host);
end $$;
revoke all on function public.kil_my_hosts(text), public.kil_set_event_host(text, text) from public, anon;
grant execute on function public.kil_my_hosts(text), public.kil_set_event_host(text, text) to authenticated;

create or replace function public.get_profile_events(p_handle text)
 returns table(slug text, title text, cover_url text, starts_at timestamp with time zone, venue text, city text, status text, genres text)
 language sql stable security definer set search_path to 'public' as $$
  select e.slug, e.title, e.cover_url, e.starts_at, e.venue, e.city, e.status, e.genres
  from public.events e
  where (e.owner_handle = p_handle
         or (e.host_slug = p_handle and exists (select 1 from public.profile_owners po where po.profile_slug = e.host_slug and po.owner_id = e.submitted_by)))
    and ( (e.status = 'published' and e.show_on_explore is not false and (e.listing_review is null or e.listing_review = 'approved'))
          or e.submitted_by = auth.uid()
          or e.owner_handle = (select handle from public.app_users where id = auth.uid())
          or exists (select 1 from public.profile_owners po where po.profile_slug = e.owner_handle and po.owner_id = auth.uid()) )
  order by e.starts_at desc nulls last, e.id desc;
$$;
commit;
