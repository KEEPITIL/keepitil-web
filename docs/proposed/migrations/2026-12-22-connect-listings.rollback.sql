-- ROLLBACK for 2026-12-22-connect-listings.sql (DRAFT, NOT APPLIED). Drops only what that file added; no existing data is touched.
-- listing_claims rows and created_via / connect_submissions.profile_slug values are LOST by this rollback: dump them first (sha256) if any exist.
begin;
drop view if exists public.connect_listings;
drop function if exists public.create_listing_from_submission(bigint, text, text);
drop function if exists public.approve_listing_claim(bigint);
drop table if exists public.listing_claims;
alter table public.connect_submissions drop column if exists profile_slug;
alter table public.profile_meta drop constraint if exists profile_meta_created_via_chk;
alter table public.profile_meta drop column if exists created_via;
-- a submission set to status 'listed' by create_listing_from_submission goes back to 'new' only if you ran it: update public.connect_submissions set status = 'new' where status = 'listed';
commit;
