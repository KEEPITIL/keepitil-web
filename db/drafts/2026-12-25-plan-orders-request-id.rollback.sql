-- Rollback for 2026-12-25-plan-orders-request-id.sql (DRAFT, NOT APPLIED). Deploy the old edge function first, or it will fail on the missing column.
drop index if exists public.plan_orders_owner_request_uq;
alter table public.plan_orders drop constraint if exists plan_orders_client_request_id_chk;
alter table public.plan_orders drop column if exists client_request_id;
