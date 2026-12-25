-- DRAFT, NOT APPLIED. Needed by stripe-webhook (renewals must match the order's own Stripe subscription). Muse PASS + sha256 dump + rollback first; Joe applies/deploys.
-- Nullable: one-time orders and orders paid before this column have none. A General order with no stripe_subscription_id receives NO renewals (needs_review) until it is backfilled
-- from Stripe (checkout session id -> subscription) by hand; nothing here backfills or grants anything.
alter table public.plan_orders add column if not exists stripe_subscription_id text;
create unique index if not exists plan_orders_subscription_uq on public.plan_orders (stripe_subscription_id) where stripe_subscription_id is not null;
