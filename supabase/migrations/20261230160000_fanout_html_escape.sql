-- DRAFT — NOT APPLIED. KODE applies after merge (Muse PASS + sha256 dump + rollback ready). No DDL from builders.
-- 20261230160000_fanout_html_escape: the host's auto "Tickets are live" feed post (profile_content.data.html, built by trg_event_publish_fanout)
-- put new.title, new.venue and new.slug into HTML as raw text. They are now HTML-escaped (& < > " '). The page sanitizes data.html on render
-- (kil-safe-html.js), so this is defense in depth, and an "&" in a title is now valid HTML. Prod read-only 12-30: 0 titles or venues contain < or >,
-- 0 of the 5 existing auto posts need a fix, so no backfill. Nothing else changes: bell + push text are plain text (not HTML), same links, no email.
-- Precheck: the live body is the 20261230140000 one (md5 2e8b759c46d2edbc94709f83862e4e17, confirmed live 12-30); after this it is md5 f5225773d1a67bb8643ae982a5b2c7df.
-- Rollback: 20261230160000_fanout_html_escape.rollback.sql (restores the 2e8b759c46d2edbc94709f83862e4e17 body; the trigger itself is not touched).
begin;
do $g$
begin
  if (select md5(prosrc) from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure) is distinct from '2e8b759c46d2edbc94709f83862e4e17' then
    raise exception 'trg_event_publish_fanout is not the expected 20261230140000 body (md5 2e8b759c46d2edbc94709f83862e4e17); stop and re-read prod before applying';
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
          'html', '<div class="kil-tag">🎟 EVENT</div><p class="intro-text">'||replace(replace(replace(replace(replace(coalesce(new.title,''),'&','&amp;'),'<','&lt;'),'>','&gt;'),'"','&quot;'),'''','&#39;')||' — '||replace(replace(replace(replace(replace(coalesce(new.venue,''),'&','&amp;'),'<','&lt;'),'>','&gt;'),'"','&quot;'),'''','&#39;')||'. Tickets are live.</p><p><a href="/event?e='||replace(replace(replace(replace(replace(coalesce(new.slug,''),'&','&amp;'),'<','&lt;'),'>','&gt;'),'"','&quot;'),'''','&#39;')||'" style="color:var(--brand,#00b4ff);font-weight:800">Get tickets →</a></p>',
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
  if (select md5(prosrc) from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure) is distinct from 'f5225773d1a67bb8643ae982a5b2c7df' then
    raise exception 'trg_event_publish_fanout is not the new body (md5 f5225773d1a67bb8643ae982a5b2c7df); stop and re-read prod before applying';
  end if;
end $g$;

commit;
