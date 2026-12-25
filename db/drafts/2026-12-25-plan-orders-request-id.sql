-- ROLLBACK RUNBOOK. Every step is Joe's / a deploy step; none is automatic. Prod plan_orders had 0 rows when read (KODE, 12-25 14:50 PT), so no backfill or reconciliation is needed today.
-- PRIMARY ROLLBACK IS LOGICAL (non-destructive). Keep the column, the check and the unique index: they are additive and nullable, so the old and the new function, the webhook and every old row all work with them.
--  1. PAUSE the NEW function: set the edge secret KIL_CHECKOUT_PAUSED=1 on kil-plan-checkout. It answers 503 before reading or writing anything; a page keeps its request id and shows Try again.
--     Only the NEW function honours this flag: the PREVIOUS function ignores it AND ignores request ids, so never redeploy the previous function while a page with the new JS can still reach it.
--  2. Revert the page JS (assets/js/kil-payments.js) only if needed. It is optional: with the function paused, a stale tab or cached page just shows Try again (same id, no new order), so nothing
--     depends on the 4 h asset cache expiring and a tab left open for days is harmless.
--  3. Fix forward, then UNPAUSE (remove KIL_CHECKOUT_PAUSED). Orders and their client_request_id stay intact the whole time.
-- LAST RESORT ONLY: 2026-12-25-plan-orders-request-id.rollback.sql (DESTRUCTIVE: drops client_request_id and its unique index). Caveats: it throws away the id<->order mapping (export it first:
--  select id, owner_id, profile_slug, item, status, stripe_session_id, client_request_id, created_at from public.plan_orders where client_request_id is not null order by id; and record its sha256);
--  the NEW function fails without the column, so it needs the PREVIOUS function deployed with it; the previous function has no idempotency, so any page still running the new JS (stale tabs outlive the cache)
--  can retry against it and create a second order and session. Do it only with checkout paused (step 1) until the page revert (step 2) is live AND no stale tab can matter; then reconcile duplicate pending
--  rows (same owner_id, profile_slug, item, different stripe_session_id) by hand. Nothing here deletes data other than that column.
-- DRAFT, NOT APPLIED. Needed by kil-plan-checkout (client_request_id idempotency). Muse PASS + sha256 dump + rollback first; Joe applies/deploys.
-- A nullable id so old rows and webhook-created renewal rows (no request id) stay valid; unique per owner so a retry hits the same pending row.
alter table public.plan_orders add column if not exists client_request_id text;
alter table public.plan_orders drop constraint if exists plan_orders_client_request_id_chk;
alter table public.plan_orders add constraint plan_orders_client_request_id_chk check (client_request_id is null or client_request_id ~ '^[A-Za-z0-9_-]{16,64}$');
create unique index if not exists plan_orders_owner_request_uq on public.plan_orders (owner_id, client_request_id) where client_request_id is not null;
