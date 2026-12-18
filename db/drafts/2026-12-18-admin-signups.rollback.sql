-- Rollback for 2026-12-18-admin-signups.sql. Safe to run any time: nothing else depends on these two functions.
begin;
drop function if exists public.get_kil_signups_admin(int);
drop function if exists public.admin_set_listing_status(text, text);
commit;
