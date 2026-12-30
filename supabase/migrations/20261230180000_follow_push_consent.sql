-- DRAFT — NOT APPLIED. KODE applies after merge AND after #752's 20261230160000_fanout_html_escape (Muse PASS + sha256 dump + rollback ready). No DDL from builders.
-- 20261230180000_follow_push_consent (Echo on live #751, KODE 12-30): push for a followed profile is now its OWN yes, never implied by Follow.
--   1. follows.notify_push boolean not null default false (per follow; the bell is unchanged and still goes to every follower).
--   2. kil_follow_push(p_slug, p_on): SECURITY DEFINER, the caller's OWN follows row only (auth.uid()); p_on null = read; returns the value,
--      or null when the caller does not follow p_slug. Granted to authenticated only. RLS on follows is unchanged (no UPDATE policy is added).
--   3. trg_event_publish_fanout: push-send gets only the newly notified followers whose notify_push is true. No email; push-send is not changed.
-- Prod read-only 12-30: 1 follows row, 0 followers with any push subscription, so nobody loses an alert they had.
-- Precheck: the live fanout body is the #752 escape body (md5 f5225773d1a67bb8643ae982a5b2c7df); after this it is md5 c526a101222e36f5743b78e0b17c629f.
-- Rollback: 20261230180000_follow_push_consent.rollback.sql (restores the f5225773 body, drops the function and the column).
begin;
do $g$
begin
  if (select md5(prosrc) from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure) is distinct from 'f5225773d1a67bb8643ae982a5b2c7df' then
    raise exception 'trg_event_publish_fanout is not the #752 escape body (md5 f5225773d1a67bb8643ae982a5b2c7df); apply #752 first or re-read prod';
  end if;
end $g$;

alter table public.follows add column if not exists notify_push boolean not null default false;

create or replace function public.kil_follow_push(p_slug text, p_on boolean default null)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $kfp$
declare
  v_uid uuid := auth.uid();
  v_out boolean;
begin
  if v_uid is null or p_slug is null then return null; end if;
  if p_on is null then
    select notify_push into v_out from follows where profile_slug = p_slug and follower_id = auth.uid();
  else
    update follows set notify_push = p_on where profile_slug = p_slug and follower_id = auth.uid() returning notify_push into v_out;
  end if;
  return v_out;
end $kfp$;
revoke all on function public.kil_follow_push(text, boolean) from public, anon;
grant execute on function public.kil_follow_push(text, boolean) to authenticated;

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
    -- push goes ONLY to the newly notified followers who said yes for this profile (follows.notify_push, a separate yes from Follow)
    select coalesce(array_agg(i.user_id) filter (where f2.notify_push),'{}'), count(*) into v_uids, n_notified
      from ins i join follows f2 on f2.follower_id = i.user_id and f2.profile_slug = new.owner_handle;
    -- (e) web push to those users (async; device opt-in + pruning still enforced inside push-send)
    if coalesce(array_length(v_uids, 1), 0) > 0 then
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
  if (select md5(prosrc) from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure) is distinct from 'c526a101222e36f5743b78e0b17c629f' then
    raise exception 'trg_event_publish_fanout is not the new body (md5 c526a101222e36f5743b78e0b17c629f); stop and re-read prod before applying';
  end if;
end $g$;

commit;
