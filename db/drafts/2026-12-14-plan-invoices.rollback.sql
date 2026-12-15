drop trigger if exists profile_meta_plan_guard_trg on public.profile_meta;
drop function if exists public.profile_meta_plan_guard();
alter table public.profile_meta drop constraint if exists profile_meta_plan_tier_chk;
alter table public.profile_meta drop column if exists plan_paid_until;
alter table public.profile_meta drop column if exists plan_tier;
drop index if exists public.plan_orders_invoice_uq;
alter table public.plan_orders drop column if exists stripe_invoice_id;
