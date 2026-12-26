-- DRAFT, NOT APPLIED. Needed by stripe-webhook (refund-before-paid hold). Muse PASS + sha256 dump + rollback first; KODE applies.
-- A refund / lost dispute that reaches a payment the webhook has NOT yet recorded as paid (renewal refunded before its invoice.paid, or a pending initial order refunded before
-- checkout.session.completed) goes to needs_review. The identity of that exact payment (invoice id, payment_intent id, charge id, checkout session id) is written here BEFORE the event
-- is acknowledged. invoice.paid and checkout completion look it up and, for a held payment, grant NOTHING (needs_review 'refunded_before_paid', still HTTP 200).
-- Additive, new table only: nothing existing changes, a previous webhook ignores it. Service role only (RLS on, no policies, no grants to anon/authenticated).
create table if not exists public.plan_payment_holds (
  ref        text primary key,                 -- in_... | pi_... | ch_... | cs_...
  order_id   bigint,                           -- the plan_orders row the refund pointed at, when known
  reason     text not null,
  created_at timestamptz not null default now()
);
alter table public.plan_payment_holds enable row level security;
revoke all on public.plan_payment_holds from anon, authenticated;
