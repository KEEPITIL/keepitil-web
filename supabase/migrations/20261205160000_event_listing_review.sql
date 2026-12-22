-- APPLIED to keepitil-prod: verified 2026-12-07 by NEXUSMAC (read-only pg_proc), live md5(prosrc) equals this file for every function it defines:
--   events_listing_gate af46ce7ccf1b926bcdf88f0466aaf6ae, trg_event_publish_fanout 70ffbcb7fa3da32f04799617f35cdfa7, get_agent_promo_events 32896fb182aad9272a5df2fb0c5ad499,
--   get_profile_events 96d2dc07958612f6d8d1dc6547cc2833, kil_admin_listing_queue 8fb27c6e74ca64027ea124c5d95e6f81, kil_admin_review_listing d1bf7d839a5e00d7d74edd526ce618e5,
--   kil_my_listing_reviews 93d5ef9e44db1cf0bd24ce47b54b05b3, kil_request_listing_review 83bbb580cdce9df7b1453bd4c26bf17c.
--   Migration row version 20261205160000 (event_listing_review). Do NOT apply again. Rollback: 20261205160000_event_listing_review.rollback.sql
--
-- KEEPITIL REVIEW BEFORE PUBLIC LISTING (Joe's KEEPITIL Website Finish Plan 2026-12-05: "KEEPITIL review gate before public listing (existing
-- 'reviewed before it goes live' promise stays)"; KODE 2026-12-05: option (b), KEEPITIL approval).
--
-- FOUND ON PROD 2026-12-05 (read-only): self-serve publish lists an event publicly with NO human review. kil_insert_event stores status 'published'
-- unless the payload says draft; kil_publish_draft sets 'published'. Only the automatic guards (events_integrity_guard: date / venue / duplicate;
-- events_require_media; kil_cannabis_guard) can hold an event in 'review'. Prod has no admin approve RPC for events (approve_submission is for the
-- /submit-event listing form, which IS reviewed).
--
-- WHAT THIS DOES
--   An organizer's event that is published (insert, draft -> published, or back to published from review / cancelled) is marked
--   listing_review = 'pending'. It stays status 'published', so everything that works for an UNLISTED event works for it: the organizer sees it,
--   shares it by direct link (get_event_view / get_public_event / prerendered pages are not involved in lists), and its ticket tiers are set up.
--   It is NOT listed until a KEEPITIL admin approves it:
--     1. events_public_read (anon, authenticated) also requires listing_review null or 'approved'. Discover, Explore, search, the homepage calendar
--        and the sitemap/prerender build all read the table through this policy, so a pending or rejected event drops out of all of them.
--     2. trg_event_publish_fanout (follower bell + web push + "Tickets are live" profile post) waits for approval: it fires when the event is
--        published AND approved, including the moment an admin approves it. Its trigger now also watches listing_review.
--     3. get_agent_promo_events (the promo agent's feed) and get_profile_events (the public profile event list) skip pending / rejected events.
--        The owner still sees their own events in get_profile_events (unchanged owner branch).
--   New RPCs (EXECUTE for authenticated; kil_my_listing_reviews also for anon, where it answers []):
--     kil_admin_listing_queue(p_state)                  admin only: pending (default), rejected or approved events, oldest first
--     kil_admin_review_listing(p_slug, p_decision, p_note)  admin only: 'approve' or 'reject' (a reject needs a note the organizer will read)
--     kil_my_listing_reviews()                          the caller's own events that have a review state (slug, state, note when rejected); [] when signed out
--     kil_request_listing_review(p_slug)                the owner asks for review again after a reject (rejected -> pending)
--   Guard: events_listing_gate (BEFORE INSERT OR UPDATE) sets 'pending', and refuses any change to the review columns by a non-admin except an owner's
--   own resubmit to 'pending'. An admin's own new event is approved at once (the team is the reviewer).
--
-- WHAT DOES NOT CHANGE
--   No existing row is updated: listing_review is NULL on every event today and NULL means "listed as before". Imports (SeatGeek, Ticketmaster,
--   community, RA ...) are never gated (source <> 'organizer'). The /submit-event review flow is untouched. Status values are unchanged.
--   create-checkout / stripe-webhook are untouched (money functions: Joe).
--
-- KNOWN LIMITS (stated, not hidden; also in the PR)
--   * A pending event is link-only, like an unlisted one: someone with the link can open it and, if it has tiers, buy a ticket. Blocking sales
--     until approval would need a create-checkout change (a money function: Joe deploys).
--   * sync_event_feedpost still puts the event card on the organizer's OWN profile feed while pending, and tg_events_to_outbox still writes
--     EVENT_PUBLISHED to agent_outbox. Neither is Discover or search; both are flagged for a follow-up decision.
--   * An approved event is not re-reviewed when it is edited later. Report-event and admin takedown stay the remedy (reject also works on an approved event).
begin;

-- guard: refuse to run on anything other than the definitions this draft was written against
do $$
declare v_pub text; v_trg text;
begin
  select qual into v_pub from pg_policies where schemaname = 'public' and tablename = 'events' and policyname = 'events_public_read' and cmd = 'SELECT';
  if v_pub is distinct from '((status = ''published''::text) AND (show_on_explore IS NOT FALSE))' then
    raise exception 'events_public_read is not the expected definition (got: %)', v_pub; end if;
  select pg_get_triggerdef(t.oid) into v_trg from pg_trigger t where t.tgrelid = 'public.events'::regclass and t.tgname = 'event_publish_fanout';
  if v_trg is distinct from 'CREATE TRIGGER event_publish_fanout AFTER INSERT OR UPDATE OF status ON public.events FOR EACH ROW EXECUTE FUNCTION trg_event_publish_fanout()' then
    raise exception 'event_publish_fanout trigger is not the expected definition (got: %)', v_trg; end if;
  if (select md5(prosrc) from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure) is distinct from 'dabfa67a3f349e23044f43a4471eef8b'
     or (select md5(prosrc) from pg_proc where oid = 'public.get_agent_promo_events()'::regprocedure) is distinct from 'd84bd7e076da293606422a51e3548c25'
     or (select md5(prosrc) from pg_proc where oid = 'public.get_profile_events(text)'::regprocedure) is distinct from '182b84b415acb2cf46afe2b309b59a06' then
    raise exception 'a function this migration replaces changed since 2026-12-05: re-diff'; end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'listing_review') then
    raise exception 'already applied: events.listing_review exists'; end if;
