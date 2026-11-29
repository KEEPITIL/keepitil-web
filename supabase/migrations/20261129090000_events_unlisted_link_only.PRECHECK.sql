-- PRECHECK for 20261129090000_events_unlisted_link_only.sql. READ-ONLY: SELECT statements only, no writes. Run on keepitil-prod before applying.
-- Every row must say OK. Any MISMATCH means prod changed since this draft was written: stop and tell KODE.
select 'events_public_read is status = published only' as check,
       case when (select qual from pg_policies where schemaname='public' and tablename='events' and policyname='events_public_read' and cmd='SELECT' and roles='{anon,authenticated}') = '(status = ''published''::text)' then 'OK' else 'MISMATCH' end as result
union all
select 'events has exactly these SELECT policies: events_owner_read, events_public_read',
       case when (select string_agg(policyname, ',' order by policyname) from pg_policies where schemaname='public' and tablename='events' and cmd in ('SELECT','ALL')) = 'events_owner_read,events_public_read' then 'OK' else 'MISMATCH' end
union all
select 'tiers_public_read reads events with status = published',
       case when (select qual from pg_policies where schemaname='public' and tablename='ticket_tiers' and policyname='tiers_public_read') like '%e.status = ''published''::text%' then 'OK' else 'MISMATCH' end
union all
select 'no other policy outside events/ticket_tiers/event_orders reads public.events',
       case when (select count(*) from pg_policies where schemaname='public' and tablename not in ('events','ticket_tiers','event_orders','event_participants') and (qual ilike '%events%' or with_check ilike '%events%')) = 0 then 'OK' else 'MISMATCH' end
union all
select 'my_email() exists exactly once',
       case when (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname='my_email') = 1 then 'OK' else 'MISMATCH' end
union all
select 'the three new functions do not exist yet',
       case when (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in ('get_public_event','kil_event_is_published','kil_ticket_holder_of')) = 0 then 'OK' else 'MISMATCH' end
union all
select 'events.id and event_orders.event_id are bigint',
       case when (select string_agg(data_type, ',') from information_schema.columns where table_schema='public' and ((table_name='events' and column_name='id') or (table_name='event_orders' and column_name='event_id'))) = 'bigint,bigint' then 'OK' else 'MISMATCH' end
union all
select 'published events that are unlisted right now (information; 0 expected)', (select count(*)::text from public.events where status='published' and show_on_explore is false)
order by 1;
