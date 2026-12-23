-- DRAFT (not applied). Needs Muse PASS + sha256 dump of public.videos + public.videos_playable_prestate + the rollback beside it. keepitil-prod only. No money, no Stripe, no cannabis.
-- Joe 12-22: "Admins control all aspects of the website". PR 1 = Culture: videos and Shorts (public.videos, is_short).
-- ADMIN ONLY (public.is_admin(), the same check as kil_admin_review_listing), every change AUDITED, NO HARD DELETE (a row is never removed from public.videos; "hide" = embed_status 'unavailable').
-- The player-flag review queue reads public.video_playable_flags (PLAYABLE_FLAG_rpc.DRAFT.sql, keepitil-web #714/#716); until that table exists the queue is simply empty.
begin;

create table if not exists public.admin_video_audit (
  id            bigint generated always as identity primary key,
  at            timestamptz not null default now(),
  admin_user_id uuid not null,
  video_id      uuid,
  external_id   text,
  action        text not null,
  note          text,
  before        jsonb,
  after         jsonb
);
alter table public.admin_video_audit enable row level security;
revoke all on public.admin_video_audit from public, anon, authenticated;

-- LIST (filters: all | videos | shorts | review | hidden | flagged). Never returns a 'deleted' row. Read only (STABLE: no temp tables).
-- KEYSET paging, newest first by (created_at, id): pass the last row's created_at + id as p_before_created / p_before_id for the next page. has_more says whether another page exists; counts[filter] is the total.
create or replace function public.admin_list_videos(p_filter text default 'all', p_q text default null, p_limit int default 50, p_before_created timestamptz default null, p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare rows jsonb; counts jsonb; flt text := coalesce(p_filter, 'all'); q text := nullif(btrim(coalesce(p_q, '')), ''); lim int := least(greatest(coalesce(p_limit, 50), 1), 200); more boolean;
        flags text := case when to_regclass('public.video_playable_flags') is not null then 'public.video_playable_flags' else '(select null::text as external_id, null::int as reports, null::int as code, null::timestamptz as last_flagged_at where false)' end;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if flt not in ('all', 'videos', 'shorts', 'review', 'hidden', 'flagged') then return jsonb_build_object('ok', false, 'error', 'bad filter'); end if;
  execute format($q$
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc, t.id desc), '[]'::jsonb) from (
      select v.id, v.external_id, v.title, v.creator_name, v.is_short, v.review_status, v.embed_status, v.published_at, v.created_at,
             v.metadata->>'admin_hidden' as hidden_reason,
             f.reports as flag_reports, f.code as flag_code, f.last_flagged_at,
             exists (select 1 from public.videos_playable_prestate p where p.id = v.id) as has_prestate
        from public.videos v left join %s f on f.external_id = v.external_id
       where v.embed_status <> 'deleted'
         and ($1::text is null or v.title ilike '%%' || $1 || '%%' or v.creator_name ilike '%%' || $1 || '%%' or v.external_id = $1)
         and case $2 when 'videos' then not v.is_short when 'shorts' then v.is_short when 'review' then v.review_status = 'review'
                     when 'hidden' then v.embed_status in ('unavailable', 'blocked', 'needs_review') when 'flagged' then f.external_id is not null else true end
         and ($4::timestamptz is null or (v.created_at, v.id) < ($4, $5))
       order by v.created_at desc, v.id desc limit $3 + 1) t$q$, flags) into rows using q, flt, lim, p_before_created, p_before_id;
  more := jsonb_array_length(rows) > lim;
  if more then rows := rows - lim; end if;
  execute format($q$
    select jsonb_build_object('all', count(*) filter (where v.embed_status <> 'deleted'), 'videos', count(*) filter (where v.embed_status <> 'deleted' and not v.is_short),
           'shorts', count(*) filter (where v.embed_status <> 'deleted' and v.is_short), 'review', count(*) filter (where v.embed_status <> 'deleted' and v.review_status = 'review'),
           'hidden', count(*) filter (where v.embed_status in ('unavailable', 'blocked', 'needs_review')), 'flagged', count(f.external_id))
      from public.videos v left join %s f on f.external_id = v.external_id$q$, flags) into counts;
  return jsonb_build_object('ok', true, 'rows', rows, 'counts', counts, 'has_more', more);
end $$;

