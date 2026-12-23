-- ROLLBACK for ADMIN_EVENTS_ARTICLES.DRAFT.sql. Removes only what that draft created; public.events and public.blog_articles are never dropped or rewritten here.
-- BEFORE running: keep the audit trail: \copy (select * from public.admin_content_audit order by id) to 'admin_content_audit.csv' csv header   (sha256 the file)
-- Edits, cancels and status changes the admin functions made stay as they are; undo them from the audit rows (before/after) if needed.
begin;
drop function if exists public.admin_set_article_status(text, text, text);
drop function if exists public.admin_edit_article(text, jsonb, text);
drop function if exists public.admin_get_article(text);
drop function if exists public.admin_list_articles(text, text, int, timestamptz, uuid);
drop function if exists public.admin_set_event_status(text, text, text, text);
drop function if exists public.admin_edit_event(text, jsonb, text);
drop function if exists public.admin_get_event(text);
drop function if exists public.admin_list_events(text, text, int, timestamptz, bigint);
drop table if exists public.admin_content_audit;
commit;
