-- ROLLBACK RUNBOOK (run in this order; every step is Joe's / a deploy step, none is automatic):
--  1. PAUSE checkout: set the edge secret KIL_CHECKOUT_PAUSED=1 on kil-plan-checkout. The function then answers 503 before reading or writing anything; pages keep their request id and show Try again.
--  2. EXPORT the mapping so no order is orphaned: select id, owner_id, profile_slug, item, status, stripe_session_id, client_request_id, created_at from public.plan_orders
--     where client_request_id is not null order by id;   -- save the result, record its sha256 next to the dump.
--  3. REVERT the page JS (assets/js/kil-payments.js) to the pre-request-id version and deploy the site. Keep checkout PAUSED until pages cached with the new JS have expired (the 4 h asset cache): a page
--     with the new JS sends a request id and shows Try again on failure, and the OLD function IGNORES ids (it has no unique key), so a retry against it would create a second order and session.
--  4. Run 2026-12-25-plan-orders-request-id.rollback.sql, then deploy the PREVIOUS kil-plan-checkout (the new one inserts client_request_id and fails without the column).
--  5. UNPAUSE (remove KIL_CHECKOUT_PAUSED). With the old page and old function nothing retries, and a failure falls back to the email request, so the retry path cannot create duplicates.
--  Reconcile from the step-2 export: two pending rows with the same (owner_id, profile_slug, item) and different stripe_session_id are duplicates to cancel by hand; nothing here deletes data.
-- DRAFT, NOT APPLIED. Needed by kil-plan-checkout (client_request_id idempotency). Muse PASS + sha256 dump + rollback first; Joe applies/deploys.
-- A nullable id so old rows and webhook-created renewal rows (no request id) stay valid; unique per owner so a retry hits the same pending row.
alter table public.plan_orders add column if not exists client_request_id text;
alter table public.plan_orders drop constraint if exists plan_orders_client_request_id_chk;
alter table public.plan_orders add constraint plan_orders_client_request_id_chk check (client_request_id is null or client_request_id ~ '^[A-Za-z0-9_-]{16,64}$');
create unique index if not exists plan_orders_owner_request_uq on public.plan_orders (owner_id, client_request_id) where client_request_id is not null;
