-- ROLLBACK for ADMIN_CAS_CANONICAL.DRAFT.sql: drops the 4-argument edit functions, restores the 3-argument ones and the previous admin_list_profiles exactly as applied (docs/proposed/ADMIN_CONNECT_profiles + ADMIN_EVENTS_ARTICLES), then drops the two helpers. No table or data is touched.
begin;
drop function if exists public.admin_edit_profile(text, jsonb, text, jsonb);
drop function if exists public.admin_edit_venue(text, jsonb, text, jsonb);
drop function if exists public.admin_edit_event(text, jsonb, text, jsonb);
drop function if exists public.admin_edit_article(text, jsonb, text, jsonb);

create or replace function public.admin_list_profiles(p_filter text default 'all', p_q text default null, p_limit int default 50, p_before_updated timestamptz default null, p_before_slug text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare flt text := coalesce(p_filter, 'all'); q text := nullif(btrim(coalesce(p_q, '')), ''); lim int := least(greatest(coalesce(p_limit, 50), 1), 200); rows jsonb; counts jsonb; more boolean;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if flt not in ('all', 'artists', 'brands', 'organizers', 'venues', 'hidden', 'review') then return jsonb_build_object('ok', false, 'error', 'bad filter'); end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.updated_at desc, t.slug desc), '[]'::jsonb) into rows from (
    select slug, display_name, handle, location, account_type, entity_category, status, updated_at, left(coalesce(tagline, ''), 120) as tagline
      from public.profile_meta m
     where (q is null or display_name ilike '%' || q || '%' or slug ilike '%' || q || '%' or handle ilike '%' || q || '%')
       and case flt when 'artists' then coalesce(entity_category, '') = 'artist' or account_type = 'editorial_artist'
                    when 'brands' then coalesce(entity_category, '') = 'brand' or account_type = 'editorial_brand'
                    when 'organizers' then coalesce(entity_category, '') = 'organizer' or account_type = 'editorial_organizer'
                    when 'venues' then coalesce(entity_category, '') = 'venue' or account_type = 'editorial_venue'
                    when 'hidden' then status = 'hidden' when 'review' then status = 'review' else true end
       and (p_before_updated is null or (m.updated_at, m.slug) < (p_before_updated, p_before_slug))
     order by m.updated_at desc, m.slug desc limit lim + 1) t;
  more := jsonb_array_length(rows) > lim;
  if more then rows := rows - lim; end if;
  select jsonb_build_object('all', count(*), 'artists', count(*) filter (where coalesce(entity_category, '') = 'artist' or account_type = 'editorial_artist'),
    'brands', count(*) filter (where coalesce(entity_category, '') = 'brand' or account_type = 'editorial_brand'), 'organizers', count(*) filter (where coalesce(entity_category, '') = 'organizer' or account_type = 'editorial_organizer'),
    'venues', count(*) filter (where coalesce(entity_category, '') = 'venue' or account_type = 'editorial_venue'), 'hidden', count(*) filter (where status = 'hidden'), 'review', count(*) filter (where status = 'review')) into counts from public.profile_meta;
  return jsonb_build_object('ok', true, 'rows', rows, 'counts', counts, 'has_more', more);
end $$;

