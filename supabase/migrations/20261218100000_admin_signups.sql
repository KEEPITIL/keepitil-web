-- DRAFT (not applied). KEEPITIL admin Signups page (Joe 2026-12-18; KEEPITIL-SIGNUP-AUTOFILL-SPEC-2026-12-17): the team sees every new KEEPITIL account and
-- how far it got, from signup through profile, event, publish and plan change. Applied by KODE only, after Muse PASS + sha256 dump. Nothing here writes data.
--
-- WHAT THIS DOES: ONE new read-only function, public.kil_admin_signups(p_days, p_stage, p_limit). No table, column, policy, trigger or grant on an existing
-- object changes. Admin only: it answers kil_err('not_admin') unless is_admin(). EXECUTE is granted to authenticated only (anon cannot call it).
--   Reads: auth.users (id, email, created_at, email_confirmed_at, last_sign_in_at), app_users (handle, display_name), signup_consent_audit (source),
--   profile_owners + profile_meta (profile, account_type, plan_tier, plan_paid_until), events (this account's events by submitted_by or owner_handle:
--   status, listing_review), plan_orders (plan changes).
--   Stage = the furthest step reached: signed_up -> confirmed -> profile -> event -> in_review -> published -> paid
--     signed_up  email not confirmed yet          confirmed  email confirmed, no profile yet          profile  owns a profile, no event yet
--     event      has an event, none published     in_review  a published event waits for KEEPITIL review (events.listing_review = 'pending')
--     published  a published event is listed      paid       a paid plan order exists, or plan_tier is not 'free'
--   NOT STORED (stated, not guessed): the moment an event was published (only created_at), so first_event_at is the first event's creation time.
--   Plan CHANGE history is what plan_orders holds (paid rows + renewals); an admin-set plan_tier shows as the current tier without a date.
-- KNOWN LIMITS: the Google Sheet append is NOT part of this (it waits on a key). Emails are shown to admins by design (this is the team's admin page).
begin;

do $$
begin
  if to_regprocedure('public.is_admin()') is null then raise exception 'public.is_admin() missing: re-diff'; end if;
  if to_regprocedure('public.kil_err(text,text)') is null then raise exception 'public.kil_err(text,text) missing: re-diff'; end if;
  if to_regclass('public.signup_consent_audit') is null or to_regclass('public.plan_orders') is null or to_regclass('public.profile_owners') is null
     or to_regclass('public.profile_meta') is null or to_regclass('public.app_users') is null or to_regclass('public.events') is null then
    raise exception 'a table this reads is missing: re-diff'; end if;
  if to_regprocedure('public.kil_admin_signups(integer,text,integer)') is not null then raise exception 'already applied: kil_admin_signups exists'; end if;
end $$;

create function public.kil_admin_signups(p_days integer default 30, p_stage text default null, p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 3650);
  v_lim integer := least(greatest(coalesce(p_limit, 200), 1), 500);
  v_out jsonb;
begin
  if not coalesce(public.is_admin(), false) then return public.kil_err('not_admin', 'KEEPITIL team only.'); end if;
  if p_stage is not null and p_stage not in ('signed_up', 'confirmed', 'profile', 'event', 'in_review', 'published', 'paid') then
    return public.kil_err('bad_stage', 'Unknown stage.'); end if;

  with u as (
    select a.id, a.email::text as email, a.created_at, a.email_confirmed_at, a.last_sign_in_at
    from auth.users a where a.created_at >= now() - make_interval(days => v_days)
  ), prof as (
    select o.owner_id, (array_agg(o.profile_slug order by o.created_at))[1] as slug, min(o.created_at) as profile_at
    from public.profile_owners o where o.owner_id in (select id from u) group by o.owner_id
  ), ev as (
    select u.id as uid, count(e.id)::int as events_total,
      count(e.id) filter (where e.status = 'published')::int as events_published,
      count(e.id) filter (where e.status = 'published' and e.listing_review = 'pending')::int as events_pending,
      count(e.id) filter (where e.status = 'published' and (e.listing_review is null or e.listing_review = 'approved'))::int as events_listed,
      min(e.created_at) as first_event_at
    from u left join prof p on p.owner_id = u.id
    left join public.events e on e.submitted_by = u.id or (p.slug is not null and e.owner_handle = p.slug)
    group by u.id
  ), ord as (
    select o.owner_id, count(*) filter (where o.status = 'paid')::int as paid_orders, max(o.created_at) filter (where o.status = 'paid') as last_paid_at,
      (array_agg(o.item order by o.created_at desc) filter (where o.status = 'paid'))[1] as last_item
    from public.plan_orders o where o.owner_id in (select id from u) group by o.owner_id
  ), calc as (
    select u.id as user_id, u.email, u.created_at as signed_up_at, u.email_confirmed_at, u.last_sign_in_at,
      au.handle, au.display_name,
      (select c.source from public.signup_consent_audit c where c.user_id = u.id order by c.recorded_at limit 1) as signup_source,
      p.slug as profile_slug, p.profile_at, m.account_type, coalesce(m.plan_tier, 'free') as plan_tier, m.plan_paid_until,
      coalesce(ev.events_total, 0) as events_total, coalesce(ev.events_published, 0) as events_published, coalesce(ev.events_pending, 0) as events_in_review,
      ev.first_event_at, coalesce(ord.paid_orders, 0) as paid_orders, ord.last_paid_at as plan_changed_at, ord.last_item as plan_item,
      case
        when coalesce(ord.paid_orders, 0) > 0 or coalesce(m.plan_tier, 'free') <> 'free' then 'paid'
        when coalesce(ev.events_listed, 0) > 0 then 'published'
        when coalesce(ev.events_pending, 0) > 0 then 'in_review'
        when coalesce(ev.events_total, 0) > 0 then 'event'
        when p.slug is not null then 'profile'
        when u.email_confirmed_at is not null then 'confirmed'
        else 'signed_up' end as stage
    from u
    left join public.app_users au on au.id = u.id
    left join prof p on p.owner_id = u.id
    left join public.profile_meta m on m.slug = p.slug
    left join ev on ev.uid = u.id
    left join ord on ord.owner_id = u.id
  )
  select jsonb_build_object('days', v_days, 'stage', p_stage,
    'counts', (select coalesce(jsonb_object_agg(s.stage, s.n), '{}'::jsonb) from (select c.stage, count(*)::int as n from calc c group by c.stage) s),
    'rows', (select coalesce(jsonb_agg(to_jsonb(r) order by r.signed_up_at desc), '[]'::jsonb)
             from (select * from calc c where p_stage is null or c.stage = p_stage order by c.signed_up_at desc limit v_lim) r))
  into v_out;
  return v_out;
end $$;

revoke all on function public.kil_admin_signups(integer, text, integer) from public, anon;
grant execute on function public.kil_admin_signups(integer, text, integer) to authenticated;
commit;
