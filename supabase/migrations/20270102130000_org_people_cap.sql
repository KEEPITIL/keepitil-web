-- DRAFT: NOT APPLIED. Apply after merge with Muse PASS and a sha256 dump. Rollback beside it. Needs 20270102110000.
-- kil_org_people returned 5001 rows when truncated: the extra row is now only counted. Grants unchanged.
begin;
create or replace function public.kil_org_people() returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if auth.uid() is null then return public.kil_err('not_authenticated', 'Sign in to see your attendees.'); end if;
  with mine as (select e.id, e.slug, e.title, e.starts_at from public.events e where public.kil_row_owned(e.id)),
  x as (
    select jsonb_build_object('kind', 'order', 'order_id', o.id, 'event', m.title, 'slug', m.slug, 'starts_at', m.starts_at, 'name', coalesce(o.buyer_handle, ''), 'email', coalesce(o.buyer_email, ''),
             'tier', coalesce(t.name, ''), 'qty', coalesce(o.qty, 1), 'amount_cents', o.amount_cents, 'status', o.status, 'checked_in_at', o.checked_in_at,
             'refunded_at', o.refunded_at, 'refund_cents', o.refund_cents, 'disputed_at', o.disputed_at, 'at', o.created_at) as row, o.created_at as at
      from public.event_orders o join mine m on m.id = o.event_id left join public.ticket_tiers t on t.id = o.tier_id
     where o.status in ('paid', 'refunded', 'disputed', 'partially_refunded')
    union all
    select jsonb_build_object('kind', 'rsvp', 'event', m.title, 'slug', m.slug, 'starts_at', m.starts_at, 'name', coalesce(r.buyer_name, ''), 'email', coalesce(r.buyer_email, ''),
             'tier', 'RSVP', 'qty', 1, 'at', r.created_at), r.created_at
      from public.event_registrations r join mine m on m.id = r.event_id
  ),
  top as (select row, at, row_number() over (order by at desc) as n from (select row, at from x order by at desc limit 5001) t)
  select jsonb_build_object('ok', true, 'truncated', count(*) > 5000, 'rows', coalesce(jsonb_agg(row order by at desc) filter (where n <= 5000), '[]'::jsonb)) into v from top;
  return v;
end $$;
commit;
