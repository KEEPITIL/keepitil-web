-- PRECHECK for 20261205180000_event_sales.sql (read-only). Every row must say match = true before applying; otherwise prod moved since 2026-12-05.
select 'no kil_event_sales yet' as check_name,
       not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'kil_event_sales') as match
union all
select 'event_orders has the 13 columns read', (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'event_orders'
         and column_name in ('event_id', 'tier_id', 'buyer_email', 'buyer_handle', 'qty', 'status', 'amount_cents', 'created_at', 'stripe_session_id',
                             'application_fee_cents', 'checked_in_at', 'refunded_at', 'refund_cents')) = 13
union all
select 'event_orders status values are pending/paid/checked_in/refunded/cancelled',
       (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = 'public.event_orders'::regclass and c.conname = 'event_orders_status_check')
         = 'CHECK ((status = ANY (ARRAY[''pending''::text, ''paid''::text, ''checked_in''::text, ''refunded''::text, ''cancelled''::text])))'
union all
select 'funnel sources present (event_link_hits, saved_events, event_registrations)',
       (select count(*) from information_schema.tables where table_schema = 'public' and table_name in ('event_link_hits', 'saved_events', 'event_registrations')) = 3
union all
select 'owner helpers present (kil_row_owned, kil_event_id_for_slug)',
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('kil_row_owned', 'kil_event_id_for_slug')) = 2;
