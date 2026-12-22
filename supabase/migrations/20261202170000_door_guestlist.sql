-- APPLIED to keepitil-prod: verified 2026-12-07 by NEXUSMAC (read-only pg_proc), live md5(prosrc) equals this file for every function it defines:
--   event_checkin_scan dad4dc540c823341b7982cdb0aae49ae, kil_event_guestlist 858f78f3de4247cbe2dfb64c2a24082c, kil_event_set_checkin 51a97d75ecdb5c99e58dab22aaa9b1c8.
--   No migration row has version 20261202170000 (it went in under a later row). Do NOT apply again. Rollback: 20261202170000_door_guestlist.rollback.sql
--
-- DOOR + GUEST LIST (step 2 of Joe's event-control plan).
--  1. event_checkin_scan: the door check decided "is this your event" by app_users.handle = events.owner_handle only. The same rule as the rest of the host tools is
--     kil_row_owned(event_id) (submitter, owner_handle, or profile slug). Prod had 4 of 5 owners whose handle and profile slug differ, so a host could be refused
--     at their own door. Same inputs, same JSON, same single-use update; ONLY the ownership test changes. (The old function is saved in the rollback.)
--  2. kil_event_guestlist(p_slug): owner-only list for the guest-list page: paid orders (order id, name, email, tier, qty, checked_in_at) + RSVPs (no id, never checked in).
--  3. kil_event_set_checkin(p_slug, p_order_id, p_in): owner-only manual check-in / undo for a PAID order of that event; returns {ok, checked_in_at}.
--  No money is touched. Orders are only read; the single column written is event_orders.checked_in_at.
begin;
create or replace function public.event_checkin_scan(p_qr_token text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  o record; v_prev timestamptz;
begin
  if coalesce(btrim(p_qr_token),'') = '' then
    return jsonb_build_object('ok', false, 'result', 'empty', 'message', 'No code scanned.');
  end if;
  select o2.id, o2.event_id, o2.qty, o2.status, o2.buyer_email, o2.buyer_handle,
         o2.checked_in_at, e.slug as event_slug, e.title as event_title
  into o
  from public.event_orders o2
  join public.events e on e.id = o2.event_id
  where o2.qr_token = btrim(p_qr_token);
  if not found then
    return jsonb_build_object('ok', false, 'result', 'invalid', 'message', 'Not a KEEPITIL ticket.');
  end if;
  if auth.uid() is null or not public.kil_row_owned(o.event_id) then
    return jsonb_build_object('ok', false, 'result', 'forbidden', 'message', 'You are not on the door for this event.');
  end if;
  if o.status is distinct from 'paid' then
    return jsonb_build_object('ok', false, 'result', 'unpaid', 'message', 'This order is not paid ('||coalesce(o.status,'unknown')||').', 'event_title', o.event_title);
  end if;
  if o.checked_in_at is not null then
    return jsonb_build_object('ok', false, 'result', 'already_used', 'message', 'Already admitted.',
      'checked_in_at', o.checked_in_at, 'event_title', o.event_title, 'buyer', coalesce(o.buyer_handle, o.buyer_email), 'qty', o.qty);
  end if;
  update public.event_orders set checked_in_at = now() where id = o.id and checked_in_at is null;
  if not found then
    select checked_in_at into v_prev from public.event_orders where id = o.id;
    return jsonb_build_object('ok', false, 'result', 'already_used', 'message', 'Already admitted (scanned a moment ago).', 'checked_in_at', v_prev, 'event_title', o.event_title);
  end if;
  return jsonb_build_object('ok', true, 'result', 'admitted', 'message', 'Admitted', 'event_title', o.event_title, 'event_slug', o.event_slug,
    'buyer', coalesce(o.buyer_handle, o.buyer_email), 'qty', o.qty, 'checked_in_at', now());
end $$;
revoke all on function public.event_checkin_scan(text) from public, anon;
grant execute on function public.event_checkin_scan(text) to authenticated;

create or replace function public.kil_event_guestlist(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_id bigint;
begin
  if auth.uid() is null then return public.kil_err('not_authenticated', 'Sign in to see your guest list.'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,200}$' then return public.kil_err('bad_slug', 'Missing event.'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return public.kil_err('forbidden', 'This is not your event.'); end if;
  return jsonb_build_object('ok', true, 'guests', coalesce((
    select jsonb_agg(x.row order by x.at desc) from (
      select jsonb_build_object('kind', 'order', 'id', o.id, 'name', coalesce(o.buyer_handle, ''), 'email', coalesce(o.buyer_email, ''), 'tier', coalesce(t.name, ''),
                                'qty', coalesce(o.qty, 1), 'checked_in_at', o.checked_in_at, 'at', o.created_at) as row, o.created_at as at
        from public.event_orders o left join public.ticket_tiers t on t.id = o.tier_id where o.event_id = v_id and o.status = 'paid'
      union all
      select jsonb_build_object('kind', 'rsvp', 'id', null, 'name', coalesce(r.buyer_name, ''), 'email', coalesce(r.buyer_email, ''), 'tier', 'RSVP', 'qty', 1,
                                'checked_in_at', null, 'at', r.created_at), r.created_at
        from public.event_registrations r where r.event_id = v_id
    ) x), '[]'::jsonb));
end $$;
revoke all on function public.kil_event_guestlist(text) from public, anon;
grant execute on function public.kil_event_guestlist(text) to authenticated;

create or replace function public.kil_event_set_checkin(p_slug text, p_order_id bigint, p_in boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_at timestamptz; n int;
begin
  if auth.uid() is null then return public.kil_err('not_authenticated', 'Sign in to check guests in.'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,200}$' or p_order_id is null or p_in is null then return public.kil_err('bad_request', 'Missing event or guest.'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return public.kil_err('forbidden', 'This is not your event.'); end if;
  update public.event_orders set checked_in_at = case when p_in then coalesce(checked_in_at, now()) else null end
   where id = p_order_id and event_id = v_id and status = 'paid' returning checked_in_at into v_at;
  get diagnostics n = row_count;
  if n = 0 then return public.kil_err('not_found', 'That guest is not on a paid order for this event.'); end if;
  return jsonb_build_object('ok', true, 'checked_in_at', v_at);
end $$;
revoke all on function public.kil_event_set_checkin(text, bigint, boolean) from public, anon;
grant execute on function public.kil_event_set_checkin(text, bigint, boolean) to authenticated;
commit;
