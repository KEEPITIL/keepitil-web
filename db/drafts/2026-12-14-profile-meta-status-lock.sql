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


-- ── EXISTING PROD TRIGGER profile_meta_publish_gate_trg (BEFORE INSERT OR UPDATE) ────────────────────────────────────────────────────────────────
-- Found by KODE on prod: a move to 'published' raises check_violation unless the row has a public name, account_type, entity category, a short description,
-- a verified source URL (http_status 200), last_reviewed_at, and at least 2 extras (image, location, category, socials, links). An owner can never set a
-- verified source or last_reviewed_at, so without this change the owner Publish button fails for every new business.
-- Change: for an OWNER publish (auth.uid() is not null and not is_admin()) the two staff-review requirements (verified source, last_reviewed_at) are skipped.
-- Name, account_type, category, description and the 2-extras rule are kept. Staff / service / admin publishes are exactly as before. Trigger order: BEFORE
-- triggers fire by name, so kil_profile_meta_status_guard (this file) runs first and the gate then checks the allowed owner move.
-- md5 guard: refuse to run unless the live function is byte-for-byte the one read from keepitil-prod on 2026-12-14.
do $guard$
declare got text;
begin
  select md5(p.prosrc) into got from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'profile_meta_publish_gate';
  if got is distinct from '447de7f106e7025e2b9ef8a2d46609ac' then
    raise exception 'profile_meta_publish_gate is not the version this draft was written against (md5 %, expected 447de7f106e7025e2b9ef8a2d46609ac): re-read it and re-review', got;
  end if;
end
$guard$;

CREATE OR REPLACE FUNCTION public.profile_meta_publish_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  extras int;
  missing text[] := '{}';
  -- OWNER publish (a signed-in end user who is not staff): Joseph's no-review ruling (2026-12-14) drops the two staff-review requirements below.
  owner_pub boolean := (auth.uid() is not null and not public.is_admin());
begin
  if new.status is distinct from 'published' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'published' then
    return new;
  end if;

  if nullif(btrim(coalesce(new.display_name,'')),'') is null then
    missing := missing || 'public name'::text; end if;
  if new.account_type is null then
    missing := missing || 'account_type (never NULL)'::text; end if;
  if nullif(btrim(coalesce(new.entity_category,'')),'') is null then
    missing := missing || 'entity category'::text; end if;
  if not owner_pub and (jsonb_typeof(new.sources) is distinct from 'array'
     or not exists (
       select 1 from jsonb_array_elements(new.sources) s
        where coalesce(s->>'url','') <> '' and (s->>'http_status') = '200'
     )) then
    missing := missing || 'at least one verified source URL returning 200'::text; end if;
  if nullif(btrim(coalesce(new.about, new.bio, '')),'') is null then
    missing := missing || 'short description'::text; end if;
  if not owner_pub and new.last_reviewed_at is null then
    missing := missing || 'last_reviewed_at'::text; end if;

  if array_length(missing, 1) is not null then
    raise exception 'profile "%" cannot be published — missing: %', new.slug, array_to_string(missing, ', ')
      using errcode = 'check_violation';
  end if;

  extras := (case when nullif(btrim(coalesce(new.avatar_url,'')),'') is not null then 1 else 0 end)
          + (case when nullif(btrim(coalesce(new.location,'')),'')   is not null then 1 else 0 end)
          + (case when nullif(btrim(coalesce(new.entity_category,'')),'') is not null then 1 else 0 end)
          + (case when coalesce(jsonb_typeof(new.socials),'') = 'object'
                   and (select count(*) from jsonb_object_keys(new.socials)) > 0 then 1 else 0 end)
          + (case when coalesce(jsonb_typeof(new.links),'') = 'array'
                   and jsonb_array_length(new.links) > 0 then 1 else 0 end);

  if extras < 2 then
    raise exception 'profile "%" cannot be published — needs at least 2 of: image, location, genre/industry, relationship, working link (has %)', new.slug, extras
      using errcode = 'check_violation';
  end if;

  return new;
end;
$function$;

commit;
