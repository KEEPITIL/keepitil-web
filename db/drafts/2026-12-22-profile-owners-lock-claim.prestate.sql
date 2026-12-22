-- READ-ONLY pre-state for 2026-12-22-profile-owners-lock-claim.sql. Run on keepitil-prod before AND after; the row digest must not change.
select count(*) as owner_rows, md5(string_agg(profile_slug || ':' || owner_id::text, ',' order by profile_slug)) as digest from public.profile_owners;
select policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'profile_owners' order by policyname;
