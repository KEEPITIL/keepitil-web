-- DRAFT: NOT APPLIED. Needs Muse PASS, a sha256-verified dump, and the PRECHECK beside it (20261205200000_event_reports.PRECHECK.sql, read-only, every
-- row true). Rollback beside it (20261205200000_event_reports.rollback.sql). KODE applies. Adds ONE table and three functions; changes no existing
-- table, policy, function or row.
--
-- REPORT AN EVENT (Joe's KEEPITIL Website Finish Plan 2026-12-05, attendee side: "report-event button"). Before this SQL, the button on the event page
-- opens an email to info@keepitil.com with the event filled in, so reporting works today. After it, a signed-in member's report is stored here and
-- KEEPITIL admins read and close it from /event-reports.
--
--   public.event_reports  one row per (event, reporter): a second report from the same member updates the first instead of piling up.
--                         RLS on, and NO policy: nobody reads or writes the table directly. Every access is through the functions below.
--   kil_report_event(p_slug, p_reason, p_detail) -> jsonb   signed-in members only; published events only; reason from a fixed list; detail <= 1000
--                         characters; at most 10 reports per member per 24 hours. Answers {ok:true} or kil_err(code, message).
--   kil_admin_event_reports(p_status default 'open') -> jsonb   is_admin() only: newest first, with event slug/title/host and how many members
--                         reported the same event.
--   kil_admin_handle_event_report(p_id, p_status) -> jsonb   is_admin() only: 'actioned', 'dismissed' or back to 'open'.
-- Nothing here changes the event itself: an admin who acts on a report still uses the existing admin tools (or the review gate, PR #591).
begin;

do $$
begin
  if to_regclass('public.event_reports') is not null then raise exception 'already applied: public.event_reports exists'; end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('kil_report_event', 'kil_admin_event_reports', 'kil_admin_handle_event_report')) then
    raise exception 'already applied: an event report function exists'; end if;
  if (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
        and ((p.proname = 'is_admin' and pg_get_function_identity_arguments(p.oid) = '')
          or (p.proname = 'kil_err' and pg_get_function_identity_arguments(p.oid) = 'p_code text, p_message text')
          or (p.proname = 'kil_caller_handle' and pg_get_function_identity_arguments(p.oid) = ''))) <> 3 then
    raise exception 'is_admin / kil_err / kil_caller_handle are not the shape this draft was written against'; end if;
  if (select data_type from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'id') <> 'bigint' then
    raise exception 'events.id is not bigint'; end if;
end $$;

create table public.event_reports (
  id          bigint generated always as identity primary key,
  event_id    bigint not null references public.events(id) on delete cascade,
  reporter_id uuid   not null references auth.users(id) on delete cascade,
  reason      text   not null check (reason in ('fake_or_scam', 'wrong_details', 'offensive', 'prohibited', 'other')),
  detail      text   check (detail is null or char_length(detail) <= 1000),
  status      text   not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  handled_by  uuid   references auth.users(id) on delete set null,
  handled_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint event_reports_one_per_member unique (event_id, reporter_id)
);
create index event_reports_status_idx on public.event_reports (status, updated_at desc);
alter table public.event_reports enable row level security;
revoke all on table public.event_reports from public, anon, authenticated;

create function public.kil_report_event(p_slug text, p_reason text, p_detail text default null) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id bigint; v_detail text;
begin
  if v_uid is null then return public.kil_err('not_authenticated', 'Log in to report an event.'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,200}$' then return public.kil_err('bad_slug', 'That event could not be found.'); end if;
  select e.id into v_id from public.events e where e.slug = p_slug and e.status = 'published' limit 1;
  if v_id is null then return public.kil_err('not_found', 'That event could not be found.'); end if;
  if p_reason is null or p_reason not in ('fake_or_scam', 'wrong_details', 'offensive', 'prohibited', 'other') then
    return public.kil_err('bad_reason', 'Choose a reason.'); end if;
  v_detail := nullif(btrim(coalesce(p_detail, '')), '');
  if v_detail is not null and char_length(v_detail) > 1000 then return public.kil_err('too_long', 'Keep the details under 1,000 characters.'); end if;
  if p_reason = 'other' and v_detail is null then return public.kil_err('detail_required', 'Tell us what is wrong.'); end if;
  if (select count(*) from public.event_reports r where r.reporter_id = v_uid and r.updated_at > now() - interval '24 hours'
        and r.event_id <> v_id) >= 10 then
    return public.kil_err('report_limit', 'You can send up to 10 reports a day. Email info@keepitil.com if it is urgent.'); end if;
  insert into public.event_reports as r (event_id, reporter_id, reason, detail)
    values (v_id, v_uid, p_reason, v_detail)
  on conflict on constraint event_reports_one_per_member do update
    set reason = excluded.reason, detail = excluded.detail, status = 'open', handled_by = null, handled_at = null, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

create function public.kil_admin_event_reports(p_status text default 'open') returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then return public.kil_err('forbidden', 'Admins only.'); end if;
  if p_status is null or p_status not in ('open', 'actioned', 'dismissed') then return public.kil_err('bad_status', 'Unknown status.'); end if;
  return coalesce((select jsonb_agg(x.j order by x.at desc, x.id desc) from (
    select r.updated_at as at, r.id, jsonb_build_object(
             'id', r.id, 'slug', e.slug, 'title', e.title, 'host', coalesce(e.owner_handle, ''), 'event_status', e.status,
             'reason', r.reason, 'detail', coalesce(r.detail, ''), 'status', r.status, 'at', r.updated_at,
             'reporter', coalesce((select a.handle from public.app_users a where a.id = r.reporter_id limit 1), ''),
             'reports_for_event', (select count(*) from public.event_reports r2 where r2.event_id = r.event_id and r2.status = 'open')) as j
      from public.event_reports r join public.events e on e.id = r.event_id
     where r.status = p_status
     order by r.updated_at desc, r.id desc limit 500) x), '[]'::jsonb);
end $$;

create function public.kil_admin_handle_event_report(p_id bigint, p_status text) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_admin() then return public.kil_err('forbidden', 'Admins only.'); end if;
  if p_status is null or p_status not in ('open', 'actioned', 'dismissed') then return public.kil_err('bad_status', 'Unknown status.'); end if;
  update public.event_reports r
     set status = p_status, handled_by = case when p_status = 'open' then null else auth.uid() end,
         handled_at = case when p_status = 'open' then null else now() end, updated_at = now()
   where r.id = p_id;
  if not found then return public.kil_err('not_found', 'That report is gone.'); end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.kil_report_event(text, text, text) from public;
revoke all on function public.kil_admin_event_reports(text) from public;
revoke all on function public.kil_admin_handle_event_report(bigint, text) from public;
-- Supabase's default privileges also grant EXECUTE on new public functions to anon directly: take it away
revoke all on function public.kil_report_event(text, text, text) from anon;
revoke all on function public.kil_admin_event_reports(text) from anon;
revoke all on function public.kil_admin_handle_event_report(bigint, text) from anon;
grant execute on function public.kil_report_event(text, text, text) to authenticated;
grant execute on function public.kil_admin_event_reports(text) to authenticated;
grant execute on function public.kil_admin_handle_event_report(bigint, text) to authenticated;

commit;
