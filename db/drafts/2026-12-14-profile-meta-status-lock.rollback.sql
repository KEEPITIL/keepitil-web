-- Rollback for 2026-12-14-profile-meta-status-lock.sql (restores owner-writable status).
begin;
drop trigger if exists kil_profile_meta_status_guard on public.profile_meta;
drop function if exists public.kil_profile_meta_status_guard();
commit;
