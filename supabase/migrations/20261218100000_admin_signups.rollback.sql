-- ROLLBACK for 20261218100000_admin_signups (DRAFT): removes the one read-only function. No data, table or policy was changed by the migration, so nothing else to undo.
begin;
drop function if exists public.kil_admin_signups(integer, text, integer);
commit;