end $$;

-- 1. the review columns. No grant to anon / authenticated: the table has column-level SELECT grants, so browsers cannot read these; owners and
--    admins read them through the RPCs below.
alter table public.events
  add column listing_review text,
  add column listing_note text,
  add column listing_reviewed_at timestamptz,
  add column listing_reviewed_by uuid;
alter table public.events add constraint events_listing_review_chk check (listing_review is null or listing_review in ('pending', 'approved', 'rejected'));
alter table public.events add constraint events_listing_note_chk check (listing_note is null or char_length(listing_note) <= 500);

-- 2. the gate. Fires after events_integrity (name order), so an event the integrity guard holds in 'review' is judged when it is published later.
create function public.events_listing_gate() returns trigger
  language plpgsql set search_path = '' as $$
begin
  -- only KEEPITIL (an admin) decides. Anyone else's write keeps the stored decision, except an owner putting a rejected event back to 'pending'.
  if TG_OP = 'INSERT' then
    if (NEW.listing_review, NEW.listing_note, NEW.listing_reviewed_at, NEW.listing_reviewed_by) is distinct from (null::text, null::text, null::timestamptz, null::uuid)
       and not public.is_admin() then
      NEW.listing_review := null; NEW.listing_note := null; NEW.listing_reviewed_at := null; NEW.listing_reviewed_by := null;
    end if;
  elsif (NEW.listing_review, NEW.listing_note, NEW.listing_reviewed_at, NEW.listing_reviewed_by)
        is distinct from (OLD.listing_review, OLD.listing_note, OLD.listing_reviewed_at, OLD.listing_reviewed_by)
        and not public.is_admin() then
    if not (NEW.listing_review = 'pending' and OLD.listing_review = 'rejected') then NEW.listing_review := OLD.listing_review; end if;
    NEW.listing_note := OLD.listing_note; NEW.listing_reviewed_at := OLD.listing_reviewed_at; NEW.listing_reviewed_by := OLD.listing_reviewed_by;
  end if;
  -- a newly published organizer event waits for KEEPITIL (an admin's own event is approved by its author)
  if coalesce(NEW.source, 'organizer') = 'organizer' and NEW.status = 'published'
     and NEW.listing_review is distinct from 'approved' and NEW.listing_review is distinct from 'pending'
     and (TG_OP = 'INSERT' or OLD.status is distinct from 'published') then
    if public.is_admin() then
      NEW.listing_review := 'approved'; NEW.listing_reviewed_at := now(); NEW.listing_reviewed_by := auth.uid(); NEW.listing_note := null;
    else
      NEW.listing_review := 'pending';
    end if;
  end if;
  return NEW;
end $$;
revoke all on function public.events_listing_gate() from public;
create trigger events_listing_gate before insert or update on public.events for each row execute function public.events_listing_gate();

-- 3. public lists: a pending or rejected event is link-only
drop policy events_public_read on public.events;
create policy events_public_read on public.events for select to anon, authenticated
  using (status = 'published' and show_on_explore is not false and (listing_review is null or listing_review = 'approved'));

-- 4. follower fan-out waits for approval (the prod body with ONE changed condition; the trigger also watches listing_review)
drop trigger event_publish_fanout on public.events;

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

create trigger event_publish_fanout after insert or update of status, listing_review on public.events for each row execute function trg_event_publish_fanout();

-- 5. the promo agent's feed and the public profile list skip events KEEPITIL has not approved (the owner branch of get_profile_events is unchanged)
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
    and (e.listing_review is null or e.listing_review = 'approved')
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
    and ( (e.status = 'published' and (e.listing_review is null or e.listing_review = 'approved'))
          or e.owner_handle = (select handle from public.app_users where id = auth.uid()) )
  order by e.starts_at desc nulls last, e.id desc;
$function$;

-- 6. the RPCs
-- the admin queue: pending (default), rejected or approved organizer events, oldest first, at most 200
create function public.kil_admin_listing_queue(p_state text default 'pending') returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then return public.kil_err('forbidden', 'KEEPITIL team only.'); end if;
  if coalesce(p_state, '') not in ('pending', 'rejected', 'approved') then return public.kil_err('bad_state', 'Pick pending, rejected or approved.'); end if;
  return coalesce((
    select jsonb_agg(q.j order by q.created_at, q.id) from (
      select e.id, e.created_at, jsonb_build_object('slug', e.slug, 'title', e.title, 'owner_handle', e.owner_handle, 'venue', e.venue, 'city', e.city,
               'starts_at', e.starts_at, 'tz', e.tz, 'cover_url', e.cover_url, 'status', e.status, 'review_reason', e.review_reason,
               'state', e.listing_review, 'note', e.listing_note, 'reviewed_at', e.listing_reviewed_at, 'created_at', e.created_at) j
      from public.events e
      where e.listing_review = p_state
      order by e.created_at, e.id
      limit 200) q), '[]'::jsonb);
end $$;

-- the decision. approve: listed (Discover, search, followers notified). reject: stays link-only, the organizer sees the note.
create function public.kil_admin_review_listing(p_slug text, p_decision text, p_note text default null) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_state text; v_note text;
begin
  if not public.is_admin() then return public.kil_err('forbidden', 'KEEPITIL team only.'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,200}$' then return public.kil_err('bad_slug', 'Missing event.'); end if;
  if coalesce(p_decision, '') not in ('approve', 'reject') then return public.kil_err('bad_decision', 'Approve or reject.'); end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if p_decision = 'reject' and v_note is null then return public.kil_err('note_required', 'Tell the organizer why (they will read it).'); end if;
  if char_length(coalesce(v_note, '')) > 500 then return public.kil_err('note_too_long', 'Keep the note under 500 characters.'); end if;
  select e.id, e.listing_review into v_id, v_state from public.events e where e.slug = p_slug for update;
  if v_id is null then return public.kil_err('not_found', 'No such event.'); end if;
  if v_state is null then return public.kil_err('not_in_review', 'This event is not in KEEPITIL review.'); end if;
  if p_decision = 'approve' and v_state = 'approved' then return public.kil_err('already_approved', 'Already approved.'); end if;
  if p_decision = 'reject' and v_state = 'rejected' then return public.kil_err('already_rejected', 'Already rejected.'); end if;
  update public.events
     set listing_review = case p_decision when 'approve' then 'approved' else 'rejected' end,
         listing_note = case p_decision when 'approve' then null else v_note end,
         listing_reviewed_at = now(), listing_reviewed_by = auth.uid()
   where id = v_id;
  return jsonb_build_object('slug', p_slug, 'state', case p_decision when 'approve' then 'approved' else 'rejected' end);
end $$;

-- the organizer's view: their own events that have a review state
create function public.kil_my_listing_reviews() returns jsonb
  language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', e.slug, 'state', e.listing_review,
                                               'note', case when e.listing_review = 'rejected' then e.listing_note end,
                                               'reviewed_at', e.listing_reviewed_at) order by e.id desc), '[]'::jsonb)
  from public.events e
  where auth.uid() is not null and e.listing_review is not null and public.kil_row_owned(e.id);
