-- DRAFT (not applied). Needs Muse PASS + sha256 dump of public.events + public.blog_articles + the rollback beside it. keepitil-prod only. No money, no Stripe, no cannabis, no email.
-- Joe 12-22: "Admins control all aspects of the website". PR 3 = Events (public.events: edit, cancel / reopen) and Articles (public.blog_articles: edit, publish / draft / archive).
-- ADMIN ONLY (public.is_admin()), every change AUDITED in public.admin_content_audit, NO HARD DELETE of anything. Only a short whitelist of fields is editable.
-- Events: status, owner, slug, source, listing review, password, tickets, orders and refund_policy are never touched; cancelling does NOT refund anyone (no money moves here).
--
-- NOTES (read only on keepitil-prod 2026-12-22): public.events has 7 statuses (draft review published sold_out cancelled past archived) and these BEFORE triggers that still run on an admin's write:
--   events_integrity (a 'published' row with a past date / >18 months out / no venue / a duplicate is turned into 'review' with review_reason), trg_events_require_media (published needs cover_url or youtube_url, else check_violation),
--   events_listing_gate (admin's own writes get listing_review approved), kil_cannabis_guard (admins bypass), events_autoslug, events_fill_geo, + AFTER triggers: outbox (EVENT_CANCELLED / EVENT_PUBLISHED, telemetry only),
--   event_publish_fanout (follower bells + push, idempotent per user+event), trg_sync_event_feedpost (feed card archived when not published).
-- So: a refused write comes back as {ok:false, error:<the trigger's text>, gate:true} and changes nothing; a reopen that integrity turns into 'review' comes back ok with demoted:true and the reason.
-- public.blog_articles: status draft|published|archived (CHECK), category CHECK (Music Culture Production Tips Events), slug unique; TWO public read policies (published = true OR status = 'published'), so every status change keeps the legacy `published` boolean in step.
begin;

create table if not exists public.admin_content_audit (
  id bigint generated always as identity primary key, at timestamptz not null default now(), admin_user_id uuid not null,
  kind text not null, slug text not null, action text not null, note text, before jsonb, after jsonb);
alter table public.admin_content_audit enable row level security;
revoke all on public.admin_content_audit from public, anon, authenticated;

-- ============================ EVENTS ============================
-- LIST events. filters: all | upcoming | past | review | cancelled. KEYSET paging, newest first by (sort_at, id) where sort_at = coalesce(starts_at, created_at): pass the last row's sort_at + id. has_more + counts.
-- The list never carries description, password, tickets or contact fields.
create or replace function public.admin_list_events(p_filter text default 'all', p_q text default null, p_limit int default 50, p_before_at timestamptz default null, p_before_id bigint default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare flt text := coalesce(p_filter, 'all'); q text := nullif(btrim(coalesce(p_q, '')), ''); lim int := least(greatest(coalesce(p_limit, 50), 1), 200); rows jsonb; counts jsonb; more boolean;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if flt not in ('all', 'upcoming', 'past', 'review', 'cancelled') then return jsonb_build_object('ok', false, 'error', 'bad filter'); end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_at desc, t.id desc), '[]'::jsonb) into rows from (
    select e.id, e.slug, e.title, e.venue, e.city, e.starts_at, e.status, e.source, e.listing_review, e.review_reason, e.owner_handle, coalesce(e.starts_at, e.created_at) as sort_at
      from public.events e
     where (q is null or e.title ilike '%' || q || '%' or e.slug ilike '%' || q || '%' or e.venue ilike '%' || q || '%' or e.city ilike '%' || q || '%')
       and case flt when 'upcoming' then coalesce(e.starts_at, 'infinity'::timestamptz) >= now() and e.status not in ('cancelled', 'archived', 'past')
                    when 'past' then e.starts_at < now() and e.status <> 'cancelled'
                    when 'review' then e.status = 'review' when 'cancelled' then e.status = 'cancelled' else true end
       and (p_before_at is null or (coalesce(e.starts_at, e.created_at), e.id) < (p_before_at, p_before_id))
     order by coalesce(e.starts_at, e.created_at) desc, e.id desc limit lim + 1) t;
  more := jsonb_array_length(rows) > lim;
  if more then rows := rows - lim; end if;
  select jsonb_build_object('all', count(*), 'upcoming', count(*) filter (where coalesce(starts_at, 'infinity'::timestamptz) >= now() and status not in ('cancelled', 'archived', 'past')),
    'past', count(*) filter (where starts_at < now() and status <> 'cancelled'), 'review', count(*) filter (where status = 'review'), 'cancelled', count(*) filter (where status = 'cancelled')) into counts from public.events;
  return jsonb_build_object('ok', true, 'rows', rows, 'counts', counts, 'has_more', more);
end $$;

-- GET the FULL editable row for the edit form (the list only carries a summary). Read only. No password hash, no ticket data.
create or replace function public.admin_get_event(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select jsonb_build_object('slug', slug, 'title', title, 'tagline', tagline, 'description', description, 'venue', venue, 'city', city, 'starts_at', starts_at, 'ends_at', ends_at, 'cover_url', cover_url,
      'genres', genres, 'age_policy', age_policy, 'online_url', online_url, 'show_on_explore', show_on_explore, 'featured', featured, 'status', status, 'review_reason', review_reason, 'tz', tz)
    into r from public.events where slug = p_slug;
  if r is null then return jsonb_build_object('ok', false, 'error', 'no such event'); end if;
  return jsonb_build_object('ok', true, 'row', r);
end $$;

-- EDIT a short whitelist of fields. Returns {ok, changed, status, review_reason, demoted}; demoted = the integrity trigger turned a published event into 'review' (e.g. you moved it into the past).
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

-- CANCEL / REOPEN. action 'cancel': draft | review | published | sold_out -> cancelled. action 'reopen': cancelled -> p_to (published | review | draft) or, when null, the status it had before the last admin cancel (else 'review').
-- NO HARD DELETE. Cancelling refunds nobody and touches no ticket or order.
create or replace function public.admin_set_event_status(p_slug text, p_action text, p_to text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.events%rowtype; act text := lower(btrim(coalesce(p_action, ''))); target text; prev text; s_after text; why text; note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_slug is null or act not in ('cancel', 'reopen') then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  if p_to is not null and p_to not in ('published', 'review', 'draft') then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  select * into r from public.events where slug = p_slug for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no such event'); end if;
  if act = 'cancel' then
    if r.status = 'cancelled' then return jsonb_build_object('ok', false, 'error', 'already cancelled'); end if;
    if r.status not in ('draft', 'review', 'published', 'sold_out') then return jsonb_build_object('ok', false, 'error', 'cannot cancel a ' || r.status || ' event'); end if;
    target := 'cancelled';
  else
    if r.status <> 'cancelled' then return jsonb_build_object('ok', false, 'error', 'not cancelled'); end if;
    target := p_to;
    if target is null then
      select a.before ->> 'status' into prev from public.admin_content_audit a where a.kind = 'event' and a.slug = p_slug and a.action = 'cancel' order by a.id desc limit 1;
      target := case when prev in ('published', 'review', 'draft') then prev else 'review' end;
    end if;
  end if;
  update public.events set status = target where slug = p_slug;
  select status, review_reason into s_after, why from public.events where slug = p_slug;
  insert into public.admin_content_audit (admin_user_id, kind, slug, action, note, before, after) values (auth.uid(), 'event', p_slug, act, note, jsonb_build_object('status', r.status), jsonb_build_object('status', s_after));
  return jsonb_build_object('ok', true, 'slug', p_slug, 'status', s_after, 'review_reason', why, 'demoted', s_after is distinct from target);
exception when check_violation or raise_exception then
  return jsonb_build_object('ok', false, 'error', sqlerrm, 'gate', true);
end $$;

-- ============================ ARTICLES ============================
-- LIST articles. filters: all | published | draft | archived | featured. KEYSET by (sort_at, id) where sort_at = coalesce(published_at, created_at). Never the body.
create or replace function public.admin_list_articles(p_filter text default 'all', p_q text default null, p_limit int default 50, p_before_at timestamptz default null, p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare flt text := coalesce(p_filter, 'all'); q text := nullif(btrim(coalesce(p_q, '')), ''); lim int := least(greatest(coalesce(p_limit, 50), 1), 200); rows jsonb; counts jsonb; more boolean;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if flt not in ('all', 'published', 'draft', 'archived', 'featured') then return jsonb_build_object('ok', false, 'error', 'bad filter'); end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_at desc, t.id desc), '[]'::jsonb) into rows from (
    select a.id, a.slug, a.title, a.category, a.status, a.featured, a.artist_name, a.image_url, a.url, a.published_at, coalesce(a.published_at, a.created_at) as sort_at
      from public.blog_articles a
     where (q is null or a.title ilike '%' || q || '%' or a.slug ilike '%' || q || '%' or a.artist_name ilike '%' || q || '%')
       and case flt when 'featured' then a.featured when 'all' then true else a.status = flt end
       and (p_before_at is null or (coalesce(a.published_at, a.created_at), a.id) < (p_before_at, p_before_id))
     order by coalesce(a.published_at, a.created_at) desc, a.id desc limit lim + 1) t;
  more := jsonb_array_length(rows) > lim;
  if more then rows := rows - lim; end if;
  select jsonb_build_object('all', count(*), 'published', count(*) filter (where status = 'published'), 'draft', count(*) filter (where status = 'draft'),
    'archived', count(*) filter (where status = 'archived'), 'featured', count(*) filter (where featured)) into counts from public.blog_articles;
  return jsonb_build_object('ok', true, 'rows', rows, 'counts', counts, 'has_more', more);
end $$;

create or replace function public.admin_get_article(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select jsonb_build_object('slug', slug, 'title', title, 'meta_desc', meta_desc, 'excerpt', excerpt, 'image_url', image_url, 'url', url, 'artist_name', artist_name, 'category', category,
      'author', author, 'tags', to_jsonb(coalesce(tags, '{}'::text[])), 'featured', featured, 'seo_title', seo_title, 'seo_description', seo_description, 'status', status)
    into r from public.blog_articles where slug = p_slug;
  if r is null then return jsonb_build_object('ok', false, 'error', 'no such article'); end if;
  return jsonb_build_object('ok', true, 'row', r);
end $$;

-- EDIT a short whitelist (never slug, body, status, views). tags = a JSON array of up to 20 short strings.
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

-- SET STATUS: published | draft | archived. Keeps the legacy `published` boolean in step (two public read policies) and stamps published_at the first time it goes live. NO HARD DELETE.
create or replace function public.admin_set_article_status(p_slug text, p_status text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.blog_articles%rowtype; st text := lower(btrim(coalesce(p_status, ''))); note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_slug is null or st not in ('published', 'draft', 'archived') then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  select * into r from public.blog_articles where slug = p_slug for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no such article'); end if;
  if r.status = st then return jsonb_build_object('ok', false, 'error', 'already ' || st); end if;
  update public.blog_articles set status = st, published = (st = 'published'), published_at = case when st = 'published' then coalesce(published_at, now()) else published_at end where slug = p_slug;
  insert into public.admin_content_audit (admin_user_id, kind, slug, action, note, before, after) values (auth.uid(), 'article', p_slug, 'status', note, jsonb_build_object('status', r.status, 'published', r.published), jsonb_build_object('status', st, 'published', st = 'published'));
  return jsonb_build_object('ok', true, 'slug', p_slug, 'status', st);
end $$;

revoke all on function public.admin_list_events(text, text, int, timestamptz, bigint), public.admin_get_event(text), public.admin_edit_event(text, jsonb, text), public.admin_set_event_status(text, text, text, text),
  public.admin_list_articles(text, text, int, timestamptz, uuid), public.admin_get_article(text), public.admin_edit_article(text, jsonb, text), public.admin_set_article_status(text, text, text) from public, anon;
grant execute on function public.admin_list_events(text, text, int, timestamptz, bigint), public.admin_get_event(text), public.admin_edit_event(text, jsonb, text), public.admin_set_event_status(text, text, text, text),
  public.admin_list_articles(text, text, int, timestamptz, uuid), public.admin_get_article(text), public.admin_edit_article(text, jsonb, text), public.admin_set_article_status(text, text, text) to authenticated;
commit;
