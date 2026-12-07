-- APPLIED to keepitil-prod: verified 2026-12-07 by NEXUSMAC (read-only pg_proc), live md5(prosrc) equals this file for every function it defines:
--   kil_insert_event a7693433918c55ff20ad6a83c9fa5745, get_my_organizer_events 65af47492179e201b662580dabfee6d7, kil_publish_draft 958af39434dbac8af6e384a20aa08615.
--   No migration row has version 20261202180000 (it went in under a later row). Do NOT apply again. Rollback: 20261202180000_my_events.rollback.sql
--
-- MY EVENTS (step 3 of Joe's event-control plan).
--  1. get_my_organizer_events(): SAME keys as before, plus ends_at, tz, cover_url, checked_in (people on checked-in paid orders), sales_cents (paid tickets x tier price, before fees,
--     the same measure organizer_dashboard uses), capacity (sum of tier qty_total; NULL when any tier is unlimited) and tier_count. Same ownership rule, still limit 100.
--  2. kil_insert_event(): ONE change: status is 'draft' when the form sends status = 'draft', else 'published' as before. A draft is never public: the publish fan-out, feed post and media rule
--     all run only on 'published'; events_integrity_guard judges only published rows. (The old body is saved in the rollback.)
--  3. kil_publish_draft(p_slug): owner-only draft -> published; re-checks tiers (payouts), the daily publish limit; the triggers then judge the row (a held event goes to review).
--  No money touched. Cannabis guard (web #561) still judges text when a draft is published.
begin;
create or replace function public.kil_insert_event(p_uid uuid, p_handle text, p_ev jsonb, p_tiers jsonb, p_starts timestamp with time zone, p_series uuid) returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare
  v_id bigint;
  v_slug text;
  v_base text;
  t jsonb;
  idx int := 0;
  v_status text;
  v_reason text;
begin
  v_base := left(trim(both '-' from regexp_replace(lower(coalesce(p_ev->>'title', 'event')), '[^a-z0-9]+', '-', 'g')), 60);
  if v_base is null or v_base = '' then v_base := 'event'; end if;
  loop
    v_slug := v_base || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 5);
    exit when not exists (select 1 from public.events where slug = v_slug);
  end loop;
  insert into public.events (slug, owner_handle, submitted_by, title, tagline, description, venue, city, starts_at, cover_url, genres, reg_questions,
                             show_lineup, show_gallery, show_feed, series_id, status, source)
  values (v_slug, p_handle, p_uid, btrim(p_ev->>'title'), nullif(btrim(coalesce(p_ev->>'tagline', '')), ''), nullif(btrim(coalesce(p_ev->>'description', '')), ''),
          nullif(btrim(coalesce(p_ev->>'venue', '')), ''), coalesce(nullif(btrim(coalesce(p_ev->>'city', '')), ''), 'Los Angeles'), p_starts,
          nullif(btrim(coalesce(p_ev->>'cover_url', '')), ''), nullif(btrim(coalesce(p_ev->>'genres', '')), ''),
          case when jsonb_typeof(p_ev->'reg_questions') = 'array' then p_ev->'reg_questions' else null end,
          coalesce((p_ev->>'show_lineup')::boolean, true), coalesce((p_ev->>'show_gallery')::boolean, true), coalesce((p_ev->>'show_feed')::boolean, true),
          p_series, case when lower(coalesce(p_ev->>'status', '')) = 'draft' then 'draft' else 'published' end, 'organizer')
  returning id into v_id;
  -- ends_at, end_time_public, waitlist, spotify / youtube, fonts, features, gallery, password (existing helper, unchanged)
  perform public.events_apply_extras(v_id, case when p_series is null then coalesce(p_ev, '{}'::jsonb) else coalesce(p_ev, '{}'::jsonb) - 'ends_at' end);
  if jsonb_typeof(p_tiers) = 'array' then
    for t in select * from jsonb_array_elements(p_tiers) loop
      insert into public.ticket_tiers (event_id, name, description, price_cents, qty_total, sales_start, sales_end, show_qty, sort)
      values (v_id, left(coalesce(nullif(btrim(t->>'name'), ''), 'General Admission'), 120), nullif(btrim(coalesce(t->>'description', '')), ''),
              coalesce(nullif(t->>'price_cents', '')::int, 0), nullif(t->>'qty_total', '')::int,
              nullif(t->>'sales_start', '')::timestamptz, nullif(t->>'sales_end', '')::timestamptz, coalesce((t->>'show_qty')::boolean, false), idx);
      idx := idx + 1;
    end loop;
  end if;
  -- events_integrity_guard (BEFORE INSERT trigger) may have routed the row to review (missing venue, past date, duplicate): report what was stored.
  select e.status, e.review_reason into v_status, v_reason from public.events e where e.id = v_id;
  return jsonb_build_object('id', v_id, 'event_id', v_id, 'slug', v_slug, 'status', v_status, 'review_reason', v_reason);
end;
$function$;

create or replace function public.get_my_organizer_events() returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
declare
  v_uid uuid := auth.uid();
  v_handle text; v_connect text; v_slugs text[]; v_events jsonb; v_feature text; v_event_live boolean;
begin
  if v_uid is null then return jsonb_build_object('error', 'not_authenticated'); end if;

  select a.handle,
         case when a.stripe_account_id is null or btrim(a.stripe_account_id) = '' then 'not_connected'
              when a.payouts_enabled is true then 'connected' else 'needs_action' end
    into v_handle, v_connect from public.app_users a where a.id = v_uid;
  v_connect := coalesce(v_connect, 'not_connected');
  select coalesce(array_agg(po.profile_slug), '{}'::text[]) into v_slugs from public.profile_owners po where po.owner_id = v_uid;

  select case when count(*) = 0 then 'not_submitted' when bool_or(cs.status in ('published', 'live')) then 'live' else 'in_review' end into v_feature
    from public.connect_submissions cs
   where lower(cs.email) = lower((select u.email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null));   -- an unconfirmed address matches nothing
  select exists (select 1 from public.events e where e.status = 'published'
                  and (e.submitted_by = v_uid or (v_handle is not null and e.owner_handle = v_handle) or e.owner_handle = any (v_slugs))) into v_event_live;

  with mine as (
    select e.id, e.slug, e.title, e.starts_at, e.ends_at, e.tz, e.cover_url, e.status, e.review_reason, e.city, e.venue, e.source
      from public.events e
     where e.submitted_by = v_uid or (v_handle is not null and e.owner_handle = v_handle) or e.owner_handle = any (v_slugs)
     order by e.starts_at desc nulls last limit 100),
  reg as (
    select r.event_id, lower(r.buyer_email) as em, nullif(btrim(r.answers ->> 'device'), '') as dev, coalesce(r.answers ->> 'rsvp', '') = 'true' as is_rsvp, r.id
      from public.event_registrations r join mine m on m.id = r.event_id),
  dev_mail as (select distinct event_id, dev from reg where dev is not null and em is not null),
  people as (
    select event_id, em as k from reg where em is not null
    union select event_id, 'd:' || dev from reg where is_rsvp and em is null and dev is not null and not exists (select 1 from dev_mail d where d.event_id = reg.event_id and d.dev = reg.dev)
    union select event_id, 'r:' || id::text from reg where is_rsvp and em is null and dev is null),
  rsvp_n as (select event_id, count(*)::int as n from people group by event_id),
  paid_n as (select o.event_id, coalesce(sum(o.qty), 0)::int as n,
                    coalesce(sum(o.qty) filter (where o.checked_in_at is not null), 0)::int as checked_in,
                    coalesce(sum(t.price_cents::bigint * o.qty), 0)::bigint as sales_cents
               from public.event_orders o join mine m on m.id = o.event_id left join public.ticket_tiers t on t.id = o.tier_id where o.status = 'paid' group by o.event_id),
  cap as (select t.event_id, case when bool_or(t.qty_total is null) then null else sum(t.qty_total)::int end as capacity, count(*)::int as tiers
            from public.ticket_tiers t join mine m on m.id = t.event_id group by t.event_id)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'slug', m.slug, 'title', m.title, 'starts_at', m.starts_at, 'status', m.status,
           'review_reason', case when m.status = 'review' then m.review_reason else null end,
           'city', m.city, 'venue', m.venue, 'source', m.source,
           'rsvp_count', coalesce(r.n, 0), 'paid_tickets', coalesce(p.n, 0),
           'ends_at', m.ends_at, 'tz', m.tz, 'cover_url', m.cover_url, 'checked_in', coalesce(p.checked_in, 0), 'sales_cents', coalesce(p.sales_cents, 0),
           'capacity', c.capacity, 'tier_count', coalesce(c.tiers, 0)) order by m.starts_at desc nulls last), '[]'::jsonb)
    into v_events
    from mine m left join rsvp_n r on r.event_id = m.id left join paid_n p on p.event_id = m.id left join cap c on c.event_id = m.id;

  return jsonb_build_object('connect', v_connect, 'create_earn', jsonb_build_object('feature', v_feature, 'event_live', v_event_live), 'events', v_events);
