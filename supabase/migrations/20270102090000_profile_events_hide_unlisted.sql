-- DRAFT: NOT APPLIED. Apply after merge with Muse PASS and a sha256 dump. Rollback: .rollback.sql. Read-only check first: .PRECHECK.sql
-- get_profile_events (SECURITY DEFINER, so the events table policy does not apply inside it) listed published UNLISTED events (show_on_explore = false) to anyone.
-- Now strangers get only published, listed, review-approved events. The event's owner (submitter, account handle, or owned profile) still sees all of theirs.
-- Drafts were already hidden from strangers and stay hidden. No table, policy, grant or data changes.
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
commit;
