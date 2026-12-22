-- PRECHECK for 20261205120000_attendee_email.sql (read-only). Every row must say match = true before applying; otherwise prod moved since 2026-12-05.
-- Values read on keepitil-prod 2026-12-05 by NEXUSMAC (read-only). Nothing here writes.
select 'no organizer_email_sends / organizer_email_optouts tables yet' as check_name,
       not exists (select 1 from information_schema.tables where table_schema = 'public'
                     and table_name in ('organizer_email_sends', 'organizer_email_optouts')) as match
union all
select 'none of the five new functions exist yet',
       not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                     and p.proname in ('kil_attendee_email_list', 'kil_attendee_email_count', 'kil_attendee_email_prepare',
                                       'kil_attendee_email_finish', 'kil_email_optout'))
union all
select 'kil_err(text,text) -> jsonb, body unchanged (md5 9074081c…3184)',
       (select md5(p.prosrc) = '9074081c45767c44be39dbcfdd7f3184' and pg_get_function_result(p.oid) = 'jsonb'
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'kil_err' and pg_get_function_identity_arguments(p.oid) = 'p_code text, p_message text')
union all
select 'kil_event_id_for_slug(text) -> bigint, body unchanged (md5 bec8f4d3…f7f9)',
       (select md5(p.prosrc) = 'bec8f4d31f7433a0cf84d8a4f13af7f9' and pg_get_function_result(p.oid) = 'bigint'
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'kil_event_id_for_slug' and pg_get_function_identity_arguments(p.oid) = 'p_slug text')
union all
select 'kil_row_owned(bigint) -> boolean, body unchanged (md5 c6f44858…dbe7)',
       (select md5(p.prosrc) = 'c6f44858e4476d845591048dd174dbe7' and pg_get_function_result(p.oid) = 'boolean'
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'kil_row_owned' and pg_get_function_identity_arguments(p.oid) = 'p_id bigint')
union all
select 'the 10 columns read exist with the expected types',
       (select count(*) from information_schema.columns where table_schema = 'public' and (
           (table_name = 'events' and ((column_name = 'id' and data_type = 'bigint') or (column_name in ('owner_handle', 'title', 'tz') and data_type = 'text')
                                       or (column_name = 'starts_at' and data_type = 'timestamp with time zone')))
        or (table_name = 'event_orders' and ((column_name = 'event_id' and data_type = 'bigint') or (column_name in ('buyer_email', 'status') and data_type = 'text')))
        or (table_name = 'event_registrations' and ((column_name = 'event_id' and data_type = 'bigint') or (column_name = 'buyer_email' and data_type = 'text'))))) = 10
union all
select 'event_orders status values are pending/paid/checked_in/refunded/cancelled',
       (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = 'public.event_orders'::regclass and c.conname = 'event_orders_status_check')
         = 'CHECK ((status = ANY (ARRAY[''pending''::text, ''paid''::text, ''checked_in''::text, ''refunded''::text, ''cancelled''::text])))'
union all
-- The recipient list (like kil_event_guestlist) reads status = 'paid'. Check-in sets checked_in_at and keeps status 'paid'.
-- If anything ever moves orders to status 'checked_in', those buyers would drop out of the list: re-review before applying.
select 'no order uses status checked_in (check-in keeps status paid)',
       not exists (select 1 from public.event_orders where status = 'checked_in')
union all
select 'gen_random_uuid() is available for the new table ids',
       exists (select 1 from pg_proc where proname = 'gen_random_uuid');
