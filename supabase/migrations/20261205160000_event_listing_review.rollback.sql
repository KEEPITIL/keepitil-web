-- ROLLBACK for 20261205160000_event_listing_review.sql. Puts back the keepitil-prod definitions read on 2026-12-05 (pg_get_functiondef / pg_policies /
-- pg_get_triggerdef), verbatim, and drops what the migration added. Safe to run on a database where the migration never ran (every drop is IF EXISTS).
--
-- READ BEFORE RUNNING: once the review columns are dropped, every event that was waiting for KEEPITIL review (listing_review = 'pending') or was turned
-- down ('rejected') becomes publicly listed again, because the public read policy goes back to status + show_on_explore only. Decide those first:
--   select slug, title, listing_review from public.events where listing_review in ('pending', 'rejected');
begin;

drop trigger if exists events_listing_gate on public.events;
drop function if exists public.events_listing_gate();
drop function if exists public.kil_my_listing_reviews();
drop function if exists public.kil_request_listing_review(text);
drop function if exists public.kil_admin_listing_queue(text);
drop function if exists public.kil_admin_review_listing(text, text, text);

-- the public read policy as on prod 2026-12-05
drop policy if exists events_public_read on public.events;
create policy events_public_read on public.events for select to anon, authenticated
  using (status = 'published' and show_on_explore is not false);

-- the follower fan-out trigger as on prod 2026-12-05 (AFTER INSERT OR UPDATE OF status)
drop trigger if exists event_publish_fanout on public.events;

CREATE OR REPLACE FUNCTION public.trg_event_publish_fanout()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n_notified int := 0;
  v_uids uuid[];
  v_ikey text;
  v_req bigint;
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    -- (b) feed post on the host's profile (skip import sources; idempotent per event)
    if new.owner_handle is not null and coalesce(new.source,'organizer') = 'organizer' then
      insert into profile_content (profile_slug, kind, data, created_by)
      select new.owner_handle, 'article',
        jsonb_build_object(
          't', new.title,
          'd', 'Event · '||to_char(new.starts_at at time zone coalesce(new.tz,'America/Los_Angeles'),'Mon DD'),
          'img', coalesce(new.cover_url,''),
          'mtype', 'image',
          'html', '<div class="kil-tag">🎟 EVENT</div><p class="intro-text">'||coalesce(new.title,'')||' — '||coalesce(new.venue,'')||'. Tickets are live.</p><p><a href="/v31/event.html?e='||new.slug||'" style="color:var(--brand,#00b4ff);font-weight:800">Get tickets →</a></p>',
          'event_slug', new.slug, 'auto', 'event_publish'),
        null
      where not exists (
        select 1 from profile_content pc
        where pc.profile_slug = new.owner_handle and pc.data->>'event_slug' = new.slug and pc.data->>'auto' = 'event_publish');
    end if;
    -- (d) bell for every follower of the host (idempotent per user+event) — capture who was NEWLY notified
    with ins as (
      insert into notifications (user_id, kind, title, body, link, event_slug)
      select f.follower_id, 'event_published',
             coalesce(new.title,'New event'),
             coalesce(new.venue,'')||' · '||to_char(new.starts_at at time zone coalesce(new.tz,'America/Los_Angeles'),'Mon DD'),
             '/v31/event.html?e='||new.slug, new.slug
      from follows f
      where f.profile_slug = new.owner_handle
        and not exists (select 1 from notifications n where n.user_id = f.follower_id and n.event_slug = new.slug and n.kind = 'event_published')
      returning user_id
    )
    select coalesce(array_agg(user_id),'{}'), count(*) into v_uids, n_notified from ins;
    -- (e) web push to those same users (async; opt-in + pruning enforced inside push-send)
    if n_notified > 0 then
      select value into v_ikey from app_secrets where key = 'push_internal_key';
      if v_ikey is not null then
        select net.http_post(
          url := 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/functions/v1/push-send',
          body := jsonb_build_object(
            'title', coalesce(new.title,'New event'),
            'body', coalesce(new.venue,'')||' · '||to_char(new.starts_at at time zone coalesce(new.tz,'America/Los_Angeles'),'Mon DD'),
            'url', '/v31/event.html?e='||new.slug,
            'tag', 'evt-'||new.slug,
            'category', 'events',
            'user_ids', to_jsonb(v_uids)),
          headers := jsonb_build_object(
            'Content-Type','application/json',
            'apikey','eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ',
            'Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ',
            'x-kil-internal', v_ikey),
          timeout_milliseconds := 8000
        ) into v_req;
      end if;
    end if;
    insert into site_repairs(kind,target,action,detail)
    values ('event-publish-fanout', new.slug, 'detected',
            jsonb_build_object('followers_notified',n_notified,
                               'push_request_id',v_req,
                               'feed_posted',coalesce(new.source,'organizer')='organizer'));
  end if;
  return new;
end $function$;

CREATE TRIGGER event_publish_fanout AFTER INSERT OR UPDATE OF status ON public.events FOR EACH ROW EXECUTE FUNCTION trg_event_publish_fanout();

CREATE OR REPLACE FUNCTION public.get_agent_promo_events()
 RETURNS TABLE(id bigint, slug text, title text, venue text, city text, starts_at timestamp with time zone, cover_url text, genres text, owner_handle text, source_kind text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select e.id, e.slug, e.title, e.venue, e.city, e.starts_at, e.cover_url, e.genres,
         e.owner_handle, s.kind
  from public.events e
  join public.agent_promo_sources s on s.handle = e.owner_handle and s.active
  where e.status = 'published'
    and (e.starts_at is null or e.starts_at >= now() - interval '1 day')
  order by e.starts_at asc nulls last
  limit 30;
$function$;

CREATE OR REPLACE FUNCTION public.get_profile_events(p_handle text)
 RETURNS TABLE(slug text, title text, cover_url text, starts_at timestamp with time zone, venue text, city text, status text, genres text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select e.slug, e.title, e.cover_url, e.starts_at, e.venue, e.city, e.status, e.genres
  from public.events e
  where e.owner_handle = p_handle
    and ( e.status = 'published'
          or e.owner_handle = (select handle from public.app_users where id = auth.uid()) )
  order by e.starts_at desc nulls last, e.id desc;
$function$;

alter table public.events drop constraint if exists events_listing_review_chk;
alter table public.events drop constraint if exists events_listing_note_chk;
alter table public.events drop column if exists listing_review, drop column if exists listing_note,
  drop column if exists listing_reviewed_at, drop column if exists listing_reviewed_by;

commit;
