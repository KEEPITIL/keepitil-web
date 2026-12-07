-- PRECHECK for 20261207100000_organizer_verified (DRAFT). READ-ONLY. Run on keepitil-prod right before applying: every row must be match = true.
select 'get_organizer_verified absent' as check_name, not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname = 'get_organizer_verified') as match
union all
select 'app_users(id uuid, handle text, payouts_enabled boolean, stripe_account_id text)', (select count(*) from information_schema.columns
  where table_schema = 'public' and table_name = 'app_users' and ((column_name = 'id' and data_type = 'uuid') or (column_name = 'handle' and data_type = 'text')
  or (column_name = 'payouts_enabled' and data_type = 'boolean') or (column_name = 'stripe_account_id' and data_type = 'text'))) = 4
union all
select 'profile_owners(profile_slug pk, owner_id uuid)', (select count(*) from information_schema.columns where table_schema = 'public'
  and table_name = 'profile_owners' and ((column_name = 'profile_slug' and data_type = 'text') or (column_name = 'owner_id' and data_type = 'uuid'))) = 2
  and exists (select 1 from pg_constraint where conrelid = 'public.profile_owners'::regclass and contype = 'p')
union all
select 'handle unique case-insensitive (app_users_handle_lower)', exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'app_users'
  and indexname = 'app_users_handle_lower' and indexdef ilike '%unique%lower(handle)%')
union all
select 'payout columns guarded: kil_block_payout_columns body (2026-12-07 md5)', exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname = 'kil_block_payout_columns' and md5(pg_get_functiondef(p.oid)) = 'a00e9565a63974b78f485e5d2e038e29')
union all
select 'payout guard trigger enabled on app_users', exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'public.app_users'::regclass
  and p.proname = 'kil_block_payout_columns' and t.tgenabled <> 'D' and not t.tgisinternal)
union all
select 'mark_payouts_enabled not callable by anon or authenticated', not has_function_privilege('authenticated', 'public.mark_payouts_enabled()', 'execute')
  and not has_function_privilege('anon', 'public.mark_payouts_enabled()', 'execute');
