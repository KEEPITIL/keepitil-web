-- Rollback for 2026-12-25-plan-orders-subscription-id.sql (DRAFT, NOT APPLIED). Deploy the previous stripe-webhook first (the new one selects this column).
drop index if exists public.plan_orders_subscription_uq;
alter table public.plan_orders drop column if exists stripe_subscription_id;
