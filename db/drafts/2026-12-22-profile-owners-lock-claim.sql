-- DRAFT, NOT APPLIED. Closes the "anyone can own any listing" hole on public.profile_owners (found 12-22 while planning Connect listings).
-- Apply only by KODE after a pre-state dump (run 2026-12-22-profile-owners-lock-claim.prestate.sql first and keep its output) and Muse PASS.
-- Problem (read-only check of keepitil-prod, 2026-12-22): authenticated holds
--   (1) INSERT policy "profile_owners claim"  with check (owner_id = auth.uid())  -> a signed-in user inserts (any slug, themselves) = owns ANY listing;
--   (2) UPDATE policy "profile_owners manage own"  using/with check (owner_id = auth.uid())  -> an owner updates THEIR row's profile_slug to any unowned slug = same takeover.
-- Both bypass claim_profile(), which is the only intended way to become an owner (SECURITY DEFINER, empty search_path, so it does not need these policies).
-- Client + edge-function grep (keepitil-web main 7e824205): profile_owners is only READ (select) by clients and edge functions; the one writer is claim_profile().
-- Fix: drop both policies. No grants change (RLS with no policy = no access). SELECT ("profile_owners read all", "profile_owners_read") and DELETE ("profile_owners delete own") are kept.
-- Existing rows are NOT touched (6 on prod; guard below). Rollback recreates both policies exactly.
begin;
drop policy if exists "profile_owners claim" on public.profile_owners;
drop policy if exists "profile_owners manage own" on public.profile_owners;
do $$ begin
  if (select count(*) from public.profile_owners) <> :EXPECTED then raise exception 'profile_owners row count changed (expected :EXPECTED)'; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profile_owners' and cmd in ('INSERT', 'UPDATE', 'ALL')) then raise exception 'a write policy is still present on profile_owners'; end if;
end $$;
commit;
