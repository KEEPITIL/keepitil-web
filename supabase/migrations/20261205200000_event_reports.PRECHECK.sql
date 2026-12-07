-- PRECHECK for 20261205200000_event_reports (DRAFT). READ-ONLY. Run on keepitil-prod right before applying: every row must be match = true.
select 'event_reports table absent' as check_name, to_regclass('public.event_reports') is null as match
union all
select 'report functions absent', not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('kil_report_event', 'kil_admin_event_reports', 'kil_admin_handle_event_report'))
union all
select 'is_admin() = app_admins lookup', exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'is_admin'
  and pg_get_function_identity_arguments(p.oid) = '' and p.prosecdef and md5(p.prosrc) = '940c7f70c6924471f7376d36cd24c90b')
union all
select 'kil_err(p_code, p_message) present', exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'kil_err'
  and pg_get_function_identity_arguments(p.oid) = 'p_code text, p_message text')
union all
select 'kil_caller_handle() present', exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'kil_caller_handle'
  and pg_get_function_identity_arguments(p.oid) = '')
union all
select 'events.id bigint, slug/title/status not null', (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'events'
  and ((column_name = 'id' and data_type = 'bigint') or (column_name in ('slug', 'title', 'status') and data_type = 'text' and is_nullable = 'NO'))) = 4
union all
select 'app_users(id, handle) present', (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'app_users'
  and column_name in ('id', 'handle')) = 2;
