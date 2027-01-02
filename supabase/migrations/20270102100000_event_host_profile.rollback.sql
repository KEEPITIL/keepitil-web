-- Undo 20270102100000_event_host_profile. Dropping the column forgets which profile each event was listed under; dump it first: select id, host_slug from public.events where host_slug is not null;
begin;
create or replace function public.get_profile_events(p_handle text)
 returns table(slug text, title text, cover_url text, starts_at timestamp with time zone, venue text, city text, status text, genres text)
 language sql stable security definer set search_path to 'public' as $$
  select e.slug, e.title, e.cover_url, e.starts_at, e.venue, e.city, e.status, e.genres
  from public.events e
  where e.owner_handle = p_handle
    and ( (e.status = 'published' and e.show_on_explore is not false and (e.listing_review is null or e.listing_review = 'approved'))
          or e.submitted_by = auth.uid()
          or e.owner_handle = (select handle from public.app_users where id = auth.uid())
          or exists (select 1 from public.profile_owners po where po.profile_slug = e.owner_handle and po.owner_id = auth.uid()) )
  order by e.starts_at desc nulls last, e.id desc;
$$;
drop function public.kil_set_event_host(text, text);
drop function public.kil_my_hosts(text);
alter table public.events drop column host_slug;
commit;
