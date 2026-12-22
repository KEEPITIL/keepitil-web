-- DRAFT: NOT APPLIED. KODE applies to keepitil-prod after a fresh backup. Rollback: 20261202160000_cannabis_guard.rollback.sql
--
-- CANNABIS GUARD (Joe's standing rule: cannabis events never on KEEPITIL/Stripe; they belong on Find My Weed).
-- Until now the rule was page copy only. This makes the SERVER refuse.
--   * kil_cannabis_text(text): pure, immutable. True when the text names cannabis (word-boundary, case-insensitive; list below, reviewed by Muse in the PR).
--   * Trigger kil_cannabis_guard on public.events (BEFORE INSERT OR UPDATE): for a host-created row (source organizer/community, or submitted_by set) it RAISES with a
--     friendly message pointing to findmyweedapp.com when title / tagline / description / venue / genres name cannabis. Insert, or an update that changes one of those
--     columns or newly moves the row to 'published' (hiding, cancelling or archiving a row is never blocked). Never a silent drop; the create/edit form already shows the exception text. Admins (is_admin()) are exempt.
--   * Trigger kil_cannabis_tier_guard on public.ticket_tiers (name, description) for host-created events, same message.
--   Imported rows (seatgeek / ra / official) are NOT touched: the guard only judges what a host types.
--   Existing rows: PRECHECK (read-only, run before applying): 0 of 36 host-created events match.
-- KEYWORDS (whole words, any case):
--   cannabis, cannabinoid(s), marijuana, marihuana, weed(s), thc, ganja, kush, dispensary/dispensaries, pre-roll(s)/preroll(s), bong(s), "mary jane", "420 friendly",
--   "4/20", "four twenty", "smoke session", "dab rig/bar", "high times", and "420" followed by party / session / event / fest / festival / cup / day / vibes / meetup.
--   NOT blocked on purpose: CBD, hemp, "stoner rock", plain "420" (street numbers), "joint", "edibles".
begin;
create or replace function public.kil_cannabis_text(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p, '') ~* '\m(cannabis|cannabinoids?|marijuana|marihuana|weeds?|thc|ganja|kush|dispensar(y|ies)|pre-?rolls?|bongs?|mary jane|420[ -]friendly|4/20|four[ -]twenty|smoke session|dab (rig|bar)s?|high times)\M|\m420[ -](party|session|event|fest|festival|cup|day|vibes|meetup)\M'
$$;

create or replace function public.kil_cannabis_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not (new.source in ('organizer', 'community') or new.submitted_by is not null) then return new; end if;
  if public.is_admin() then return new; end if;
  if tg_op = 'UPDATE' and not (new.status is not distinct from 'published' and old.status is distinct from 'published')
     and concat_ws(' ', new.title, new.tagline, new.description, new.venue, new.genres) is not distinct from concat_ws(' ', old.title, old.tagline, old.description, old.venue, old.genres) then
    return new;   -- nothing the host typed changed
  end if;
  if public.kil_cannabis_text(concat_ws(' ', new.title, new.tagline, new.description, new.venue, new.genres)) then
    raise exception 'KEEPITIL does not host or sell tickets to cannabis events. List it on Find My Weed instead: findmyweedapp.com' using errcode = 'P0001', hint = 'cannabis_not_allowed';
  end if;
  return new;
end $$;
drop trigger if exists kil_cannabis_guard on public.events;
create trigger kil_cannabis_guard before insert or update on public.events for each row execute function public.kil_cannabis_guard();

create or replace function public.kil_cannabis_tier_guard() returns trigger
language plpgsql set search_path = '' as $$
declare host boolean;
begin
  select (e.source in ('organizer', 'community') or e.submitted_by is not null) into host from public.events e where e.id = new.event_id;
  if not coalesce(host, false) then return new; end if;
  if public.is_admin() then return new; end if;
  if public.kil_cannabis_text(concat_ws(' ', new.name, new.description)) then
    raise exception 'KEEPITIL does not host or sell tickets to cannabis events. List it on Find My Weed instead: findmyweedapp.com' using errcode = 'P0001', hint = 'cannabis_not_allowed';
  end if;
  return new;
end $$;
drop trigger if exists kil_cannabis_tier_guard on public.ticket_tiers;
create trigger kil_cannabis_tier_guard before insert or update of name, description on public.ticket_tiers for each row execute function public.kil_cannabis_tier_guard();
commit;