create or replace function public.admin_edit_profile(p_slug text, p_fields jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.profile_meta%rowtype; k text; b jsonb := '{}'; a jsonb := '{}'; v text; lim int; note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
  allowed text[] := array['display_name', 'location', 'tagline', 'bio', 'about', 'entity_category'];
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_slug is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' or p_fields = '{}'::jsonb then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  for k in select jsonb_object_keys(p_fields) loop
    if not (k = any (allowed)) then return jsonb_build_object('ok', false, 'error', 'field not editable: ' || k); end if;
    if jsonb_typeof(p_fields -> k) not in ('string', 'null') then return jsonb_build_object('ok', false, 'error', 'bad value: ' || k); end if;
  end loop;
  if jsonb_exists(p_fields, 'entity_category') and (p_fields ->> 'entity_category') is not null and (p_fields ->> 'entity_category') not in ('artist', 'brand', 'organizer', 'venue', 'services') then return jsonb_build_object('ok', false, 'error', 'bad category'); end if;
  if jsonb_exists(p_fields, 'display_name') and nullif(btrim(coalesce(p_fields ->> 'display_name', '')), '') is null then return jsonb_build_object('ok', false, 'error', 'name required'); end if;
  select * into r from public.profile_meta where slug = p_slug for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no such profile'); end if;
  for k in select jsonb_object_keys(p_fields) loop
    v := nullif(btrim(coalesce(p_fields ->> k, '')), '');
    lim := case when k in ('bio', 'about') then 4000 else 200 end;
    if char_length(coalesce(v, '')) > lim then return jsonb_build_object('ok', false, 'error', 'too long: ' || k); end if;
    b := b || jsonb_build_object(k, to_jsonb(r) -> k); a := a || jsonb_build_object(k, v);
  end loop;
  update public.profile_meta set
    display_name = case when jsonb_exists(a, 'display_name') then a ->> 'display_name' else display_name end, location = case when jsonb_exists(a, 'location') then a ->> 'location' else location end,
    tagline = case when jsonb_exists(a, 'tagline') then a ->> 'tagline' else tagline end, bio = case when jsonb_exists(a, 'bio') then a ->> 'bio' else bio end,
    about = case when jsonb_exists(a, 'about') then a ->> 'about' else about end, entity_category = case when jsonb_exists(a, 'entity_category') then a ->> 'entity_category' else entity_category end, updated_at = now()
  where slug = p_slug;
  insert into public.admin_connect_audit (admin_user_id, kind, slug, action, note, before, after) values (auth.uid(), 'profile', p_slug, 'edit', note, b, a);
  return jsonb_build_object('ok', true, 'slug', p_slug, 'changed', a);
exception when check_violation then
  return jsonb_build_object('ok', false, 'error', sqlerrm, 'gate', true);
end $$;

create or replace function public.admin_edit_venue(p_slug text, p_fields jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.venues%rowtype; k text; b jsonb := '{}'; a jsonb := '{}'; v text; lim int; note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
  allowed text[] := array['name', 'tagline', 'city', 'address', 'about', 'booking_note'];
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_slug is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' or p_fields = '{}'::jsonb then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  for k in select jsonb_object_keys(p_fields) loop
    if not (k = any (allowed)) then return jsonb_build_object('ok', false, 'error', 'field not editable: ' || k); end if;
    if jsonb_typeof(p_fields -> k) not in ('string', 'null') then return jsonb_build_object('ok', false, 'error', 'bad value: ' || k); end if;
  end loop;
  if jsonb_exists(p_fields, 'name') and nullif(btrim(coalesce(p_fields ->> 'name', '')), '') is null then return jsonb_build_object('ok', false, 'error', 'name required'); end if;
  select * into r from public.venues where slug = p_slug for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no such venue'); end if;
  for k in select jsonb_object_keys(p_fields) loop
    v := nullif(btrim(coalesce(p_fields ->> k, '')), '');
    lim := case when k in ('about', 'booking_note') then 4000 else 200 end;
    if char_length(coalesce(v, '')) > lim then return jsonb_build_object('ok', false, 'error', 'too long: ' || k); end if;
    b := b || jsonb_build_object(k, to_jsonb(r) -> k); a := a || jsonb_build_object(k, v);
  end loop;
  update public.venues set name = case when jsonb_exists(a, 'name') then a ->> 'name' else name end, tagline = case when jsonb_exists(a, 'tagline') then a ->> 'tagline' else tagline end,
    city = case when jsonb_exists(a, 'city') then a ->> 'city' else city end, address = case when jsonb_exists(a, 'address') then a ->> 'address' else address end,
    about = case when jsonb_exists(a, 'about') then a ->> 'about' else about end, booking_note = case when jsonb_exists(a, 'booking_note') then a ->> 'booking_note' else booking_note end where slug = p_slug;
  insert into public.admin_connect_audit (admin_user_id, kind, slug, action, note, before, after) values (auth.uid(), 'venue', p_slug, 'edit', note, b, a);
  return jsonb_build_object('ok', true, 'slug', p_slug, 'changed', a);
end $$;

create or replace function public.admin_edit_event(p_slug text, p_fields jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.events%rowtype; k text; b jsonb := '{}'; a jsonb := '{}'; v text; lim int; ts timestamptz; note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500); s_after text; why text;
  allowed text[] := array['title', 'tagline', 'description', 'venue', 'city', 'starts_at', 'ends_at', 'cover_url', 'genres', 'age_policy', 'online_url', 'show_on_explore', 'featured'];
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_slug is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' or p_fields = '{}'::jsonb then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  for k in select jsonb_object_keys(p_fields) loop
    if not (k = any (allowed)) then return jsonb_build_object('ok', false, 'error', 'field not editable: ' || k); end if;
    if k in ('show_on_explore', 'featured') then
      if jsonb_typeof(p_fields -> k) <> 'boolean' then return jsonb_build_object('ok', false, 'error', 'bad value: ' || k); end if;
    elsif jsonb_typeof(p_fields -> k) not in ('string', 'null') then return jsonb_build_object('ok', false, 'error', 'bad value: ' || k);
    end if;
  end loop;
  if jsonb_exists(p_fields, 'title') and nullif(btrim(coalesce(p_fields ->> 'title', '')), '') is null then return jsonb_build_object('ok', false, 'error', 'title required'); end if;
  select * into r from public.events where slug = p_slug for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no such event'); end if;
  for k in select jsonb_object_keys(p_fields) loop
    b := b || jsonb_build_object(k, to_jsonb(r) -> k);
    if k in ('show_on_explore', 'featured') then a := a || jsonb_build_object(k, p_fields -> k); continue; end if;
    v := nullif(btrim(coalesce(p_fields ->> k, '')), '');
    if k in ('starts_at', 'ends_at') then
      if v is not null then
        begin ts := v::timestamptz; exception when others then return jsonb_build_object('ok', false, 'error', 'bad date: ' || k); end;
        v := ts::text;
      end if;
      a := a || jsonb_build_object(k, v); continue;
    end if;
    lim := case k when 'title' then 160 when 'description' then 8000 when 'cover_url' then 1000 when 'online_url' then 500 when 'venue' then 200 else 200 end;
    if char_length(coalesce(v, '')) > lim then return jsonb_build_object('ok', false, 'error', 'too long: ' || k); end if;
    if k = 'age_policy' and v is not null and v not in ('all_ages', '18_plus', '21_plus') then return jsonb_build_object('ok', false, 'error', 'bad age policy'); end if;
    if k = 'cover_url' and v is not null and v !~ '^(https://[^[:space:]]+|/[^/[:space:]][^[:space:]]*)$' then return jsonb_build_object('ok', false, 'error', 'bad link: cover_url'); end if;
    if k = 'online_url' and v is not null and v !~ '^https://[^[:space:]]+$' then return jsonb_build_object('ok', false, 'error', 'bad link: online_url'); end if;
    a := a || jsonb_build_object(k, v);
  end loop;
  if (case when jsonb_exists(a, 'ends_at') then (a ->> 'ends_at')::timestamptz else r.ends_at end) < (case when jsonb_exists(a, 'starts_at') then (a ->> 'starts_at')::timestamptz else r.starts_at end)
    then return jsonb_build_object('ok', false, 'error', 'ends before it starts'); end if;
  update public.events set
    title = case when jsonb_exists(a, 'title') then a ->> 'title' else title end, tagline = case when jsonb_exists(a, 'tagline') then a ->> 'tagline' else tagline end,
    description = case when jsonb_exists(a, 'description') then a ->> 'description' else description end, venue = case when jsonb_exists(a, 'venue') then a ->> 'venue' else venue end,
    city = case when jsonb_exists(a, 'city') then a ->> 'city' else city end, starts_at = case when jsonb_exists(a, 'starts_at') then (a ->> 'starts_at')::timestamptz else starts_at end,
    ends_at = case when jsonb_exists(a, 'ends_at') then (a ->> 'ends_at')::timestamptz else ends_at end, cover_url = case when jsonb_exists(a, 'cover_url') then a ->> 'cover_url' else cover_url end,
    genres = case when jsonb_exists(a, 'genres') then a ->> 'genres' else genres end, age_policy = case when jsonb_exists(a, 'age_policy') then a ->> 'age_policy' else age_policy end,
    online_url = case when jsonb_exists(a, 'online_url') then a ->> 'online_url' else online_url end,
    show_on_explore = case when jsonb_exists(a, 'show_on_explore') then (a ->> 'show_on_explore')::boolean else show_on_explore end,
    featured = case when jsonb_exists(a, 'featured') then (a ->> 'featured')::boolean else featured end
   where slug = p_slug;
  select status, review_reason into s_after, why from public.events where slug = p_slug;
  insert into public.admin_content_audit (admin_user_id, kind, slug, action, note, before, after) values (auth.uid(), 'event', p_slug, 'edit', note, b || jsonb_build_object('status', r.status), a || jsonb_build_object('status', s_after));
  return jsonb_build_object('ok', true, 'slug', p_slug, 'changed', a, 'status', s_after, 'review_reason', why, 'demoted', s_after is distinct from r.status);
exception when check_violation or raise_exception then
  -- a trigger refused (e.g. a published event needs a cover image or a video): nothing changed, nothing audited (the block's subtransaction is rolled back).
  return jsonb_build_object('ok', false, 'error', sqlerrm, 'gate', true);
end $$;

create or replace function public.admin_edit_article(p_slug text, p_fields jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.blog_articles%rowtype; k text; b jsonb := '{}'; a jsonb := '{}'; v text; lim int; note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
  allowed text[] := array['title', 'meta_desc', 'excerpt', 'image_url', 'url', 'artist_name', 'category', 'author', 'tags', 'featured', 'seo_title', 'seo_description'];
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_slug is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' or p_fields = '{}'::jsonb then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  for k in select jsonb_object_keys(p_fields) loop
    if not (k = any (allowed)) then return jsonb_build_object('ok', false, 'error', 'field not editable: ' || k); end if;
    if k = 'featured' then
      if jsonb_typeof(p_fields -> k) <> 'boolean' then return jsonb_build_object('ok', false, 'error', 'bad value: ' || k); end if;
    elsif k = 'tags' then
      if jsonb_typeof(p_fields -> k) <> 'array' or jsonb_array_length(p_fields -> k) > 20 then return jsonb_build_object('ok', false, 'error', 'bad value: tags'); end if;
      if exists (select 1 from jsonb_array_elements(p_fields -> k) e where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') > 40 or btrim(e #>> '{}') = '') then return jsonb_build_object('ok', false, 'error', 'bad value: tags'); end if;
    elsif jsonb_typeof(p_fields -> k) not in ('string', 'null') then return jsonb_build_object('ok', false, 'error', 'bad value: ' || k);
    end if;
  end loop;
  if jsonb_exists(p_fields, 'title') and nullif(btrim(coalesce(p_fields ->> 'title', '')), '') is null then return jsonb_build_object('ok', false, 'error', 'title required'); end if;
  select * into r from public.blog_articles where slug = p_slug for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no such article'); end if;
  for k in select jsonb_object_keys(p_fields) loop
    if k = 'tags' then b := b || jsonb_build_object(k, to_jsonb(coalesce(r.tags, '{}'::text[]))); a := a || jsonb_build_object(k, p_fields -> k); continue; end if;
    b := b || jsonb_build_object(k, to_jsonb(r) -> k);
    if k = 'featured' then a := a || jsonb_build_object(k, p_fields -> k); continue; end if;
    v := nullif(btrim(coalesce(p_fields ->> k, '')), '');
    lim := case k when 'title' then 200 when 'meta_desc' then 300 when 'seo_description' then 300 when 'excerpt' then 600 when 'image_url' then 1000 when 'url' then 1000 else 200 end;
    if char_length(coalesce(v, '')) > lim then return jsonb_build_object('ok', false, 'error', 'too long: ' || k); end if;
    if k = 'category' and v is not null and v not in ('Music', 'Culture', 'Production', 'Tips', 'Events') then return jsonb_build_object('ok', false, 'error', 'bad category'); end if;
    if k in ('image_url', 'url') and v is not null and v !~ '^(https://[^[:space:]]+|/[^/[:space:]][^[:space:]]*)$' then return jsonb_build_object('ok', false, 'error', 'bad link: ' || k); end if;
    a := a || jsonb_build_object(k, v);
  end loop;
  update public.blog_articles set title = case when jsonb_exists(a, 'title') then a ->> 'title' else title end, meta_desc = case when jsonb_exists(a, 'meta_desc') then a ->> 'meta_desc' else meta_desc end,
    excerpt = case when jsonb_exists(a, 'excerpt') then a ->> 'excerpt' else excerpt end, image_url = case when jsonb_exists(a, 'image_url') then a ->> 'image_url' else image_url end,
    url = case when jsonb_exists(a, 'url') then a ->> 'url' else url end, artist_name = case when jsonb_exists(a, 'artist_name') then a ->> 'artist_name' else artist_name end,
    category = case when jsonb_exists(a, 'category') then a ->> 'category' else category end, author = case when jsonb_exists(a, 'author') then a ->> 'author' else author end,
    tags = case when jsonb_exists(a, 'tags') then array(select btrim(e #>> '{}') from jsonb_array_elements(a -> 'tags') e) else tags end,
    featured = case when jsonb_exists(a, 'featured') then (a ->> 'featured')::boolean else featured end,
    seo_title = case when jsonb_exists(a, 'seo_title') then a ->> 'seo_title' else seo_title end, seo_description = case when jsonb_exists(a, 'seo_description') then a ->> 'seo_description' else seo_description end
   where slug = p_slug;
  insert into public.admin_content_audit (admin_user_id, kind, slug, action, note, before, after) values (auth.uid(), 'article', p_slug, 'edit', note, b, a);
  return jsonb_build_object('ok', true, 'slug', p_slug, 'changed', a);
end $$;

drop function if exists public.kil_profile_kind(text, text);
drop function if exists public.kil_cas_stale(jsonb, jsonb, jsonb);
revoke all on function public.admin_list_profiles(text, text, int, timestamptz, text), public.admin_edit_profile(text, jsonb, text), public.admin_edit_venue(text, jsonb, text),
  public.admin_edit_event(text, jsonb, text), public.admin_edit_article(text, jsonb, text) from public, anon;
grant execute on function public.admin_list_profiles(text, text, int, timestamptz, text), public.admin_edit_profile(text, jsonb, text), public.admin_edit_venue(text, jsonb, text),
  public.admin_edit_event(text, jsonb, text), public.admin_edit_article(text, jsonb, text) to authenticated;
commit;
