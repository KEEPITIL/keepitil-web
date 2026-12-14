-- ROLLBACK for 2026-12-14-profile-meta-book-email-private.sql: restores table-wide SELECT for anon/authenticated (Supabase default) and drops the owner RPC.
begin;
grant select on public.profile_meta to anon, authenticated;
drop function if exists public.my_profile_book_email(text);
commit;
