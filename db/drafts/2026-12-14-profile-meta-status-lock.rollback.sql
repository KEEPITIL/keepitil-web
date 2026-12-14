-- Rollback for 2026-12-14-profile-meta-status-lock.sql (restores owner-writable status).
begin;
drop trigger if exists kil_profile_meta_status_guard on public.profile_meta;
drop function if exists public.kil_profile_meta_status_guard();
-- restores public.profile_meta_publish_gate() to the original (prod md5 of prosrc 447de7f106e7025e2b9ef8a2d46609ac)
CREATE OR REPLACE FUNCTION public.profile_meta_publish_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  extras int;
  missing text[] := '{}';
begin
  if new.status is distinct from 'published' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'published' then
    return new;
  end if;

  if nullif(btrim(coalesce(new.display_name,'')),'') is null then
    missing := missing || 'public name'::text; end if;
  if new.account_type is null then
    missing := missing || 'account_type (never NULL)'::text; end if;
  if nullif(btrim(coalesce(new.entity_category,'')),'') is null then
    missing := missing || 'entity category'::text; end if;
  if jsonb_typeof(new.sources) is distinct from 'array'
     or not exists (
       select 1 from jsonb_array_elements(new.sources) s
        where coalesce(s->>'url','') <> '' and (s->>'http_status') = '200'
     ) then
    missing := missing || 'at least one verified source URL returning 200'::text; end if;
  if nullif(btrim(coalesce(new.about, new.bio, '')),'') is null then
    missing := missing || 'short description'::text; end if;
  if new.last_reviewed_at is null then
    missing := missing || 'last_reviewed_at'::text; end if;

  if array_length(missing, 1) is not null then
    raise exception 'profile "%" cannot be published — missing: %', new.slug, array_to_string(missing, ', ')
      using errcode = 'check_violation';
  end if;

  extras := (case when nullif(btrim(coalesce(new.avatar_url,'')),'') is not null then 1 else 0 end)
          + (case when nullif(btrim(coalesce(new.location,'')),'')   is not null then 1 else 0 end)
          + (case when nullif(btrim(coalesce(new.entity_category,'')),'') is not null then 1 else 0 end)
          + (case when coalesce(jsonb_typeof(new.socials),'') = 'object'
                   and (select count(*) from jsonb_object_keys(new.socials)) > 0 then 1 else 0 end)
          + (case when coalesce(jsonb_typeof(new.links),'') = 'array'
                   and jsonb_array_length(new.links) > 0 then 1 else 0 end);

  if extras < 2 then
    raise exception 'profile "%" cannot be published — needs at least 2 of: image, location, genre/industry, relationship, working link (has %)', new.slug, extras
      using errcode = 'check_violation';
  end if;

  return new;
end;
$function$;

commit;
