-- APPLIED 2026-12-05 to keepitil-prod by KODE after Muse PASS (migration row version 20261205100000, merged as 2e2479dc). Live md5(prosrc):
-- kil_publish_own_event 71ed7ca6c65b1627f3ef16ac7b8bdc15, kil_update_own_event f6385ba841d0612894f9dd051ecdfd17 (both equal this file). Rollback: 20261205100000_draft_paid_tiers.rollback.sql
-- G4 (gap list 2026-12-05, fixture walk defect 4): a host without payouts could not even SAVE A DRAFT that has a paid tier ("Set up payouts before you sell paid tickets"),
-- so the Posh order (build the paid event first, connect Stripe after) failed. Two one-line changes, nothing else:
--   kil_publish_own_event: payouts_required is ignored when the form sends status = 'draft' (kil_insert_event stores it as a draft).
--   kil_update_own_event:  payouts_required is ignored when the stored event is a draft.
-- Unchanged: kil_publish_draft and kil_publish_own_series still refuse paid tiers without payouts, every published/held/sold-out edit still refuses them,
-- create-checkout still refuses an organizer without payouts, and all other tier checks (price, quantity, count) still run for drafts.
-- No money moves. Base = the keepitil-prod definitions read on 2026-12-05 (see the rollback header for their md5).
CREATE OR REPLACE FUNCTION public.kil_publish_own_event(ev jsonb, tiers jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  h text;
  starts timestamptz;
  problem text;
begin
  if uid is null then return public.kil_err('not_authenticated', 'Sign in to create an event.'); end if;
  h := public.kil_caller_handle();
  if h is null or btrim(h) = '' then return public.kil_err('handle_required', 'Choose a profile handle before you create an event.'); end if;
  if ev is null or btrim(coalesce(ev->>'title', '')) = '' or char_length(ev->>'title') > 160 then return public.kil_err('title_required', 'Add an event name (up to 160 characters).'); end if;
  if public.kil_bad_link(ev->>'cover_url') or public.kil_bad_link(ev->>'spotify_url') or public.kil_bad_link(ev->>'youtube_url') then
    return public.kil_err('bad_link', 'Links must start with https://.');
  end if;
  begin
    starts := nullif(btrim(coalesce(ev->>'starts_at', '')), '')::timestamptz;
  exception when invalid_datetime_format or datetime_field_overflow then
    starts := null;
  end;
  if starts is null then return public.kil_err('starts_at_required', 'Add a valid start date and time.'); end if;
  problem := public.kil_tiers_problem(tiers);
  -- G4 (2026-12-05): a DRAFT may hold paid tiers before payouts are connected. It is never public, and kil_publish_draft re-checks payouts when it goes live.
  -- kil_tiers_problem returns payouts_required only after every tier passed its price / quantity checks, so clearing it skips nothing else.
  if problem = 'payouts_required' and lower(coalesce(ev->>'status', '')) = 'draft' then problem := null; end if;
  if problem = 'payouts_required' then return public.kil_err(problem, 'Set up payouts before you sell paid tickets. Free tickets need no setup.'); end if;
  if problem is not null then return public.kil_err(problem, 'Check the ticket tiers and try again.'); end if;
  if not public.kil_publish_room(1) then return public.kil_err('publish_limit', 'You can publish up to 10 events per day. Try again tomorrow or email info@keepitil.com.'); end if;
  return public.kil_insert_event(uid, h, ev, coalesce(tiers, '[]'::jsonb), starts, null);
end;
$function$;

CREATE OR REPLACE FUNCTION public.kil_update_own_event(p_slug text, ev jsonb, tiers jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  eid bigint;
  st text;
  problem text;
  sales boolean;
  rr text;
  t jsonb;
  idx int := 0;
  admin boolean := public.is_admin();
begin
  if uid is null then return public.kil_err('not_authenticated', 'Sign in to edit an event.'); end if;
  if p_slug is null or p_slug = '' then return public.kil_err('slug_required', 'Missing event.'); end if;
  select id, status into eid, st from public.events where slug = p_slug;
  if eid is null then return public.kil_err('not_found', 'Event not found.'); end if;
  if not (public.kil_row_owned(eid) or admin) then return public.kil_err('forbidden', 'This is not your event.'); end if;
  if st not in ('draft', 'review', 'published', 'sold_out') and not admin then   -- 'review' added: a held event must be editable so the host can fix what is holding it
    return public.kil_err('not_editable', 'This event is not open for editing here. Email info@keepitil.com.');
  end if;
  ev := coalesce(ev, '{}'::jsonb);
  if public.kil_bad_link(ev->>'cover_url') or public.kil_bad_link(ev->>'spotify_url') or public.kil_bad_link(ev->>'youtube_url') then
    return public.kil_err('bad_link', 'Links must start with https://.');
  end if;
  if ev ? 'title' and (btrim(coalesce(ev->>'title', '')) = '' or char_length(ev->>'title') > 160) then return public.kil_err('title_required', 'Add an event name (up to 160 characters).'); end if;
  problem := public.kil_tiers_problem(tiers);
  -- G4 (2026-12-05): editing a stored DRAFT may keep or add paid tiers before payouts are connected (same rule as above; publishing re-checks).
  if problem = 'payouts_required' and st = 'draft' then problem := null; end if;
  if problem = 'payouts_required' then return public.kil_err(problem, 'Set up payouts before you sell paid tickets. Free tickets need no setup.'); end if;
  if problem is not null then return public.kil_err(problem, 'Check the ticket tiers and try again.'); end if;
  update public.events set
    title       = coalesce(nullif(btrim(ev->>'title'), ''), title),
    tagline     = case when ev ? 'tagline' then nullif(btrim(coalesce(ev->>'tagline', '')), '') else tagline end,
    description = case when ev ? 'description' then nullif(btrim(coalesce(ev->>'description', '')), '') else description end,
    venue       = case when ev ? 'venue' then nullif(btrim(coalesce(ev->>'venue', '')), '') else venue end,
    city        = coalesce(nullif(btrim(coalesce(ev->>'city', '')), ''), city),
    starts_at   = case when nullif(btrim(coalesce(ev->>'starts_at', '')), '') is not null then (ev->>'starts_at')::timestamptz else starts_at end,
    cover_url   = case when ev ? 'cover_url' then nullif(btrim(coalesce(ev->>'cover_url', '')), '') else cover_url end,
    genres      = case when ev ? 'genres' then nullif(btrim(coalesce(ev->>'genres', '')), '') else genres end,
    show_lineup = case when ev ? 'show_lineup' then coalesce((ev->>'show_lineup')::boolean, show_lineup) else show_lineup end,
    show_gallery= case when ev ? 'show_gallery' then coalesce((ev->>'show_gallery')::boolean, show_gallery) else show_gallery end,
    show_feed   = case when ev ? 'show_feed' then coalesce((ev->>'show_feed')::boolean, show_feed) else show_feed end,
    reg_questions = case when ev ? 'reg_questions' and jsonb_typeof(ev->'reg_questions') = 'array' then ev->'reg_questions' else reg_questions end
  where id = eid;
  perform public.events_apply_extras(eid, ev);
  sales := public.kil_event_has_sales(eid);   -- plain SQL: an error here aborts the write (fails closed)
  if tiers is not null and jsonb_typeof(tiers) = 'array' and not sales then
    delete from public.ticket_tiers where event_id = eid;
    for t in select * from jsonb_array_elements(tiers) loop
      insert into public.ticket_tiers (event_id, name, description, price_cents, qty_total, sales_start, sales_end, show_qty, sort)
      values (eid, left(coalesce(nullif(btrim(t->>'name'), ''), 'General Admission'), 120), nullif(btrim(coalesce(t->>'description', '')), ''),
              coalesce(nullif(t->>'price_cents', '')::int, 0), nullif(t->>'qty_total', '')::int,
              nullif(t->>'sales_start', '')::timestamptz, nullif(t->>'sales_end', '')::timestamptz, coalesce((t->>'show_qty')::boolean, false), idx);
      idx := idx + 1;
    end loop;
  end if;
  -- A held (review) event is re-submitted through events_integrity_guard when its owner edits it: the guard only judges rows whose status is 'published', so without this the owner
  -- could add the missing venue and the event would stay in review for ever. If a reason still applies the guard puts it straight back to 'review' with the new reason.
  if st = 'review' and not admin then update public.events set status = 'published' where id = eid and status = 'review'; end if;
  select e.status, e.review_reason into st, rr from public.events e where e.id = eid;   -- the guard can demote an edit to review
  return jsonb_build_object('slug', p_slug, 'event_id', eid, 'status', st, 'review_reason', rr, 'tiers_updated', (tiers is not null and not sales));
end;
$function$;
