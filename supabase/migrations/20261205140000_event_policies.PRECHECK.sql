-- PRECHECK for 20261205140000_event_policies.sql (read-only). Every row must say match = true before applying; otherwise prod moved since 2026-12-05: stop and re-diff.
select 'events_apply_extras' as fn, md5(prosrc) = '9a7740d43b4d16f7ee369fa6f5eea9c7' as match from pg_proc where oid = 'public.events_apply_extras(bigint, jsonb)'::regprocedure
union all
select 'get_event_for_edit', md5(prosrc) = 'd90d8f00d7d0c54c131073fd35c574ad' from pg_proc where oid = 'public.get_event_for_edit(text)'::regprocedure
union all
select 'no get_event_policies yet', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'get_event_policies')
union all
select 'no policy columns yet', not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name in ('age_policy', 'refund_policy', 'online_url'));
