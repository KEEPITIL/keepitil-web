-- PRECHECK for 20261205160000_event_listing_review.sql (read-only). Every row must say match = true before applying; otherwise prod moved since
-- 2026-12-05: stop and re-diff. The migration's own guard block re-checks the same things and refuses to run on a mismatch.
select 'events_public_read is status + show_on_explore' as check_name,
       (select qual from pg_policies where schemaname = 'public' and tablename = 'events' and policyname = 'events_public_read' and cmd = 'SELECT')
         = '((status = ''published''::text) AND (show_on_explore IS NOT FALSE))' as match
union all
select 'event_publish_fanout trigger fires on status only',
       (select pg_get_triggerdef(t.oid) from pg_trigger t where t.tgrelid = 'public.events'::regclass and t.tgname = 'event_publish_fanout')
         = 'CREATE TRIGGER event_publish_fanout AFTER INSERT OR UPDATE OF status ON public.events FOR EACH ROW EXECUTE FUNCTION trg_event_publish_fanout()'
union all
select 'trg_event_publish_fanout body', md5(prosrc) = 'dabfa67a3f349e23044f43a4471eef8b' from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure
union all
select 'get_agent_promo_events body', md5(prosrc) = 'd84bd7e076da293606422a51e3548c25' from pg_proc where oid = 'public.get_agent_promo_events()'::regprocedure
union all
select 'get_profile_events body', md5(prosrc) = '182b84b415acb2cf46afe2b309b59a06' from pg_proc where oid = 'public.get_profile_events(text)'::regprocedure
union all
select 'helpers present (is_admin, kil_err, kil_row_owned, kil_event_id_for_slug)',
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname in ('is_admin', 'kil_err', 'kil_row_owned', 'kil_event_id_for_slug')) = 4
union all
select 'no review columns yet', not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events'
         and column_name in ('listing_review', 'listing_note', 'listing_reviewed_at', 'listing_reviewed_by'))
union all
select 'no review functions yet', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
         and p.proname in ('events_listing_gate', 'kil_admin_listing_queue', 'kil_admin_review_listing', 'kil_my_listing_reviews', 'kil_request_listing_review'));
