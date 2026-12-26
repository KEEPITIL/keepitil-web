-- Rollback for 2026-12-27-plan-payment-holds.sql (DRAFT, NOT APPLIED). Deploy the PREVIOUS stripe-webhook first (the new one reads/writes this table; without it, every plan invoice.paid / checkout 500s).
-- Dump first: select * from public.plan_payment_holds order by created_at; record its sha256. Dropping it re-opens the refunded-before-paid grant for any payment listed there.
drop table if exists public.plan_payment_holds;
