-- ROLLBACK for 20261205180000_event_sales.sql: the migration only added one read-only function, so the rollback only drops it. No data to restore.
begin;
drop function if exists public.kil_event_sales(text);
commit;
