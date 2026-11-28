-- Rollback of 20261128150000_event_flow_audit_fixes.sql: every function and grant back to exactly what was read from keepitil-prod on 2026-11-28.
-- NOTE: the restored duplicate_event is the BROKEN one (it names the generated column password_protected, so it fails with 428C9). Roll back only if the new one is worse.

begin;

-- md5 guard: refuse to roll back unless the live bodies are exactly the ones 20261128150000 installs (a later change must not be silently overwritten).
-- get_event_for_edit and get_event_view only changed search_path, so their md5 is the original one.
do $guard$
declare want constant jsonb := '{"duplicate_event":"5f523524a3b323f7c7bf78c65248f5aa","organizer_dashboard":"42e203faf14f447a2666d86d389032ff","kil_update_own_event":"e7252729a23a6863a21a4cfa912c95e4","fulfill_ticket_order":"04f093fb5744ed050ea7f18b78e97785","claim_profile":"03de93c366a2bc4cc28edb3d2e84edea","get_event_for_edit":"d90d8f00d7d0c54c131073fd35c574ad","get_event_view":"3a0856cb4085eeb18053526473ab5fd6"}'; k text; got text;
begin
  for k in select jsonb_object_keys(want) loop
    select md5(p.prosrc) into got from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = k;
    if got is distinct from want->>k then raise exception 'rollback of event_flow_audit_fixes: public.% is not the version that migration installed (md5 %, expected %): someone changed it since; re-review before rolling back', k, coalesce(got, 'missing'), want->>k; end if;
  end loop;
end
$guard$;

create or replace function public.duplicate_event(p_event_id bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  h text; src public.events%rowtype; new_id bigint; new_slug text;
begin
  if auth.uid() is null then return jsonb_build_object('error','unauth'); end if;
  select handle into h from public.app_users where id = auth.uid();
  select * into src from public.events where id = p_event_id;
  if not found or src.owner_handle is distinct from h then return jsonb_build_object('error','notyours'); end if;
  new_slug := 'event-'||substr(md5(random()::text),1,8);
  insert into public.events(slug, owner_handle, title, tagline, description, venue, city, state, county, tz, starts_at, ends_at, cover_url, genres, status,
      reg_questions, show_lineup, show_gallery, show_feed, end_time_public, waitlist_enabled, hide_guest_count, show_on_explore,
      event_password_hash, password_protected, spotify_url, youtube_url, title_font, accent_color, features, gallery, extra_links)
    values (new_slug, h, left(src.title, 153)||' (copy)', src.tagline, src.description, src.venue, src.city, src.state, src.county, src.tz, src.starts_at, src.ends_at, src.cover_url, src.genres, 'review',
      src.reg_questions, src.show_lineup, src.show_gallery, src.show_feed, src.end_time_public, src.waitlist_enabled, src.hide_guest_count, src.show_on_explore,
      src.event_password_hash, src.password_protected, src.spotify_url, src.youtube_url, src.title_font, src.accent_color, src.features, src.gallery, src.extra_links)
    returning id into new_id;
  insert into public.ticket_tiers(event_id, name, description, price_cents, currency, qty_total, show_qty, sort)
    select new_id, name, description, price_cents, currency, qty_total, show_qty, sort from public.ticket_tiers where event_id = p_event_id;
  return jsonb_build_object('event_id', new_id, 'slug', new_slug);
end;
$function$;

grant execute on function public.duplicate_event(bigint) to anon;
create or replace function public.organizer_dashboard()
 returns jsonb
 language sql
 security definer
 set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(r order by r_start desc nulls last), '[]'::jsonb)
  from (
    select
      jsonb_build_object(
        'event_id', e.id, 'slug', e.slug, 'title', e.title, 'cover', e.cover_url,
        'status', e.status, 'starts_at', e.starts_at, 'tz', e.tz, 'city', e.city, 'venue', e.venue,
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

grant execute on function public.organizer_dashboard() to anon;
alter function public.get_event_for_edit(text) set search_path = 'public';
grant execute on function public.get_event_for_edit(text) to anon;
alter function public.get_event_view(text) set search_path = 'public';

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
  if st not in ('draft', 'published', 'sold_out') and not admin then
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
  select e.status, e.review_reason into st, rr from public.events e where e.id = eid;   -- the guard can demote an edit to review
  return jsonb_build_object('slug', p_slug, 'event_id', eid, 'status', st, 'review_reason', rr, 'tiers_updated', (tiers is not null and not sales));
end;
$function$;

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
begin
  if p_session_id is null or p_event_id is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'fulfill_ticket_order: session, event_id and items[] are required';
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
                            'event_id', p_event_id, 'session', p_session_id, 'qr_tokens', v_tokens);
end $function$;

create or replace function public.claim_profile(p_handle text, p_display text)
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_slug text := trim(both '-' from lower(regexp_replace(coalesce(p_handle,''), '[^a-z0-9]+', '-', 'g')));
  v_uid  uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if v_slug is null or length(v_slug) < 2 then raise exception 'handle too short'; end if;
  if exists (select 1 from public.profile_owners where owner_id = v_uid) then
    return (select profile_slug from public.profile_owners where owner_id = v_uid limit 1);
  end if;
  if exists (select 1 from public.profile_owners where profile_slug = v_slug)
     or exists (select 1 from public.profile_meta   where slug        = v_slug)
     or public.is_reserved(v_slug) then                                            -- CHANGED
    raise exception 'handle taken';
  end if;
  insert into public.profile_meta (slug, display_name, handle)
    values (v_slug, coalesce(nullif(p_display,''), initcap(replace(v_slug,'-',' '))), v_slug);
  insert into public.profile_owners (profile_slug, owner_id)
    values (v_slug, v_uid);
  return v_slug;
end;
$function$;
grant execute on function public.claim_profile(text, text) to public, anon;

commit;
