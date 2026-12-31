-- Rollback of 20261231150000_rsvp_referrals. Drops invite codes, who-invited-whom and rewards; RSVPs stay.
begin;
drop function if exists public.kil_ref_host(text, text, int, boolean);
drop function if exists public.kil_ref_claim(text, text, text);
drop function if exists public.kil_ref_mine(text, text);
drop function if exists public.kil_ref_count(text);
drop table if exists public.event_referrals;
drop table if exists public.event_referral_codes;
drop table if exists public.event_referral_rewards;
commit;
