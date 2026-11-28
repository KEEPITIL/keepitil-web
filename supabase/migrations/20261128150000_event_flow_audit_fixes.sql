-- Event flow audit fixes (Grok's signed-in E2E run, 2026-11-28 12:04 PT). DRAFT FOR GROK'S PASS. NOT APPLIED. Do not apply without Grok GO + a fresh backup of keepitil-prod.
-- Rollback: 20261128150000_event_flow_audit_fixes.rollback.sql. Proof: tests/event-flow-audit-fixes.pglite.test.mjs (KIL_PGLITE=/path/@electric-sql/pglite).
--
-- MIGRATION HISTORY (read before applying): apply THIS file alone, through the SQL path, inside the transaction it already carries. Never `supabase db push` it together with other files.
--   keepitil-prod records duplicate_event_full_copy as 20261128090933; the repo file was renamed to match (its body is byte-identical to the live function, md5 64e1633b...), so it is no longer pending.
--   The other three Nov 28 files are recorded as organizer_dashboard_stats 20261128090937, event_tz 20261128092540 and cancel_event 20261128092548; their repo file names (121000, 130000, 140000) still differ,
--   so if anyone ever runs `db push`, mark those three applied first (supabase migration repair --status applied <version>) and add 20261128150000 to the list only after this file has been applied by hand.
-- 1. duplicate_event 400 "428C9: cannot insert a non-DEFAULT value into column password_protected".
--    events.password_protected is GENERATED ALWAYS AS (event_password_hash IS NOT NULL), so it cannot be in the INSERT column list; the copy gets the same value
--    from the copied hash. (This supersedes 20261128090933_duplicate_event_full_copy.sql, which is what is live today and has the same bug; that file is left untouched as the record of what was applied.)
--    The owner check is now public.kil_row_owned(p_event_id), the same rule every other owner RPC uses (submitted_by = caller, or no submitter and the caller's handle owns it).
--    The copy is a private 'review' row owned by the caller (submitted_by = caller, owner_handle = caller's handle).
-- 2. Grok's audit: SET search_path = '' on duplicate_event, organizer_dashboard, get_event_for_edit, get_event_view (their bodies already qualify every public.* object and auth.uid()).
--    REVOKE EXECUTE ... FROM PUBLIC, anon on duplicate_event, organizer_dashboard and get_event_for_edit (all three need a signed-in caller; the first two return 'unauth' / [] for anon anyway);
--    organizer_dashboard also gains one additive key, review_reason, so the dashboard card can say why an event is held (the list view already does).
--    GRANT EXECUTE to authenticated (the platform's service key keeps its own direct grant, which a REVOKE FROM PUBLIC does not touch: the ACLs read from keepitil-prod show it). get_event_view stays anon-callable: it is the public event page.
-- 3. An owner can now edit an event that is IN REVIEW (kil_update_own_event allowed only draft / published / sold_out, so the host could not add the missing venue that was
--    holding the event in review). Only that one list changed; cancelled / past / archived stay locked. Nothing else in the function changed.
--    The same function now re-checks a held event after the owner saves it (status review -> published, so events_integrity_guard decides again: it publishes the event if the reasons are fixed, or
--    keeps it in review with the NEW reason). DECISION FOR GROK: this lets an owner clear a mechanical hold (missing venue, past date, duplicate) without staff. If staff also use status 'review' for a manual hold
--    (feat/event-review-queue, review_event), an owner edit would re-run only the mechanical guard and could release it; tell me and I will limit this to rows whose review_reason came from the guard.
-- 5. claim_profile: concurrent first-sign-in claims no longer 409 (advisory lock; the second call returns the first call's slug). See the section at the end.
-- 4. fulfill_ticket_order had no event-status awareness. Stripe-webhook v52 logs the RPC result and returns 200, so a refusal would silently lose a PAID order. It now refuses ONLY an event row that does not exist
--    ({"ok":false,"error":"event_not_found"}); every other order is recorded and the result carries "event_status" so the webhook can alert when it is not 'published'. Checkout (create-checkout v59) only sells 'published' events.

begin;

-- ── 0: md5 guard (Grok's rule): refuse to run if any function this file replaces or alters is not byte-for-byte what was read from keepitil-prod on 2026-11-28 ─────
do $guard$
declare want constant jsonb := '{"duplicate_event":"64e1633bb72b14f34175c3a7fff64892","organizer_dashboard":"0288cbdeb6b55d7fb523e4665af2a233","kil_update_own_event":"2fd14662e3219e3a1fdea34ad266c508","fulfill_ticket_order":"bf1926543c21f1f5f303ca1745748047","claim_profile":"9c85cfd39cc9b709e4bea0a318fdaf04","get_event_for_edit":"d90d8f00d7d0c54c131073fd35c574ad","get_event_view":"3a0856cb4085eeb18053526473ab5fd6"}'; k text; got text;
begin
  for k in select jsonb_object_keys(want) loop
    select md5(p.prosrc) into got from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = k;
    if got is distinct from want->>k then raise exception 'event_flow_audit_fixes: public.% is not the version this migration was written against (md5 % , expected %): re-read it and re-review before applying', k, coalesce(got, 'missing'), want->>k; end if;
  end loop;
end
$guard$;

-- ── 1 + 2: duplicate_event ───────────────────────────────────────────────────────────────────────
create or replace function public.duplicate_event(p_event_id bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  h text; src public.events%rowtype; new_id bigint; new_slug text;
begin
  if auth.uid() is null then return jsonb_build_object('error','unauth'); end if;
  if p_event_id is null or not public.kil_row_owned(p_event_id) then return jsonb_build_object('error','notyours'); end if;
  if not public.kil_publish_room(1) then return jsonb_build_object('error','publish_limit'); end if;   -- same daily limit as kil_publish_own_event (10 per 24 h): a copy is a new event
  select * into src from public.events where id = p_event_id;
  if not found then return jsonb_build_object('error','notyours'); end if;
  h := coalesce(public.kil_caller_handle(), src.owner_handle);
  new_slug := 'event-'||substr(md5(random()::text),1,8);
  -- password_protected is GENERATED (event_password_hash is not null): it is left out of the column list on purpose.
  insert into public.events(slug, owner_handle, submitted_by, title, tagline, description, venue, city, state, county, tz, starts_at, ends_at, cover_url, genres, status,
      reg_questions, show_lineup, show_gallery, show_feed, end_time_public, waitlist_enabled, hide_guest_count, show_on_explore,
      event_password_hash, spotify_url, youtube_url, title_font, accent_color, features, gallery, extra_links)
    values (new_slug, h, auth.uid(), left(src.title, 153)||' (copy)', src.tagline, src.description, src.venue, src.city, src.state, src.county, src.tz, src.starts_at, src.ends_at, src.cover_url, src.genres, 'review',
      src.reg_questions, src.show_lineup, src.show_gallery, src.show_feed, src.end_time_public, src.waitlist_enabled, src.hide_guest_count, src.show_on_explore,
      src.event_password_hash, src.spotify_url, src.youtube_url, src.title_font, src.accent_color, src.features, src.gallery, src.extra_links)
    returning id into new_id;
  insert into public.ticket_tiers(event_id, name, description, price_cents, currency, qty_total, show_qty, sort)
    select new_id, name, description, price_cents, currency, qty_total, show_qty, sort from public.ticket_tiers where event_id = p_event_id;
  return jsonb_build_object('event_id', new_id, 'slug', new_slug);
end;
$function$;

revoke all on function public.duplicate_event(bigint) from public, anon;
grant execute on function public.duplicate_event(bigint) to authenticated;

-- ── 2: search_path + grants on the other three ──────────────────────────────────────────────────
-- the dashboard card needs the hold reason too (additive key 'review_reason'): the same words the organizer list already shows
create or replace function public.organizer_dashboard()
 returns jsonb
 language sql
 security definer
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(r order by r_start desc nulls last), '[]'::jsonb)
  from (
    select
      jsonb_build_object(
        'event_id', e.id, 'slug', e.slug, 'title', e.title, 'cover', e.cover_url,
        'status', e.status, 'review_reason', e.review_reason, 'starts_at', e.starts_at, 'tz', e.tz, 'city', e.city, 'venue', e.venue,
        'sold', coalesce(s.sold,0), 'checked_in', coalesce(s.checked_in,0),
        'revenue_cents', coalesce(s.revenue,0), 'rsvps', coalesce(g.rsvps,0)
      ) as r,
      e.starts_at as r_start
    from public.events e
    left join lateral (
      select
        coalesce(sum(o.qty) filter (where o.status='paid'), 0) as sold,
        coalesce(sum(o.qty) filter (where o.status='paid' and o.checked_in_at is not null), 0) as checked_in,
        coalesce(sum(
          (select tt.price_cents from public.ticket_tiers tt where tt.id = o.tier_id) * o.qty
        ) filter (where o.status='paid'), 0) as revenue
      from public.event_orders o
      where o.event_id = e.id
    ) s on true
    left join lateral (
      select count(*) as rsvps from public.event_registrations rg where rg.event_id = e.id
    ) g on true
    where e.owner_handle = (select handle from public.app_users where id = auth.uid())
  ) q;
$function$;
revoke all on function public.organizer_dashboard() from public, anon;
grant execute on function public.organizer_dashboard() to authenticated;

alter function public.get_event_for_edit(text) set search_path = '';
revoke all on function public.get_event_for_edit(text) from public, anon;
grant execute on function public.get_event_for_edit(text) to authenticated;

alter function public.get_event_view(text) set search_path = '';

-- ── 3: owners can edit an event that is in review ───────────────────────────────────────────────
create or replace function public.kil_update_own_event(p_slug text, ev jsonb, tiers jsonb DEFAULT NULL::jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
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

-- ── 4: fulfill_ticket_order refuses only a missing event (never drops a paid order) ─────────────────
create or replace function public.fulfill_ticket_order(p_session_id text, p_payment_intent text, p_event_id bigint, p_items jsonb, p_buyer_email text, p_app_fee_cents integer DEFAULT NULL::integer, p_organizer_acct text DEFAULT NULL::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  it jsonb;
  v_tier_id bigint; v_qty int; v_unit int;
  v_handle text;
  v_inserted int := 0; v_skipped int := 0;
  v_tokens jsonb := '[]'::jsonb;
  v_token text;
  v_status text;
begin
  if p_session_id is null or p_event_id is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'fulfill_ticket_order: session, event_id and items[] are required';
  end if;

  -- NEVER drop a paid order (Grok, stripe-webhook v52 logs the result and returns 200: an ok:false would mean a buyer who paid gets no ticket, no alert and no retry; an event demoted to review or
  -- archived while a checkout was open could cause exactly that). Only an event row that does not exist is refused. For any status other than 'published' the order IS recorded and the status is returned
  -- as 'event_status' so the webhook can alert (draft / review / archived / cancelled / sold_out / past).
  select e.status into v_status from public.events e where e.id = p_event_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'event_not_found', 'event_id', p_event_id, 'session', p_session_id);
  end if;

  if p_buyer_email is not null then
    select au.handle into v_handle
      from auth.users u join public.app_users au on au.id = u.id
     where lower(u.email) = lower(p_buyer_email)
     limit 1;
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_tier_id := nullif(it->>'t','')::bigint;
    v_qty     := greatest(1, coalesce(nullif(it->>'q','')::int, 1));
    v_unit    := coalesce(nullif(it->>'u','')::int, 0);
    if v_tier_id is null then continue; end if;

    insert into public.event_orders (
      event_id, tier_id, buyer_email, buyer_handle, qty, status,
      amount_cents, stripe_session_id, stripe_payment_intent,
      application_fee_cents, organizer_acct
    ) values (
      p_event_id, v_tier_id, p_buyer_email, v_handle, v_qty, 'paid',
      v_unit * v_qty, p_session_id, p_payment_intent,
      p_app_fee_cents, p_organizer_acct
    )
    on conflict (stripe_session_id, tier_id) where stripe_session_id is not null do nothing
    returning qr_token into v_token;

    if v_token is not null then
      v_inserted := v_inserted + 1;
      v_tokens := v_tokens || to_jsonb(v_token);
      update public.ticket_tiers
         set qty_sold = coalesce(qty_sold,0) + v_qty
       where id = v_tier_id;
    else
      v_skipped := v_skipped + 1;
    end if;
    v_token := null;
  end loop;

  return jsonb_build_object('ok', true, 'inserted', v_inserted, 'skipped_duplicate', v_skipped,
                            'event_id', p_event_id, 'session', p_session_id, 'qr_tokens', v_tokens, 'event_status', v_status);
end $function$;

-- ── 5: claim_profile 409 at first sign-in ───────────────────────────────────────────────────────
-- The shell claims a profile for a new account on every page, and its auth listener fires twice at first sign-in (INITIAL_SESSION + SIGNED_IN), so two claim_profile calls with the SAME handle
-- race: both pass the "already has an owner" check, the second INSERT hits profile_meta's primary key (23505 -> HTTP 409) and the client then tried "<handle>-1", which could give one person TWO profiles.
-- A per-user transaction advisory lock makes the second call wait, see the first call's row and return the existing slug (the function's own documented behaviour). Nothing else in the function changed.
create or replace function public.claim_profile(p_handle text, p_display text)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_slug text := trim(both '-' from lower(regexp_replace(coalesce(p_handle,''), '[^a-z0-9]+', '-', 'g')));
  v_uid  uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  perform pg_advisory_xact_lock(hashtextextended('claim_profile:' || v_uid::text, 0));   -- one claim per person at a time
  if v_slug is null or length(v_slug) < 2 then raise exception 'handle too short'; end if;
  if exists (select 1 from public.profile_owners where owner_id = v_uid) then
    return (select profile_slug from public.profile_owners where owner_id = v_uid limit 1);
  end if;
  if exists (select 1 from public.profile_owners where profile_slug = v_slug)
     or exists (select 1 from public.profile_meta   where slug        = v_slug)
     or public.is_reserved(v_slug) then
    raise exception 'handle taken';
  end if;
  insert into public.profile_meta (slug, display_name, handle)
    values (v_slug, coalesce(nullif(p_display,''), initcap(replace(v_slug,'-',' '))), v_slug);
  insert into public.profile_owners (profile_slug, owner_id)
    values (v_slug, v_uid);
  return v_slug;
end;
$function$;

revoke all on function public.claim_profile(text, text) from public, anon;
grant execute on function public.claim_profile(text, text) to authenticated;   -- it raises 'not authenticated' for anon anyway; every object in the body is public.- or auth.-qualified

commit;
