-- Rollback for 2026-12-28-plan-payment-holds-event.sql (DRAFT, NOT APPLIED). Deploy the PREVIOUS stripe-webhook (#735 version, which does not write `event`) first.
-- Dump first: select ref, event from public.plan_payment_holds where event is not null; record its sha256.
alter table public.plan_payment_holds drop column if exists event;
