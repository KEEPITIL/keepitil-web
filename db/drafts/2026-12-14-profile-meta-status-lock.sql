-- DRAFT — NOT APPLIED. KODE applies (predump + rollback) after Joseph rules on instant publish.
-- Problem (read-only check of keepitil-prod, 2026-12-14): `authenticated` holds column INSERT/UPDATE on profile_meta.status and the two
-- owner RLS policies ("profile_meta owner update", "profile_meta_owner_update") have no column limit, so any profile owner can
-- PATCH their own row to status='published' through the REST API and skip review. (claim_profile creates rows as 'review' by column default.)
--
-- Fix (updated for Joseph's ruling, relayed by Muse 2026-12-14 13:31 PT: Free listings PUBLISH INSTANTLY, no staff-review gate):
-- BEFORE INSERT OR UPDATE trigger. An owner may switch THEIR OWN row ONLY between the owner states 'draft' / 'review' and 'published'
-- (owner Publish / Unpublish in Edit Profile). Any other status value is staff-only in BOTH directions: an owner cannot set it, and a row whose
-- CURRENT status is anything else (e.g. 'hidden', 'removed') cannot be changed by its owner at all, so a listing staff took down cannot be re-published.
-- Why a trigger and not REVOKE UPDATE (status):
--   * draft 2026-12-14-profile-meta-book-email-private.sql re-grants INSERT/UPDATE on every column except book_email to authenticated; a column REVOKE
--     would be silently undone if that draft applies after this one. The trigger is order-independent.
--   * a column REVOKE cannot express "only between these two values".
-- Who may set any status: callers with no end-user JWT (auth.uid() is null: service_role / edge functions, cron, the SQL editor, KODE's MCP applies)
-- and signed-in members of public.app_admins (public.is_admin()). Row ownership itself is still enforced by the existing RLS policies (profile_owners).
-- A disallowed change does NOT raise: it is ignored (UPDATE keeps the old value, INSERT becomes 'review'), so the existing owner save, which never sends status,
-- is unaffected. The page confirms the returned row and reports "Could not change your listing visibility" when the value did not move.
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

  -- owner states: draft / review / published. Staff-only: every other value, set or replaced.
  if tg_op = 'INSERT' then
    if new.status is null or new.status not in ('draft', 'review', 'published') then new.status := 'review'; end if;
  elsif new.status is distinct from old.status
        and (old.status is null or old.status not in ('draft', 'review', 'published')
             or new.status is null or new.status not in ('draft', 'review', 'published')) then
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
