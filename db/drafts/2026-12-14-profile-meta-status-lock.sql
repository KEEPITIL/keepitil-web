-- DRAFT — NOT APPLIED. KODE applies (predump + rollback) after Joseph rules on instant publish.
-- Problem (read-only check of keepitil-prod, 2026-12-14): `authenticated` holds column INSERT/UPDATE on profile_meta.status and the two
-- owner RLS policies ("profile_meta owner update", "profile_meta_owner_update") have no column limit, so any profile owner can
-- PATCH their own row to status='published' through the REST API and skip review. (claim_profile creates rows as 'review' by column default.)
--
-- Fix: BEFORE INSERT OR UPDATE trigger. Why a trigger and not REVOKE UPDATE (status):
--   * draft 2026-12-14-profile-meta-book-email-private.sql re-grants INSERT/UPDATE on every column except book_email to authenticated; a column REVOKE
--     would be silently undone if that draft applies after this one. The trigger is order-independent.
--   * a column REVOKE does not stop an INSERT that carries status='published' (an owner with a profile_owners row but no profile_meta row).
--   * a Free-listing exception becomes one condition in this function (see FREE-LISTING HOOK) instead of a grant change.
-- Who may still set status: any caller with no end-user JWT (auth.uid() is null: service_role / edge functions, cron, the SQL editor, KODE's MCP applies) and
-- signed-in members of public.app_admins (public.is_admin()). Everyone else: INSERT is forced to 'review', UPDATE keeps the old value. It does NOT raise,
-- so the existing owner save (`profile_meta` upsert, which never sends status) and any stray client that sends status keep working; the value is just ignored.
-- Nothing else on the table changes (no grants, no policies, no columns).
begin;

create or replace function public.kil_profile_meta_status_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- staff / service paths: no JWT user, or an admin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  -- FREE-LISTING HOOK (only if Joseph rules Free listings publish instantly): allow the owner's own transition review -> published here, e.g.
  --   if tg_op = 'UPDATE' and old.status = 'review' and new.status = 'published' and <free-tier test> then return new; end if;
  -- Left out on purpose: publishing stays staff-only until that ruling.

  if tg_op = 'INSERT' then
    new.status := 'review';
  else
    new.status := old.status;
  end if;
  return new;
end
$$;
revoke all on function public.kil_profile_meta_status_guard() from public, anon, authenticated;

drop trigger if exists kil_profile_meta_status_guard on public.profile_meta;
create trigger kil_profile_meta_status_guard
  before insert or update on public.profile_meta
  for each row execute function public.kil_profile_meta_status_guard();

commit;
