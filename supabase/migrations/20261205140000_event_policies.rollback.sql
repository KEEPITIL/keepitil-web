-- ROLLBACK for 20261205140000_event_policies.sql. Restores the 2026-12-05 prod bodies verbatim, drops the new RPC, then the columns (and their data).
begin;

drop function if exists public.get_event_policies(text);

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
        else event_password_hash end
  where id=p_event_id;
end $function$;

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
        'features',e.features,'gallery',e.gallery,'has_password',(e.event_password_hash is not null),'tz',e.tz),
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

alter table public.events drop constraint if exists events_age_policy_chk;
alter table public.events drop constraint if exists events_refund_policy_chk;
alter table public.events drop constraint if exists events_online_url_chk;
alter table public.events drop column if exists age_policy, drop column if exists refund_policy, drop column if exists online_url;

commit;
