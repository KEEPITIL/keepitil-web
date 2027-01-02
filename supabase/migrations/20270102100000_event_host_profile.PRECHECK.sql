-- read-only. Apply 20270102090000 first. Expect: host_column = 0, new_functions = 0, and profile_events_def equal to the body in the rollback file.
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'host_slug') as host_column,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('kil_my_hosts', 'kil_set_event_host')) as new_functions,
       pg_get_functiondef('public.get_profile_events(text)'::regprocedure) as profile_events_def;
