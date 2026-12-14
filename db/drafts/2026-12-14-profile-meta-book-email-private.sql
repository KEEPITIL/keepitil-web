-- DRAFT — NOT APPLIED. KODE applies (dump + rollback). Apply ONLY AFTER the page code that stops using select('*') on profile_meta is live.
-- Problem: profile_meta has a public SELECT policy (true) and table-wide SELECT grants, so every profile's book_email (often a real
-- person's address) is readable by anon through the REST API. Fix: column-level SELECT. anon/authenticated lose book_email only;
-- the owner reads it back through my_profile_book_email(); the profile-inquiry and attendee-email functions use the service role (unchanged).
-- NOTE: after this, any NEW column added to profile_meta needs `grant select (col) on public.profile_meta to anon, authenticated`.
begin;

create or replace function public.my_profile_book_email(p_slug text) returns text
language sql stable security definer set search_path = '' as $$
  select m.book_email from public.profile_meta m
   where m.slug = p_slug and exists (select 1 from public.profile_owners o where o.profile_slug = m.slug and o.owner_id = auth.uid()) $$;
revoke all on function public.my_profile_book_email(text) from public, anon;
grant execute on function public.my_profile_book_email(text) to authenticated;

do $$
declare cols text;
begin
  select string_agg(format('%I', column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns where table_schema = 'public' and table_name = 'profile_meta' and column_name <> 'book_email';
  if cols is null then raise exception 'profile_meta not found'; end if;
  execute 'revoke select on public.profile_meta from anon, authenticated';
  execute format('grant select (%s) on public.profile_meta to anon, authenticated', cols);
end $$;
-- insert/update privileges are untouched: owners still save book_email through the existing UPDATE/INSERT policies.
commit;
