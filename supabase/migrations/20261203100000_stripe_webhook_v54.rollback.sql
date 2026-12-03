-- ROLLBACK for 20261203100000_stripe_webhook_v54.sql. Redeploy create-checkout v60 and stripe-webhook v53 FIRST (docs/money-build/stripe-webhook-v53/index.ts.txt):
-- v54 calls the functions dropped here. The ledger table and the new order columns are dropped with their data; export
-- stripe_webhook_events first if it holds anything worth keeping.

drop function if exists public.kil_release_ticket_hold(uuid);
drop function if exists public.kil_hold_tickets(jsonb, uuid, integer);
drop table if exists public.ticket_holds;
drop function if exists public.kil_stripe_ledger(text, text, boolean, bigint, text, jsonb);
drop function if exists public.mark_ticket_dispute(text, text, text);
drop function if exists public.revert_ticket_refund_row(text);
drop function if exists public.refund_ticket_order_row(bigint, text, text, integer);

-- refund_ticket_order exactly as read from prod on 2026-12-03 (before v54)
create or replace function public.refund_ticket_order(p_session_id text default null::text, p_payment_intent text default null::text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare r record; v_n int := 0;
begin
  if p_session_id is null and p_payment_intent is null then
    raise exception 'refund_ticket_order: need session id or payment intent';
  end if;

  for r in
    select id, tier_id, qty from public.event_orders
     where status = 'paid'
       and ( (p_session_id is not null and stripe_session_id = p_session_id)
          or (p_payment_intent is not null and stripe_payment_intent = p_payment_intent) )
     for update
  loop
    update public.event_orders set status = 'refunded' where id = r.id;
    update public.ticket_tiers
       set qty_sold = greatest(0, coalesce(qty_sold,0) - r.qty)
     where id = r.tier_id;
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('ok', true, 'refunded_rows', v_n);
end $function$;
revoke all on function public.refund_ticket_order(text, text) from public, anon, authenticated;

drop index if exists public.event_orders_payment_intent_idx;
drop index if exists public.event_orders_refund_id_idx;
alter table public.event_orders
  drop column if exists stripe_dispute_id,
  drop column if exists dispute_status,
  drop column if exists disputed_at,
  drop column if exists refund_cents,
  drop column if exists stripe_refund_id,
  drop column if exists refunded_at;

drop table if exists public.stripe_webhook_events;
