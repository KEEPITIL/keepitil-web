-- APPLIED 2026-12-05 to keepitil-prod by KODE after Muse PASS (09:30 PT; migration row version 20261205180000, merged as eeac4f32). Live
-- md5(prosrc) of kil_event_sales 7853ad8b62f94d48cef958c745c788fb equals this file; EXECUTE for authenticated only. Rollback beside it
-- (20261205180000_event_sales.rollback.sql). Read-only: this adds ONE function and changes no data, no table, no policy and no existing function.
--
-- ORGANIZER DASHBOARD: SALES (Joe's KEEPITIL Website Finish Plan 2026-12-05: "organizer dashboard ... sales graph, gross / net, views -> saves ->
-- purchases funnel", KODE: "my events, tickets sold, gross/net, orders, attendee list + CSV export, check-in list, promo codes").
-- Already live on /dashboard (no SQL needed): my events, tickets sold, RSVPs, checked in, revenue (organizer_dashboard); attendee list + CSV
-- (kil_event_customers); door check-in (door.html, guests.html); promo codes (kil_list_promo_codes / kil_upsert_promo_code); views / clicks /
-- conversions (kil_event_traffic). Missing, and added here as ONE owner-only read:
--
--   kil_event_sales(p_slug) -> jsonb  (SECURITY DEFINER, search_path '', EXECUTE for authenticated only)
--     money     gross_cents    face value of every sold line (paid, checked_in, refunded): event_orders.amount_cents = unit price x qty
--               refunds_cents  refunded money: refund_cents when recorded, the whole line when status = refunded / refunded_at is set without it
--               net_cents      gross - refunds: what the tickets earned the organizer. The KEEPITIL fee is paid by the buyer ON TOP (5% + $0.50 an
--                              order), so it is not taken out of net. Stripe's own processing fee is not stored here and is not shown as if it were.
--               buyer_fees_cents  the KEEPITIL fee buyers paid, counted ONCE per checkout (fulfill_ticket_order copies the session's fee onto every
--                              tier line of that session, so a plain sum would double-count a two-tier order)
--     counts    orders (checkouts), tickets (qty not refunded), checked_in, refunded_orders
--     by_day    [{day, tickets, cents}] in the EVENT's time zone, sold lines only (refunds are not subtracted per day), oldest first
--     funnel    views (event_link_hits kind view), saves (saved_events for this slug), orders, rsvps (event_registrations)
--     orders    the newest 500 lines: at, buyer (handle or ''), email, tier, qty, amount_cents, status, checked_in, refunded_cents
--   Same owner rule as kil_event_customers / kil_event_traffic: kil_row_owned(event). Anyone else gets {"error":"forbidden"}.
begin;

do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'kil_event_sales') then
    raise exception 'already applied: public.kil_event_sales exists'; end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'event_orders'
        and column_name in ('event_id', 'tier_id', 'buyer_email', 'buyer_handle', 'qty', 'status', 'amount_cents', 'created_at', 'stripe_session_id',
                            'application_fee_cents', 'checked_in_at', 'refunded_at', 'refund_cents')) <> 13 then
    raise exception 'event_orders is not the shape this draft was written against'; end if;
end $$;

create function public.kil_event_sales(p_slug text) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare v_id bigint; v_tz text; v_out jsonb;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_authenticated'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,200}$' then return jsonb_build_object('error', 'bad_slug'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return jsonb_build_object('error', 'forbidden'); end if;
  select coalesce(nullif(e.tz, ''), 'America/Los_Angeles') into v_tz from public.events e where e.id = v_id;

  with sold as (
    select o.*, t.name as tier_name,
           (o.status = 'refunded' or o.refunded_at is not null) as is_refunded,
           case when o.status = 'refunded' or o.refunded_at is not null then coalesce(o.refund_cents, o.amount_cents, 0)
                else coalesce(o.refund_cents, 0) end as refunded_cents
      from public.event_orders o left join public.ticket_tiers t on t.id = o.tier_id
     where o.event_id = v_id and o.status in ('paid', 'checked_in', 'refunded')
  ), fees as (
    select coalesce(sum(f.fee), 0) as cents from (
      select distinct on (coalesce(s.stripe_session_id, 'line-' || s.id)) coalesce(s.application_fee_cents, 0) as fee
        from sold s order by coalesce(s.stripe_session_id, 'line-' || s.id), s.id) f
  ), days as (
    select (s.created_at at time zone v_tz)::date as day, sum(s.qty) as tickets, sum(coalesce(s.amount_cents, 0)) as cents
      from sold s group by 1
  )
  select jsonb_build_object(
    'slug', p_slug, 'tz', v_tz,
    'gross_cents', coalesce((select sum(coalesce(s.amount_cents, 0)) from sold s), 0),
    'refunds_cents', coalesce((select sum(s.refunded_cents) from sold s), 0),
    'net_cents', coalesce((select sum(coalesce(s.amount_cents, 0)) - sum(s.refunded_cents) from sold s), 0),
    'buyer_fees_cents', (select f.cents from fees f),
    'orders', (select count(distinct coalesce(s.stripe_session_id, 'line-' || s.id)) from sold s),
    'tickets', coalesce((select sum(s.qty) from sold s where not s.is_refunded), 0),
    'checked_in', coalesce((select sum(s.qty) from sold s where not s.is_refunded and (s.checked_in_at is not null or s.status = 'checked_in')), 0),
    'refunded_orders', (select count(*) from sold s where s.is_refunded),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'tickets', d.tickets, 'cents', d.cents) order by d.day) from days d), '[]'::jsonb),
    'funnel', jsonb_build_object(
      'views', (select count(*) from public.event_link_hits h where h.event_slug = p_slug and h.kind = 'view'),
      'saves', (select count(*) from public.saved_events v where v.event_slug = p_slug),
      'orders', (select count(distinct coalesce(s.stripe_session_id, 'line-' || s.id)) from sold s),
      'rsvps', (select count(*) from public.event_registrations r where r.event_id = v_id)),
    'orders_list', coalesce((select jsonb_agg(x.j order by x.at desc, x.id desc) from (
      select s.created_at as at, s.id, jsonb_build_object('at', s.created_at, 'buyer', coalesce(s.buyer_handle, ''), 'email', coalesce(s.buyer_email, ''),
               'tier', coalesce(s.tier_name, ''), 'qty', coalesce(s.qty, 1), 'amount_cents', coalesce(s.amount_cents, 0), 'status', s.status,
               'checked_in', (s.checked_in_at is not null or s.status = 'checked_in'), 'refunded_cents', s.refunded_cents) as j
        from sold s order by s.created_at desc, s.id desc limit 500) x), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;

revoke all on function public.kil_event_sales(text) from public;
-- Supabase's default privileges also grant EXECUTE on new public functions to anon directly: take it away
revoke all on function public.kil_event_sales(text) from anon;
grant execute on function public.kil_event_sales(text) to authenticated;

commit;
