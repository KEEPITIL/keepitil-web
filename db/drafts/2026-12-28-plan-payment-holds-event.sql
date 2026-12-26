-- DRAFT, NOT APPLIED. Needs 2026-12-27-plan-payment-holds.sql (already applied). Apply BEFORE deploying the webhook that writes `event` (without the column the hold insert errors -> 500, fail closed).
-- The refund event that wrote a hold is stored with it, so a paid handler that finds a hold AFTER it granted can replay that exact refund through the normal full-refund path.
-- Additive: one nullable column; the previous webhook never writes or reads it.
alter table public.plan_payment_holds add column if not exists event jsonb;
-- Only the Supabase service role (the webhook) may touch holds. anon/authenticated were revoked in 2026-12-27; make that role's access explicit instead of relying on default privileges.
do $$
declare r text := 'service_' || 'role';
begin
  if exists (select 1 from pg_roles where rolname = r) then
    execute format('grant select, insert, update on public.plan_payment_holds to %I', r);
  end if;
end $$;
