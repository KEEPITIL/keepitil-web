-- PLAYABLE ONLY (Joe 2026-12-22: "Should only allow videos that can play on the app"): HIDE stored videos that YouTube will not play inside the page.
-- NOTHING IS DELETED. A bad row goes embed_status 'active' -> 'unavailable' (the feed lists only active). Its previous state is SAVED first in public.videos_playable_prestate,
-- and PLAYABLE_ONLY_hide_videos.DRAFT.rollback.sql puts every saved row back exactly as it was.
-- The id list below is the result of reading YouTube's watch page for all 982 active approved videos on 2026-12-22 (14 cannot play embedded: age-restricted, unavailable, or not yet live). 0 reads were undecided.
-- DRAFT: not applied. Needs Muse PASS + a sha256 dump of public.videos first (KODE applies). One new small table (RLS on, no policies, no grants) + one update of rows named in the list.
begin;
create table if not exists public.videos_playable_prestate (
  id uuid primary key,                 -- public.videos.id
  external_id text not null,
  embed_status text not null, health_checked_at timestamptz, metadata jsonb, updated_at timestamptz,   -- the row as it was
  reason text not null default '', hidden_at timestamptz not null default now()
);
alter table public.videos_playable_prestate enable row level security; alter table public.videos_playable_prestate force row level security;
revoke all on public.videos_playable_prestate from public, anon, authenticated;

-- the run lock check-playable uses (one row, RLS on, no grants; the function reaches it with the service client). Seeded far in the past so the first run goes.
create table if not exists public.playable_run_lock (id int primary key check (id = 1), last_run_at timestamptz not null);
alter table public.playable_run_lock enable row level security; alter table public.playable_run_lock force row level security;
revoke all on public.playable_run_lock from public, anon, authenticated;
insert into public.playable_run_lock values (1, 'epoch') on conflict (id) do nothing;

create temp table pv_bad (external_id text primary key, reason text) on commit drop;
insert into pv_bad values
  ('nXTdp7VLPLA', 'playability UNPLAYABLE (Video unavailable)'),
  ('vv5D6uu85ZE', 'playability UNPLAYABLE (Video unavailable)'),
  ('_gxrLiTf-iU', 'playability UNPLAYABLE (Video unavailable)'),
  ('-JwoD75aQb8', 'playability LIVE_STREAM_OFFLINE (This live event will begin in a few moments.)'),
  ('d0PHFuDZa10', 'playability LOGIN_REQUIRED (Sign in to confirm your age)'),
  ('tIHOUBLcPTA', 'playability UNPLAYABLE (Video unavailable)'),
  ('jDc2pCmqleE', 'playability LOGIN_REQUIRED (Sign in to confirm your age)'),
  ('HvPNdPvBnUA', 'playability UNPLAYABLE (Video unavailable)'),
  ('yK6ox0WGQqI', 'playability UNPLAYABLE (Video unavailable)'),
  ('jpmxfqQYah0', 'playability UNPLAYABLE (Video unavailable)'),
  ('J4SU7mvsQdw', 'playability UNPLAYABLE (Video unavailable)'),
  ('BTuBIdI-4ys', 'playability LOGIN_REQUIRED (Sign in to confirm your age)'),
  ('jexS1iLBV9U', 'playability LOGIN_REQUIRED (Sign in to confirm your age)'),
  ('lp_aeRK4t3o', 'playability LIVE_STREAM_OFFLINE (This live event will begin in a few moments.)');

-- 1) DRY RUN (read only): select v.external_id, v.title, v.embed_status from public.videos v join pv_bad b using (external_id) where v.provider='youtube';
-- 2) save the previous state, then hide
insert into public.videos_playable_prestate (id, external_id, embed_status, health_checked_at, metadata, updated_at, reason)
  select v.id, v.external_id, v.embed_status, v.health_checked_at, v.metadata, v.updated_at, b.reason
    from public.videos v join pv_bad b using (external_id) where v.provider = 'youtube' and v.embed_status = 'active'
  on conflict (id) do nothing;
update public.videos v set embed_status = 'unavailable', health_checked_at = now(), updated_at = now()   -- updated_at = the prestate's hidden_at (same transaction, same now()): the rollback's guard
 where v.provider = 'youtube' and v.embed_status = 'active' and v.id in (select p.id from public.videos_playable_prestate p join pv_bad b using (external_id));
-- 3) proof: every hidden row has its saved state (expected: 14 / 14)
select count(*) as hidden_now, count(*) filter (where p.id is not null) as with_saved_state from public.videos v join public.videos_playable_prestate p on p.id = v.id where v.embed_status = 'unavailable';
commit;
