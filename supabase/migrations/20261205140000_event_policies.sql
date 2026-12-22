-- APPLIED to keepitil-prod: verified 2026-12-07 by NEXUSMAC (read-only pg_proc), live md5(prosrc) equals this file for every function it defines:
--   events_apply_extras 9acb1eaf55c19c414ddfe4ac3400b98f, get_event_for_edit 81e9963f5e5089ae6871b720f5a8c006, get_event_policies 9ceef343492cfd7e41bc901d9a754fbc.
--   Migration row version 20261205140000 (event_policies). Do NOT apply again. Rollback: 20261205140000_event_policies.rollback.sql
-- Joe's KEEPITIL Website Finish Plan (2026-12-05), Create-an-event wizard: "venue or online link ... age policy, refund policy", and on the attendee side
-- "refund policy shown before checkout". Adds three optional organizer-set fields to events, writes them through the existing events_apply_extras
-- (used by kil_insert_event, kil_update_own_event, update_event, update_series, create_event_series, create_event_with_tiers), returns them to the owner's
-- edit form (get_event_for_edit) and to the public event page through a new read RPC (get_event_policies; get_event_view keeps its return type).
-- Values are fixed lists (no free text to moderate). A bad value is stored as NULL, never an error. Writes stay RPC-only: no insert/update grant changes.

begin;

alter table public.events
  add column if not exists age_policy text,
  add column if not exists refund_policy text,
  add column if not exists online_url text;

alter table public.events drop constraint if exists events_age_policy_chk;
alter table public.events add constraint events_age_policy_chk check (age_policy is null or age_policy in ('all_ages', '18_plus', '21_plus'));
alter table public.events drop constraint if exists events_refund_policy_chk;
alter table public.events add constraint events_refund_policy_chk check (refund_policy is null or refund_policy in ('none', '7_days', '24_hours'));
alter table public.events drop constraint if exists events_online_url_chk;
alter table public.events add constraint events_online_url_chk check (online_url is null or (online_url ~ '^https://[^\s]+$' and char_length(online_url) <= 500));

-- events uses column-level SELECT grants (45 of 47 columns as of 12-05; event_password_hash is not one). Match that for the new columns.
grant select (age_policy, refund_policy, online_url) on public.events to anon, authenticated;

