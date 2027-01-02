-- APPLIED to prod 2027-01-02. Recorded here so the repo matches: suggestions show published events only. Grants unchanged. Rollback is kept outside the repo.
CREATE OR REPLACE FUNCTION public.community_suggest(p_kind text, p_q text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when p_kind='venue' then coalesce((
      select jsonb_agg(x) from (
        select distinct jsonb_build_object('name',v,'city',c) x from (
          select venue v, city c from events where venue is not null and venue ilike '%'||coalesce(p_q,'')||'%'
            and status='published' and show_on_explore is not false and (listing_review is null or listing_review='approved')
          union select name, city from venues where name ilike '%'||coalesce(p_q,'')||'%'
        ) s limit 12
      ) q),'[]'::jsonb)
    when p_kind='artist' then coalesce((
      select jsonb_agg(jsonb_build_object('name',name,'slug',slug)) from (
        select name, slug from dj_profiles where name ilike '%'||coalesce(p_q,'')||'%' order by name limit 12
      ) d),'[]'::jsonb)
    else coalesce((
      select jsonb_agg(jsonb_build_object('title',title,'venue',venue,'city',city,'starts_at',starts_at,'slug',slug,'status',status)) from (
        select title, venue, city, starts_at, slug, status from events
        where (title ilike '%'||coalesce(p_q,'')||'%' or venue ilike '%'||coalesce(p_q,'')||'%')
          and starts_at > now() - interval '1 day'
          and status='published' and show_on_explore is not false and (listing_review is null or listing_review='approved')
        order by starts_at limit 12
      ) e),'[]'::jsonb)
  end;
$function$
;