-- SET STATE: approve | unapprove | hide | unhide. One row, locked, audited. hide saves the previous state in videos_playable_prestate first (updated_at = hidden_at, the SQL rollback's guard).
create or replace function public.admin_set_video_state(p_id uuid, p_action text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.videos%rowtype; note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500); b jsonb; a jsonb; ts timestamptz := now();
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_id is null or coalesce(p_action, '') not in ('approve', 'unapprove', 'hide', 'unhide') then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  select * into v from public.videos where id = p_id for update;
  if not found or v.embed_status = 'deleted' then return jsonb_build_object('ok', false, 'error', 'not found'); end if;
  b := jsonb_build_object('review_status', v.review_status, 'embed_status', v.embed_status);
  if p_action = 'approve' then
    if v.review_status = 'approved' then return jsonb_build_object('ok', false, 'error', 'already approved'); end if;
    update public.videos set review_status = 'approved', updated_at = ts where id = v.id;
  elsif p_action = 'unapprove' then
    if v.review_status = 'review' then return jsonb_build_object('ok', false, 'error', 'already in review'); end if;
    update public.videos set review_status = 'review', updated_at = ts where id = v.id;
  elsif p_action = 'hide' then
    if v.embed_status <> 'active' then return jsonb_build_object('ok', false, 'error', 'not active'); end if;
    insert into public.videos_playable_prestate (id, external_id, embed_status, health_checked_at, metadata, updated_at, reason, hidden_at)
      values (v.id, v.external_id, v.embed_status, v.health_checked_at, v.metadata, v.updated_at, 'admin hide' || coalesce(': ' || note, ''), ts)
      on conflict (id) do update set embed_status = excluded.embed_status, health_checked_at = excluded.health_checked_at, metadata = excluded.metadata, updated_at = excluded.updated_at, reason = excluded.reason, hidden_at = excluded.hidden_at;
    update public.videos set embed_status = 'unavailable', health_checked_at = ts, updated_at = ts, metadata = v.metadata || jsonb_build_object('admin_hidden', coalesce(note, 'admin hide')) where id = v.id;
  else  -- unhide
    if v.embed_status not in ('unavailable', 'blocked', 'needs_review') then return jsonb_build_object('ok', false, 'error', 'not hidden'); end if;
    update public.videos set embed_status = 'active', updated_at = ts, metadata = (v.metadata - 'admin_hidden') where id = v.id;
  end if;
  select jsonb_build_object('review_status', review_status, 'embed_status', embed_status) into a from public.videos where id = v.id;
  insert into public.admin_video_audit (admin_user_id, video_id, external_id, action, note, before, after) values (auth.uid(), v.id, v.external_id, p_action, note, b, a);
  return jsonb_build_object('ok', true, 'id', v.id, 'state', a);
end $$;

-- RESTORE from the saved pre-state (videos_playable_prestate): puts back embed_status, health_checked_at and metadata as saved, but ONLY if the row is still exactly as the hide left it
-- (embed_status 'unavailable' and updated_at = the snapshot's hidden_at). Anything else touched it since (an unhide, a re-check, an ingest): returns 'changed since hide' and KEEPS the snapshot.
-- On success the snapshot is consumed (its content is in the audit row).
create or replace function public.admin_restore_video(p_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare ps public.videos_playable_prestate%rowtype; v public.videos%rowtype; note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500); a jsonb;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_id is null then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  select * into v from public.videos where id = p_id for update;
  if not found or v.embed_status = 'deleted' then return jsonb_build_object('ok', false, 'error', 'not found'); end if;
  select * into ps from public.videos_playable_prestate where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no saved state'); end if;
  if v.embed_status <> 'unavailable' or v.updated_at is distinct from ps.hidden_at then return jsonb_build_object('ok', false, 'error', 'changed since hide'); end if;
  update public.videos set embed_status = ps.embed_status, health_checked_at = ps.health_checked_at, metadata = coalesce(ps.metadata, '{}'::jsonb), updated_at = now() where id = p_id;
  delete from public.videos_playable_prestate where id = p_id;
  select jsonb_build_object('review_status', review_status, 'embed_status', embed_status) into a from public.videos where id = p_id;
  insert into public.admin_video_audit (admin_user_id, video_id, external_id, action, note, before, after)
    values (auth.uid(), p_id, v.external_id, 'restore', note, jsonb_build_object('review_status', v.review_status, 'embed_status', v.embed_status, 'saved_state', to_jsonb(ps)), a);
  return jsonb_build_object('ok', true, 'id', p_id, 'state', a);
end $$;

-- DISMISS a player flag after review (the flag row only; the video is untouched). Audited.
create or replace function public.admin_dismiss_video_flag(p_external_id text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare n int := 0; note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500); old jsonb;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_external_id is null or p_external_id !~ '^[A-Za-z0-9_-]{11}$' then return jsonb_build_object('ok', false, 'error', 'bad input'); end if;
  if to_regclass('public.video_playable_flags') is null then return jsonb_build_object('ok', false, 'error', 'flags not enabled'); end if;
  execute 'select to_jsonb(f) from public.video_playable_flags f where f.external_id = $1' into old using p_external_id;
  execute 'delete from public.video_playable_flags where external_id = $1' using p_external_id;
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('ok', false, 'error', 'no such flag'); end if;
  insert into public.admin_video_audit (admin_user_id, external_id, action, note, before) values (auth.uid(), p_external_id, 'dismiss_flag', note, old);
  return jsonb_build_object('ok', true);
end $$;

-- RECENT AUDIT (read only)
create or replace function public.admin_video_audit_list(p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(to_jsonb(t)) from (select at, admin_user_id, video_id, external_id, action, note, before, after from public.admin_video_audit order by id desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) t), '[]'::jsonb));
end $$;

revoke all on function public.admin_list_videos(text, text, int, timestamptz, uuid), public.admin_set_video_state(uuid, text, text), public.admin_restore_video(uuid, text), public.admin_dismiss_video_flag(text, text), public.admin_video_audit_list(int) from public, anon;
grant execute on function public.admin_list_videos(text, text, int, timestamptz, uuid), public.admin_set_video_state(uuid, text, text), public.admin_restore_video(uuid, text), public.admin_dismiss_video_flag(text, text), public.admin_video_audit_list(int) to authenticated;

commit;
