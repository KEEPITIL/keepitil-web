-- ROLLBACK for 2026-12-14-profile-meta-book-email-private.sql: restores table-wide SELECT for anon/authenticated (Supabase default) and drops the owner RPC.
begin;
grant select on public.profile_meta to anon, authenticated;
grant insert, update, delete on public.profile_meta to anon;
grant insert, update on public.profile_meta to authenticated;
drop function if exists public.get_my_profile_contact(text);
drop function if exists public.set_my_profile_contact(text, text);
do $$ begin if not exists (select 1 from pg_policies where schemaname='public' and tablename='profile_meta' and policyname='profile_meta read all') then execute 'create policy "profile_meta read all" on public.profile_meta for select using (true)'; end if; end $$;
drop function if exists public.my_profile_book_email(text);
commit;
