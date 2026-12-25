-- DRAFT, NOT APPLIED. Needed by kil-plan-checkout (client_request_id idempotency). Muse PASS + sha256 dump + rollback first; Joe applies/deploys.
-- A nullable id so old rows and webhook-created renewal rows (no request id) stay valid; unique per owner so a retry hits the same pending row.
alter table public.plan_orders add column if not exists client_request_id text;
alter table public.plan_orders drop constraint if exists plan_orders_client_request_id_chk;
alter table public.plan_orders add constraint plan_orders_client_request_id_chk check (client_request_id is null or client_request_id ~ '^[A-Za-z0-9_-]{16,64}$');
create unique index if not exists plan_orders_owner_request_uq on public.plan_orders (owner_id, client_request_id) where client_request_id is not null;
