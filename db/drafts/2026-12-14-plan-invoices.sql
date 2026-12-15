-- Subscription renewals + General tier. DRAFT: not applied. Needs 2026-12-14-plan-orders.sql (applied).
alter table public.plan_orders add column if not exists stripe_invoice_id text;
create unique index if not exists plan_orders_invoice_uq on public.plan_orders (stripe_invoice_id) where stripe_invoice_id is not null;

alter table public.profile_meta add column if not exists plan_tier text not null default 'free';
alter table public.profile_meta add column if not exists plan_paid_until timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profile_meta_plan_tier_chk') then
    alter table public.profile_meta add constraint profile_meta_plan_tier_chk check (plan_tier in ('free','general'));
  end if;
end $$;

-- Owners may update their own profile_meta row (existing policy), so they must NOT be able to grant themselves General:
-- only the service role (the webhook) and admins can change these two columns; everyone else's attempt is silently reverted.
create or replace function public.profile_meta_plan_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon','authenticated') and not coalesce(public.is_admin(), false) then
    if tg_op = 'INSERT' then new.plan_tier := 'free'; new.plan_paid_until := null;
    else new.plan_tier := old.plan_tier; new.plan_paid_until := old.plan_paid_until; end if;
  end if;
  return new;
end $$;
drop trigger if exists profile_meta_plan_guard_trg on public.profile_meta;
create trigger profile_meta_plan_guard_trg before insert or update on public.profile_meta for each row execute function public.profile_meta_plan_guard();
