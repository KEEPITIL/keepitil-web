-- DRAFT. stripe-webhook v54 support. KODE applies after a backup and a gate PASS; the build agent never applies it.
-- Apply BEFORE deploying stripe-webhook v54 (v54 calls these functions; v53 ignores them, so applying early is harmless).
-- Rollback: 20261203100000_stripe_webhook_v54.rollback.sql (restores refund_ticket_order exactly as read from prod on 2026-12-03).
--
-- 1. stripe_webhook_events: one row per Stripe event id (what arrived, how often, what we did). Server only: RLS on, no policies,
--    and anon/authenticated lose the default grants. Execute on the new functions is likewise revoked from anon/authenticated,
--    which leaves only the server key (Supabase's default privileges), as for fulfill_ticket_order today.
-- 2. event_orders: refunded_at, stripe_refund_id, refund_cents, disputed_at, dispute_status, stripe_dispute_id (all nullable, no rewrite of rows).
-- 3. refund_ticket_order_row: refund ONE order row named by a refund's metadata.order_id (was: every row of the payment).
-- 4. revert_ticket_refund_row: a refund that later fails puts its row back to paid.
-- 5. mark_ticket_dispute: record a dispute on the payment's rows.
-- 6. refund_ticket_order: unchanged behaviour, now also stamps refunded_at.
-- 7. kil_stripe_ledger: the webhook's ledger write.

create table if not exists public.stripe_webhook_events (
  event_id       text primary key check (event_id ~ '^evt_[A-Za-z0-9_]{1,250}$'),
  type           text not null check (length(type) between 1 and 120),
  livemode       boolean,
  stripe_created timestamptz,
  first_seen_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  deliveries     integer not null default 1,
  outcome        text not null check (length(outcome) between 1 and 80),
  detail         jsonb not null default '{}'::jsonb
);
create index if not exists stripe_webhook_events_outcome_idx on public.stripe_webhook_events (outcome, last_seen_at desc);
alter table public.stripe_webhook_events enable row level security;
revoke all on public.stripe_webhook_events from public, anon, authenticated;

alter table public.event_orders
  add column if not exists refunded_at       timestamptz,
  add column if not exists stripe_refund_id  text,
  add column if not exists refund_cents      integer,
  add column if not exists disputed_at       timestamptz,
  add column if not exists dispute_status    text,
  add column if not exists stripe_dispute_id text;
create index if not exists event_orders_refund_id_idx on public.event_orders (stripe_refund_id) where stripe_refund_id is not null;
create index if not exists event_orders_payment_intent_idx on public.event_orders (stripe_payment_intent) where stripe_payment_intent is not null;

create or replace function public.refund_ticket_order_row(p_order_id bigint, p_payment_intent text, p_refund_id text, p_amount_cents integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if p_order_id is null or coalesce(p_payment_intent, '') = '' or coalesce(p_refund_id, '') = '' then
    raise exception 'refund_ticket_order_row: order, payment intent and refund id are required';
  end if;
  select o.id, o.tier_id, o.qty, o.status, o.stripe_payment_intent, o.stripe_refund_id into r
    from public.event_orders o where o.id = p_order_id for update;
  -- the refund must belong to the same payment as the row: metadata alone is never trusted
  if not found or r.stripe_payment_intent is distinct from p_payment_intent then
    return jsonb_build_object('ok', false, 'error', 'order_not_on_payment', 'order_id', p_order_id);
  end if;
  if r.status = 'refunded' then
    return jsonb_build_object('ok', true, 'already', true, 'order_id', r.id, 'same_refund', r.stripe_refund_id is not distinct from p_refund_id);
  end if;
  if r.status <> 'paid' then
    return jsonb_build_object('ok', false, 'error', 'not_paid', 'status', r.status, 'order_id', r.id);
  end if;
  update public.event_orders
     set status = 'refunded', refunded_at = now(), stripe_refund_id = p_refund_id, refund_cents = p_amount_cents
   where id = r.id;
  update public.ticket_tiers set qty_sold = greatest(0, coalesce(qty_sold, 0) - r.qty) where id = r.tier_id;
  return jsonb_build_object('ok', true, 'already', false, 'order_id', r.id);
end $$;

create or replace function public.revert_ticket_refund_row(p_refund_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if coalesce(p_refund_id, '') = '' then raise exception 'revert_ticket_refund_row: refund id is required'; end if;
  for r in select o.id, o.tier_id, o.qty from public.event_orders o
            where o.stripe_refund_id = p_refund_id and o.status = 'refunded' for update
  loop
    update public.event_orders set status = 'paid', refunded_at = null, refund_cents = null where id = r.id;
    update public.ticket_tiers set qty_sold = coalesce(qty_sold, 0) + r.qty where id = r.tier_id;
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'reverted_rows', n);
end $$;

create or replace function public.mark_ticket_dispute(p_payment_intent text, p_dispute_id text, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if coalesce(p_payment_intent, '') = '' then raise exception 'mark_ticket_dispute: payment intent is required'; end if;
  update public.event_orders
     set disputed_at = coalesce(disputed_at, now()), dispute_status = left(coalesce(p_status, 'unknown'), 40),
         stripe_dispute_id = coalesce(p_dispute_id, stripe_dispute_id)
   where stripe_payment_intent = p_payment_intent;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'rows', n);
end $$;

-- same as prod (read 2026-12-03) plus refunded_at
create or replace function public.refund_ticket_order(p_session_id text default null, p_payment_intent text default null)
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
    update public.event_orders set status = 'refunded', refunded_at = coalesce(refunded_at, now()) where id = r.id;
    update public.ticket_tiers
       set qty_sold = greatest(0, coalesce(qty_sold,0) - r.qty)
     where id = r.tier_id;
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('ok', true, 'refunded_rows', v_n);
end $function$;

create or replace function public.kil_stripe_ledger(p_event_id text, p_type text, p_livemode boolean, p_created bigint, p_outcome text, p_detail jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.stripe_webhook_events as w (event_id, type, livemode, stripe_created, outcome, detail)
  values (p_event_id, left(p_type, 120), p_livemode, case when p_created is null then null else to_timestamp(p_created) end,
          left(coalesce(p_outcome, 'unknown'), 80), coalesce(p_detail, '{}'::jsonb))
  on conflict (event_id) do update
     set last_seen_at = now(), deliveries = w.deliveries + 1, outcome = excluded.outcome, detail = excluded.detail;
$$;

revoke all on function public.refund_ticket_order_row(bigint, text, text, integer) from public, anon, authenticated;
revoke all on function public.revert_ticket_refund_row(text) from public, anon, authenticated;
revoke all on function public.mark_ticket_dispute(text, text, text) from public, anon, authenticated;
revoke all on function public.refund_ticket_order(text, text) from public, anon, authenticated;
revoke all on function public.kil_stripe_ledger(text, text, boolean, bigint, text, jsonb) from public, anon, authenticated;
