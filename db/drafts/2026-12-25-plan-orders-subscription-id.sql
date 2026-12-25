-- ROLLBACK RUNBOOK. Prod plan_orders had 0 rows when read (KODE, 12-25 14:50 PT), so there is nothing to backfill today and no existing order is left without a subscription id.
-- PRIMARY ROLLBACK IS LOGICAL (non-destructive): keep the column and its unique index (additive and nullable: harmless to the previous webhook, to checkout and to every old row). If the new webhook must go,
--  redeploy the PREVIOUS stripe-webhook (it ignores this column) and leave the SQL as it is. Refused renewals are written to the webhook ledger as needs_review and can be replayed from Stripe after the fix;
--  there is deliberately no pause flag here: payments must keep being recorded.
-- LAST RESORT ONLY: 2026-12-25-plan-orders-subscription-id.rollback.sql (DESTRUCTIVE: drops stripe_subscription_id and its index). Caveats: it throws away the recorded order<->subscription links (export them first:
--  select id, owner_id, profile_slug, item, stripe_session_id, stripe_subscription_id from public.plan_orders where stripe_subscription_id is not null order by id; and record its sha256), the new webhook selects the
--  column and fails without it (deploy the PREVIOUS webhook first), and any General order created after this column existed must be re-linked by hand from Stripe (checkout session -> subscription) before a
--  future renewal can match it again.
-- DRAFT, NOT APPLIED. Needed by stripe-webhook (renewals must match the order's own Stripe subscription). Muse PASS + sha256 dump + rollback first; Joe applies/deploys.
-- Nullable: one-time orders and orders paid before this column have none. A General order with no stripe_subscription_id receives NO renewals (needs_review) until it is backfilled
-- from Stripe (checkout session id -> subscription) by hand; nothing here backfills or grants anything.
alter table public.plan_orders add column if not exists stripe_subscription_id text;
create unique index if not exists plan_orders_subscription_uq on public.plan_orders (stripe_subscription_id) where stripe_subscription_id is not null;