-- prod body as of 2026-12-05 (md5 9a7740d43b4d16f7ee369fa6f5eea9c7) plus the three new keys, each sanitised to its list or NULL.
create or replace function public.events_apply_extras(p_event_id bigint, ev jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  update public.events set
    ends_at          = case when ev ? 'ends_at' then nullif(ev->>'ends_at','')::timestamptz else ends_at end,
    end_time_public  = case when ev ? 'end_time_public' then coalesce((ev->>'end_time_public')::boolean,true) else end_time_public end,
    waitlist_enabled = case when ev ? 'waitlist_enabled' then coalesce((ev->>'waitlist_enabled')::boolean,false) else waitlist_enabled end,
    hide_guest_count = case when ev ? 'hide_guest_count' then coalesce((ev->>'hide_guest_count')::boolean,false) else hide_guest_count end,
    show_on_explore  = case when ev ? 'show_on_explore' then coalesce((ev->>'show_on_explore')::boolean,true) else show_on_explore end,
    spotify_url      = case when ev ? 'spotify_url' then nullif(ev->>'spotify_url','') else spotify_url end,
    youtube_url      = case when ev ? 'youtube_url' then nullif(ev->>'youtube_url','') else youtube_url end,
    title_font       = case when ev ? 'title_font' then nullif(ev->>'title_font','') else title_font end,
    accent_color     = case when ev ? 'accent_color' then nullif(ev->>'accent_color','') else accent_color end,
    features         = case when jsonb_typeof(ev->'features')='array' then ev->'features' else features end,
    gallery          = case when jsonb_typeof(ev->'gallery')='array' then ev->'gallery' else gallery end,
    event_password_hash = case
        when ev ? 'password_clear' and nullif(ev->>'password_clear','') is not null then extensions.crypt(ev->>'password_clear', extensions.gen_salt('bf'))
        when ev ? 'password_clear' then null
        else event_password_hash end,
    age_policy       = case when ev ? 'age_policy' then (case when ev->>'age_policy' in ('all_ages','18_plus','21_plus') then ev->>'age_policy' end) else age_policy end,
    refund_policy    = case when ev ? 'refund_policy' then (case when ev->>'refund_policy' in ('none','7_days','24_hours') then ev->>'refund_policy' end) else refund_policy end,
    online_url       = case when ev ? 'online_url' then (case when btrim(coalesce(ev->>'online_url','')) ~ '^https://[^\s]+$' and char_length(btrim(ev->>'online_url')) <= 500
                                                              then btrim(ev->>'online_url') end) else online_url end
  where id=p_event_id;
end $function$;

-- prod body as of 2026-12-05 (md5 d90d8f00d7d0c54c131073fd35c574ad) plus the three keys in 'ev'.
create or replace function public.get_event_for_edit(p_slug text)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select case when e.id is null then null else jsonb_build_object(
    'ev', jsonb_build_object('slug',e.slug,'title',e.title,'tagline',e.tagline,'description',e.description,
        'venue',e.venue,'city',e.city,'starts_at',e.starts_at,'cover_url',e.cover_url,'genres',e.genres,
        'status',e.status,'reg_questions',e.reg_questions,'series_id',e.series_id,
        'show_lineup',e.show_lineup,'show_gallery',e.show_gallery,'show_feed',e.show_feed,
        'ends_at',e.ends_at,'end_time_public',e.end_time_public,'waitlist_enabled',e.waitlist_enabled,
        'hide_guest_count',e.hide_guest_count,'show_on_explore',e.show_on_explore,
        'spotify_url',e.spotify_url,'youtube_url',e.youtube_url,'title_font',e.title_font,'accent_color',e.accent_color,
        'features',e.features,'gallery',e.gallery,'has_password',(e.event_password_hash is not null),'tz',e.tz,
        'age_policy',e.age_policy,'refund_policy',e.refund_policy,'online_url',e.online_url),
    'tiers', coalesce((select jsonb_agg(jsonb_build_object('name',t.name,'description',t.description,'price_cents',t.price_cents,
                          'qty_total',t.qty_total,'sales_start',t.sales_start,'sales_end',t.sales_end,'show_qty',t.show_qty) order by t.sort)
                        from public.ticket_tiers t where t.event_id=e.id),'[]'::jsonb),
    'series', case when e.series_id is null then '[]'::jsonb else coalesce((
        select jsonb_agg(jsonb_build_object('slug',se.slug,'starts_at',se.starts_at,'status',se.status,
            'paid', coalesce((select count(*) from public.event_orders o where o.event_id=se.id and o.status='paid'),0),
            'orders', coalesce((select count(*) from public.event_orders o where o.event_id=se.id),0)) order by se.starts_at nulls last, se.id)
        from public.events se where se.series_id=e.series_id and se.owner_handle=e.owner_handle),'[]'::jsonb) end
  ) end
  from public.events e
  where e.slug=p_slug and e.owner_handle=(select handle from public.app_users where id=auth.uid());
$function$;

-- NEW. Same visibility rule as get_event_view: published or cancelled, or the owner, or an admin. Exact slug only. NULL when not visible.
create or replace function public.get_event_policies(p_slug text)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select jsonb_build_object('age_policy', e.age_policy, 'refund_policy', e.refund_policy, 'online_url', e.online_url)
  from public.events e
  where e.slug = p_slug
    and ( e.status in ('published', 'cancelled')
          or e.owner_handle = (select handle from public.app_users where id = auth.uid())
          or public.is_admin() )
  limit 1;
$function$;

revoke all on function public.get_event_policies(text) from public;
grant execute on function public.get_event_policies(text) to anon, authenticated;

commit;
