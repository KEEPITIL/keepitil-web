-- DRAFT — NOT APPLIED. KODE applies (predump + rollback); the author applies nothing.
-- KEEPITIL admin Signups page (dashboard.html, tab "Signups"). Two team-only functions, no table or column changes.
--   get_kil_signups_admin(p_limit)            one row per auth account: sign-up time, verified?, listing (slug/status/plan), newest first
--   admin_set_listing_status(p_slug,p_status) hide / restore a listing (staff status move; the status guard trigger lets admins through)
-- Both gate on public.is_admin() (same gate as get_admins). Read access to auth.users stays inside the SECURITY DEFINER function;
-- nothing is granted to anon. Email is returned only to admins. No payment data is read except plan_tier / plan_paid_until.
-- Apply order: this file only. Rollback: 2026-12-18-admin-signups.rollback.sql (drops both functions).
begin;

create or replace function public.get_kil_signups_admin(p_limit int default 300)
returns table (
  owner_id uuid, email text, email_confirmed_at timestamptz, signed_up_at timestamptz,
  slug text, display_name text, handle text, account_type text, entity_category text,
  status text, plan_tier text, plan_paid_until timestamptz, updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text, u.email_confirmed_at, u.created_at,
         m.slug, m.display_name, m.handle, m.account_type, m.entity_category,
         m.status, m.plan_tier, m.plan_paid_until, m.updated_at
  from auth.users u
  left join public.profile_owners o on o.owner_id = u.id
  left join public.profile_meta m on m.slug = o.profile_slug
  where public.is_admin()
  order by u.created_at desc
  limit greatest(1, least(coalesce(p_limit, 300), 1000));
$$;
revoke all on function public.get_kil_signups_admin(int) from public, anon;
grant execute on function public.get_kil_signups_admin(int) to authenticated;

create or replace function public.admin_set_listing_status(p_slug text, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'not allowed'); end if;
  if p_status is null or p_status not in ('published', 'hidden') then
    return jsonb_build_object('ok', false, 'error', 'status must be published or hidden');
  end if;
  update public.profile_meta set status = p_status where slug = p_slug;
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('ok', false, 'error', 'no such listing'); end if;
  return jsonb_build_object('ok', true, 'slug', p_slug, 'status', p_status);
end
$$;
revoke all on function public.admin_set_listing_status(text, text) from public, anon;
grant execute on function public.admin_set_listing_status(text, text) to authenticated;

commit;
