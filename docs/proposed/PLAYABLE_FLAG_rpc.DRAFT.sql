-- DRAFT (not applied). Needs Muse PASS + sha256 dump + the rollback beside it. keepitil-prod only. NO Stripe/money, no cannabis.
-- WHY: check-playable cannot read YouTube from Supabase's IPs (bot wall: 60 of 60 read as unknown). The player is the sensor instead:
-- when YouTube refuses a video INSIDE our player (onError 100/101/150/152; code 5 is a client-side player failure: the page skips it but never reports it) the page skips to the next video at once and tells the server.
-- This RPC only RECORDS A FLAG. It never touches public.videos. An admin or the hourly SQL below decides.
begin;

create table if not exists public.video_playable_flags (
  external_id      text primary key check (external_id ~ '^[A-Za-z0-9_-]{11}$'),
  code             int  not null,
  reports          int  not null default 1,
  first_flagged_at timestamptz not null default now(),
  last_flagged_at  timestamptz not null default now()
);
alter table public.video_playable_flags enable row level security;
revoke all on public.video_playable_flags from public, anon, authenticated;

create or replace function public.flag_video_unplayable(p_external_id text, p_code int)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare existing public.video_playable_flags%rowtype; recent int; n int;
begin
  if p_external_id is null or p_external_id !~ '^[A-Za-z0-9_-]{11}$' or p_code is null or p_code not in (100, 101, 150, 152) then
    return jsonb_build_object('ok', false, 'error', 'bad input');
  end if;
  -- only a video we actually LIST: active and published (never an inactive, unavailable, private or unapproved row; anyone can call this with the public anon key)
  if not exists (select 1 from public.videos v where v.provider = 'youtube' and v.external_id = p_external_id and v.embed_status = 'active' and v.review_status = 'approved') then
    return jsonb_build_object('ok', false, 'error', 'unknown video');
  end if;
  -- ATOMIC: one transaction-scoped try-lock serialises every call (the work below is a few indexed reads, so this costs nothing). Without it the 200/hour cap is a count followed by an
  -- insert and concurrent first reports overshoot it, and two first reports of one video race on the insert. Everything after this line sees the other callers' committed rows.
  -- try-lock, not a wait: an anon caller never queues behind the lock (a burst of calls cannot pile up); a busy lock just means "try later", the page does not retry.
  if not pg_try_advisory_xact_lock(hashtext('flag_video_unplayable')) then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;
  select * into existing from public.video_playable_flags where external_id = p_external_id for update;
  if found then
    -- per video: at most one count a minute (a loop or a hammering client cannot inflate it)
    if existing.last_flagged_at > now() - interval '1 minute' then return jsonb_build_object('ok', true, 'counted', false); end if;
    update public.video_playable_flags set reports = reports + 1, code = p_code, last_flagged_at = now() where external_id = p_external_id;
    return jsonb_build_object('ok', true, 'counted', true);
  end if;
  -- global: at most 200 NEW flagged videos an hour
  select count(*) into recent from public.video_playable_flags where first_flagged_at > now() - interval '1 hour';
  if recent >= 200 then return jsonb_build_object('ok', false, 'error', 'rate limited'); end if;
  insert into public.video_playable_flags (external_id, code) values (p_external_id, p_code) on conflict (external_id) do nothing;
  get diagnostics n = row_count;   -- counted is what the insert really did (0 rows = it lost a race, which the lock above rules out; reported honestly anyway)
  return jsonb_build_object('ok', true, 'counted', n = 1);
end $$;
revoke all on function public.flag_video_unplayable(text, int) from public;
grant execute on function public.flag_video_unplayable(text, int) to anon, authenticated;

commit;

-- ADMIN REVIEW (read only): videos several players refused, still listed.
--   select f.external_id, v.title, f.code, f.reports, f.last_flagged_at
--     from public.video_playable_flags f join public.videos v on v.provider='youtube' and v.external_id=f.external_id
--    where v.embed_status='active' and f.reports >= 3 order by f.reports desc;
-- CONFIRM = a separate, reviewed step: save public.videos_playable_prestate (as the PLAYABLE_ONLY draft does) then set embed_status='unavailable'. This file never hides anything.
