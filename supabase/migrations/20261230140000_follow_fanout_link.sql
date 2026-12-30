-- DRAFT — NOT APPLIED. KODE applies after merge (Muse PASS + sha256 dump + rollback ready). No DDL from builders.
-- 20261230140000_follow_fanout_link: follower bell, web push and the host's "Tickets are live" feed post link to the live event page
-- /event?e=<slug> instead of the legacy /v31/event.html?e=<slug>. Nothing else in trg_event_publish_fanout changes: same followers
-- (follows.profile_slug = events.owner_handle), same idempotency, same opt-in push via push-send, no email.
-- Precheck: the live body must be the 20261205160000 one (md5 70ffbcb7fa3da32f04799617f35cdfa7); after this migration it is md5 2e8b759c46d2edbc94709f83862e4e17.
-- Rollback: 20261230140000_follow_fanout_link.rollback.sql (restores the 70ffbcb7fa3da32f04799617f35cdfa7 body; the trigger itself is not touched).
begin;
do $g$
begin
  if (select md5(prosrc) from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure) is distinct from '70ffbcb7fa3da32f04799617f35cdfa7' then
    raise exception 'trg_event_publish_fanout is not the expected 20261205160000 body (md5 70ffbcb7fa3da32f04799617f35cdfa7); stop and re-read prod before applying';
  end if;
end $g$;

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
  -- KEEPITIL review (20261205160000): only a listed-or-approved event fans out; the moment an admin approves a published event counts as its publish
  if new.status = 'published' and (new.listing_review is null or new.listing_review = 'approved')
     and (tg_op = 'INSERT' or old.status is distinct from 'published' or old.listing_review is distinct from new.listing_review) then
    -- (b) feed post on the host's profile (skip import sources; idempotent per event)
    if new.owner_handle is not null and coalesce(new.source,'organizer') = 'organizer' then
      insert into profile_content (profile_slug, kind, data, created_by)
      select new.owner_handle, 'article',
        jsonb_build_object(
          't', new.title,
          'd', 'Event · '||to_char(new.starts_at at time zone coalesce(new.tz,'America/Los_Angeles'),'Mon DD'),
          'img', coalesce(new.cover_url,''),
          'mtype', 'image',
          'html', '<div class="kil-tag">🎟 EVENT</div><p class="intro-text">'||coalesce(new.title,'')||' — '||coalesce(new.venue,'')||'. Tickets are live.</p><p><a href="/event?e='||new.slug||'" style="color:var(--brand,#00b4ff);font-weight:800">Get tickets →</a></p>',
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
             '/event?e='||new.slug, new.slug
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
            'url', '/event?e='||new.slug,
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
do $g$
begin
  if (select md5(prosrc) from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure) is distinct from '2e8b759c46d2edbc94709f83862e4e17' then
    raise exception 'trg_event_publish_fanout is not the new body (md5 2e8b759c46d2edbc94709f83862e4e17); stop and re-read prod before applying';
  end if;
end $g$;

commit;