$$;

-- the organizer asks again after a reject (after fixing what the note said)
create function public.kil_request_listing_review(p_slug text) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_state text;
begin
  if auth.uid() is null then return public.kil_err('not_authenticated', 'Sign in first.'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,200}$' then return public.kil_err('bad_slug', 'Missing event.'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return public.kil_err('forbidden', 'This is not your event.'); end if;
  select listing_review into v_state from public.events where id = v_id;
  if v_state is distinct from 'rejected' then return public.kil_err('not_rejected', 'Only a turned-down event can be sent for review again.'); end if;
  update public.events set listing_review = 'pending' where id = v_id;
  return jsonb_build_object('slug', p_slug, 'state', 'pending');
end $$;

revoke all on function public.kil_admin_listing_queue(text), public.kil_admin_review_listing(text, text, text),
  public.kil_my_listing_reviews(), public.kil_request_listing_review(text) from public;
-- Supabase's default privileges also grant EXECUTE on new public functions to anon directly: take it away
revoke all on function public.kil_admin_listing_queue(text), public.kil_admin_review_listing(text, text, text),
  public.kil_my_listing_reviews(), public.kil_request_listing_review(text) from anon;
grant execute on function public.kil_admin_listing_queue(text), public.kil_admin_review_listing(text, text, text),
  public.kil_my_listing_reviews(), public.kil_request_listing_review(text) to authenticated;
-- kil_my_listing_reviews answers [] to a signed-out visitor (auth.uid() is null): the wizard's signed-out gate uses it to know the review is on
grant execute on function public.kil_my_listing_reviews() to anon;

commit;
