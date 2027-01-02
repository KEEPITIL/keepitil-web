-- Restores get_profile_events as it was before 20270102090000.
begin;
create or replace function public.get_profile_events(p_handle text)
 returns table(slug text, title text, cover_url text, starts_at timestamp with time zone, venue text, city text, status text, genres text)
 language sql stable security definer set search_path to 'public' as $$
  select e.slug, e.title, e.cover_url, e.starts_at, e.venue, e.city, e.status, e.genres
  from public.events e
  where e.owner_handle = p_handle
    and ( (e.status = 'published' and (e.listing_review is null or e.listing_review = 'approved'))
          or e.owner_handle = (select handle from public.app_users where id = auth.uid()) )
  order by e.starts_at desc nulls last, e.id desc;
$$;
commit;
