-- DRAFT (not applied). Needs Muse PASS + sha256 dump of public.profile_meta + public.venues + the rollback beside it. keepitil-prod only. No money, no Stripe, no cannabis.
-- Joe 12-22: "Admins control all aspects of the website". PR 2 = Connect: profiles (public.profile_meta) and venues (public.venues): edit, hide, category.
-- ADMIN ONLY (public.is_admin()), every change AUDITED, NO HARD DELETE (hide = profile_meta.status 'hidden' / venues.status 'draft'). Only a short whitelist of text fields is editable; owner, plan, payment and account_type are never touched.
begin;

create table if not exists public.admin_connect_audit (
  id bigint generated always as identity primary key, at timestamptz not null default now(), admin_user_id uuid not null,
  kind text not null, slug text not null, action text not null, note text, before jsonb, after jsonb);
alter table public.admin_connect_audit enable row level security;
revoke all on public.admin_connect_audit from public, anon, authenticated;

-- LIST profiles. filters: all | artists | brands | organizers | venues | hidden | review. KEYSET paging, newest first by (updated_at, slug): pass the last row's updated_at + slug as p_before_updated / p_before_slug. has_more + counts[filter] = total.
-- The list shows a SHORT tagline preview only; it is for display. The edit form never uses it: it loads the full row with admin_get_profile.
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

-- SET STATUS of a profile: published | hidden | review. Audited.
-- NOTES (checked on keepitil-prod 2026-12-22, read only): profile_meta has NO check constraint on status (only account_type and plan_tier), default 'review'; 'hidden' is already what admin_set_listing_status writes.
-- Trigger kil_profile_meta_status_guard only coerces non-admin signed-in callers to draft/review/published; admins and SQL (auth.uid() null) pass, so an admin's 'hidden' sticks (an owner can never set or clear it).
-- Trigger profile_meta_publish_gate runs whenever a row becomes 'published' from anything but 'published' (so SHOWING a hidden profile runs it): public name, account_type, entity category, one verified source URL (200),
-- a short description, last_reviewed_at and 2 of image/location/category/socials/links. If it refuses, this function returns {ok:false, error:<the gate's text>, gate:true} and changes nothing.
create or replace function public.admin_set_profile_status(p_slug text, p_status text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare old text; note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_slug is null or p_slug !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$' or coalesce(p_status, '') not in ('published', 'hidden', 'review') then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  select status into old from public.profile_meta where slug = p_slug for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no such profile'); end if;
  if old is not distinct from p_status then return jsonb_build_object('ok', false, 'error', 'already ' || p_status); end if;
  update public.profile_meta set status = p_status, updated_at = now() where slug = p_slug;
  insert into public.admin_connect_audit (admin_user_id, kind, slug, action, note, before, after) values (auth.uid(), 'profile', p_slug, 'status', note, jsonb_build_object('status', old), jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true, 'slug', p_slug, 'status', p_status);
exception when check_violation then
  -- the publish gate (trigger profile_meta_publish_gate) refused: nothing changed, nothing audited (the block's subtransaction is rolled back). Its message is returned as text for the panel.
  return jsonb_build_object('ok', false, 'error', sqlerrm, 'gate', true);
end $$;

-- EDIT a profile: p_fields may hold display_name, location, tagline, bio, about, entity_category (artist|brand|organizer|venue|services). Anything else is refused. Audited with before/after.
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

-- LIST venues (public.venues). filters: all | published | draft. KEYSET paging by (created_at, slug) like the profiles list. The list never carries about/booking_note: the edit form loads them with admin_get_venue.
create or replace function public.admin_list_venues(p_filter text default 'all', p_q text default null, p_limit int default 50, p_before_created timestamptz default null, p_before_slug text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare flt text := coalesce(p_filter, 'all'); q text := nullif(btrim(coalesce(p_q, '')), ''); lim int := least(greatest(coalesce(p_limit, 50), 1), 200); rows jsonb; counts jsonb; more boolean;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if flt not in ('all', 'published', 'draft') then return jsonb_build_object('ok', false, 'error', 'bad filter'); end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.slug desc), '[]'::jsonb) into rows from (
    select slug, name, city, address, tagline, status, owner_handle, created_at from public.venues
     where (q is null or name ilike '%' || q || '%' or slug ilike '%' || q || '%' or city ilike '%' || q || '%') and (flt = 'all' or status = flt)
       and (p_before_created is null or (created_at, slug) < (p_before_created, p_before_slug))
     order by created_at desc, slug desc limit lim + 1) t;
  more := jsonb_array_length(rows) > lim;
  if more then rows := rows - lim; end if;
  select jsonb_build_object('all', count(*), 'published', count(*) filter (where status = 'published'), 'draft', count(*) filter (where status = 'draft')) into counts from public.venues;
  return jsonb_build_object('ok', true, 'rows', rows, 'counts', counts, 'has_more', more);
end $$;

-- SET STATUS of a venue: published | draft (hide = draft). Audited.
create or replace function public.admin_set_venue_status(p_slug text, p_status text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare old text; note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_slug is null or p_slug !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$' or coalesce(p_status, '') not in ('published', 'draft') then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  select status into old from public.venues where slug = p_slug for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no such venue'); end if;
  if old = p_status then return jsonb_build_object('ok', false, 'error', 'already ' || p_status); end if;
  update public.venues set status = p_status where slug = p_slug;
  insert into public.admin_connect_audit (admin_user_id, kind, slug, action, note, before, after) values (auth.uid(), 'venue', p_slug, 'status', note, jsonb_build_object('status', old), jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true, 'slug', p_slug, 'status', p_status);
end $$;

-- EDIT a venue: p_fields may hold name, tagline, city, address, about, booking_note. Audited.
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

-- GET the FULL editable row for the edit form (the lists only carry short previews). Read only.
create or replace function public.admin_get_profile(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select jsonb_build_object('slug', slug, 'display_name', display_name, 'location', location, 'tagline', tagline, 'bio', bio, 'about', about, 'entity_category', entity_category, 'status', status, 'account_type', account_type)
    into r from public.profile_meta where slug = p_slug;
  if r is null then return jsonb_build_object('ok', false, 'error', 'no such profile'); end if;
  return jsonb_build_object('ok', true, 'row', r);
end $$;

create or replace function public.admin_get_venue(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select jsonb_build_object('slug', slug, 'name', name, 'tagline', tagline, 'city', city, 'address', address, 'about', about, 'booking_note', booking_note, 'status', status)
    into r from public.venues where slug = p_slug;
  if r is null then return jsonb_build_object('ok', false, 'error', 'no such venue'); end if;
  return jsonb_build_object('ok', true, 'row', r);
end $$;

revoke all on function public.admin_list_profiles(text, text, int, timestamptz, text), public.admin_set_profile_status(text, text, text), public.admin_edit_profile(text, jsonb, text),
  public.admin_list_venues(text, text, int, timestamptz, text), public.admin_set_venue_status(text, text, text), public.admin_edit_venue(text, jsonb, text), public.admin_get_profile(text), public.admin_get_venue(text) from public, anon;
grant execute on function public.admin_list_profiles(text, text, int, timestamptz, text), public.admin_set_profile_status(text, text, text), public.admin_edit_profile(text, jsonb, text),
  public.admin_list_venues(text, text, int, timestamptz, text), public.admin_set_venue_status(text, text, text), public.admin_edit_venue(text, jsonb, text), public.admin_get_profile(text), public.admin_get_venue(text) to authenticated;
commit;
