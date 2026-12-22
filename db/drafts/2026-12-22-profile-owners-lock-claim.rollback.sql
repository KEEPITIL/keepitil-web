-- ROLLBACK for 2026-12-22-profile-owners-lock-claim.sql (DRAFT, NOT APPLIED). Recreates the two policies exactly as they were on prod on 2026-12-22.
-- NOTE: rolling back RE-OPENS the takeover hole; use only to restore the pre-state.
begin;
drop policy if exists "profile_owners claim" on public.profile_owners;
create policy "profile_owners claim" on public.profile_owners as permissive for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists "profile_owners manage own" on public.profile_owners;
create policy "profile_owners manage own" on public.profile_owners as permissive for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
commit;
