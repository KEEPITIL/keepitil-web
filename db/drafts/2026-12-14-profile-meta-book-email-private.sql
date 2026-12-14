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
-- anon never writes profile_meta (RLS already blocks it; remove the grants as defence in depth). Signed-in owners keep INSERT/UPDATE on every column EXCEPT
-- book_email, which is written only through set_my_profile_contact(); a page save that omits it can therefore never blank it.
do $$
declare cols text;
begin
  select string_agg(format('%I', column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns where table_schema = 'public' and table_name = 'profile_meta' and column_name <> 'book_email';
  execute 'revoke insert, update, delete on public.profile_meta from anon';
  execute 'revoke insert, update on public.profile_meta from authenticated';
  execute format('grant insert (%s), update (%s) on public.profile_meta to authenticated', cols, cols);
end $$;

create or replace function public.get_my_profile_contact(p_slug text) returns text
language sql stable security definer set search_path = '' as $$ select public.my_profile_book_email(p_slug) $$;
revoke all on function public.get_my_profile_contact(text) from public, anon;
grant execute on function public.get_my_profile_contact(text) to authenticated;

create or replace function public.set_my_profile_contact(p_slug text, p_book_email text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare v text := nullif(btrim(coalesce(p_book_email, '')), '');
begin
  if v is not null and (char_length(v) > 254 or v !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'enter a valid email' using errcode = '22023'; end if;
  if not exists (select 1 from public.profile_owners o where o.profile_slug = p_slug and o.owner_id = auth.uid()) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.profile_meta set book_email = v where slug = p_slug;
  return found;
end $$;
revoke all on function public.set_my_profile_contact(text, text) from public, anon;
grant execute on function public.set_my_profile_contact(text, text) to authenticated;

-- duplicate public-read policy (identical to profile_meta_read): drop one
drop policy if exists "profile_meta read all" on public.profile_meta;
-- CHECK BEFORE APPLYING: export_my_data reads book_email; it must be SECURITY DEFINER (or it will lose the column for the user).
commit;