end $function$;

create or replace function public.kil_publish_draft(p_slug text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_st text; v_rr text; problem text; tiers jsonb;
begin
  if auth.uid() is null then return public.kil_err('not_authenticated', 'Sign in to publish an event.'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,200}$' then return public.kil_err('bad_slug', 'Missing event.'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return public.kil_err('forbidden', 'This is not your event.'); end if;
  select status into v_st from public.events where id = v_id;
  if v_st is distinct from 'draft' then return public.kil_err('not_a_draft', 'This event is not a draft.'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'description', t.description, 'price_cents', t.price_cents, 'qty_total', t.qty_total,
                                               'sales_start', t.sales_start, 'sales_end', t.sales_end) order by t.sort), '[]'::jsonb) into tiers from public.ticket_tiers t where t.event_id = v_id;
  problem := public.kil_tiers_problem(tiers);
  if problem = 'payouts_required' then return public.kil_err(problem, 'Set up payouts before you sell paid tickets. Free tickets need no setup.'); end if;
  if problem is not null then return public.kil_err(problem, 'Check the ticket tiers and try again.'); end if;
  if not public.kil_publish_room(1) then return public.kil_err('publish_limit', 'You can publish up to 10 events per day. Try again tomorrow or email info@keepitil.com.'); end if;
  update public.events set status = 'published' where id = v_id and status = 'draft';   -- events_integrity_guard / events_require_media / the cannabis guard judge it here; a held event goes to review
  select status, review_reason into v_st, v_rr from public.events where id = v_id;
  return jsonb_build_object('slug', p_slug, 'event_id', v_id, 'status', v_st, 'review_reason', v_rr);
end $$;
revoke all on function public.kil_publish_draft(text) from public, anon;
grant execute on function public.kil_publish_draft(text) to authenticated;
commit;
