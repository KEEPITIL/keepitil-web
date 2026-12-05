-- ROLLBACK for 20261205200000_event_reports (DRAFT). Removes exactly what it added: three functions and the event_reports table (with any reports
-- filed since). Nothing else existed before it, so nothing needs restoring. Dump public.event_reports first if the reports should be kept.
begin;
drop function if exists public.kil_admin_handle_event_report(bigint, text);
drop function if exists public.kil_admin_event_reports(text);
drop function if exists public.kil_report_event(text, text, text);
drop table if exists public.event_reports;
commit;
