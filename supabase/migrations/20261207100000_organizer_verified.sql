-- DRAFT: NOT APPLIED. Needs Muse PASS, a sha256-verified dump, and the PRECHECK beside it (20261207100000_organizer_verified.PRECHECK.sql, read-only,
-- every row true). Rollback beside it (20261207100000_organizer_verified.rollback.sql). KODE applies. Adds ONE read function; changes no existing table,
-- policy, function or row. get_event_view keeps its return type (the KEEPITIL app and the prerender read it).
--
-- VERIFIED-ORGANIZER BADGE (keepitil-web-remaining.md R7; Joe's finish plan: "organizer public page + verification badge").
--   get_organizer_verified(p_handle) -> boolean   true when the member behind a handle has finished Stripe payouts onboarding:
--     app_users.payouts_enabled is true AND app_users.stripe_account_id is set. Both columns are written only by the Stripe Connect webhook
--     (service_role): trigger kil_block_payout_columns refuses any change by anon/authenticated, and mark_payouts_enabled() is service_role only.
--     So a member cannot make themselves "verified".
--   Which member: a profile slug that is in profile_owners belongs to THAT owner only (so nobody can borrow a profile's slug as their app handle and
--   lend it their badge); any other handle is matched to app_users.handle (case-insensitive, unique index app_users_handle_lower), which is what
--   events.owner_handle holds. Unknown, empty or null handle -> false.
--   It answers one boolean and nothing else: no account id, no payout state detail, no user id. anon + authenticated may call it (public pages).
begin;

create or replace function public.get_organizer_verified(p_handle text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    case
      when exists (select 1 from public.profile_owners po where po.profile_slug = p_handle)
        then (select coalesce(u.payouts_enabled, false) and u.stripe_account_id is not null
                from public.profile_owners po join public.app_users u on u.id = po.owner_id
               where po.profile_slug = p_handle)
      else (select coalesce(u.payouts_enabled, false) and u.stripe_account_id is not null
              from public.app_users u
             where nullif(btrim(p_handle), '') is not null and lower(u.handle) = lower(btrim(p_handle)))
    end, false);
$function$;

revoke all on function public.get_organizer_verified(text) from public;
grant execute on function public.get_organizer_verified(text) to anon, authenticated, service_role;

commit;
