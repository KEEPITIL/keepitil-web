-- ROLLBACK for ADMIN_CONNECT_profiles.DRAFT.sql. Removes only what that draft created; public.profile_meta and public.venues are never dropped or rewritten here.
-- BEFORE running: keep the audit trail: \copy (select * from public.admin_connect_audit order by id) to 'admin_connect_audit.csv' csv header   (sha256 the file)
-- Edits and status changes the admin functions made stay as they are; undo them from the audit rows (before/after) if needed.
begin;
drop function if exists public.admin_get_venue(text);
drop function if exists public.admin_get_profile(text);
drop function if exists public.admin_edit_venue(text, jsonb, text);
drop function if exists public.admin_set_venue_status(text, text, text);
drop function if exists public.admin_list_venues(text, text, int, timestamptz, text);
drop function if exists public.admin_edit_profile(text, jsonb, text);
drop function if exists public.admin_set_profile_status(text, text, text);
drop function if exists public.admin_list_profiles(text, text, int, timestamptz, text);
drop table if exists public.admin_connect_audit;
commit;
