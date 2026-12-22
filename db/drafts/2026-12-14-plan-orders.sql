-- plan_orders: KEEPITIL plan / service checkout rows (kil-plan-checkout). DRAFT: not applied.
-- Written only by the edge functions (service role). Owners read their own rows; admins read and update all. No direct client writes.
create table if not exists public.plan_orders (
  id bigint generated always as identity primary key,
  profile_slug text not null,
  owner_id uuid not null,
  item text not null,
  cents integer not null check (cents > 0),
  mode text not null check (mode in ('payment','subscription')),
  status text not null default 'pending' check (status in ('pending','paid','cancelled')),
  stripe_session_id text,
  created_at timestamptz not null default now()
);
create index if not exists plan_orders_profile_idx on public.plan_orders (profile_slug);
create unique index if not exists plan_orders_session_uq on public.plan_orders (stripe_session_id) where stripe_session_id is not null;
alter table public.plan_orders enable row level security;
drop policy if exists plan_orders_owner_read on public.plan_orders;
create policy plan_orders_owner_read on public.plan_orders for select to authenticated using (owner_id = auth.uid());
drop policy if exists plan_orders_admin_all on public.plan_orders;
create policy plan_orders_admin_all on public.plan_orders for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.plan_orders from anon, authenticated;
grant select on public.plan_orders to authenticated;
grant update, insert, delete on public.plan_orders to authenticated;   -- reachable only through plan_orders_admin_all (is_admin); owners have no write policy
