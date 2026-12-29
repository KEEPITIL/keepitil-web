-- DRAFT, NOT APPLIED (KEEPITIL Radio Phase 1). Muse PASS + sha256 dump + rollback first; KODE applies, and ONLY after Muse supplies the two playlist URLs below.
-- Adds the Trendwave and KEEPITIL 2025 stations to platform_config.radio_playlists (a TEXT column holding JSON) and an EMPTY cover denylist. The radio bar already reads this row, so no deploy is needed.
-- Replace the four PLACEHOLDER values before running. The guard raises if any is left, if a URL is not a SoundCloud address, or if the row is not in the expected shape; nothing is written then.
-- Idempotent: a station already present (same name) is not added twice; an existing cover_denylist is kept. Art is intentionally NOT set: the bar shows the generic station tile until Muse sends art.
do $$
declare
  cur  jsonb;
  pls  jsonb;
  tw_url  text := 'PLACEHOLDER_TRENDWAVE_SET_URL';     -- e.g. https://soundcloud.com/illestrated-lifestyle/sets/trendwave
  tw_api  text := 'PLACEHOLDER_TRENDWAVE_API_URL';     -- https://api.soundcloud.com/playlists/soundcloud:playlists:<id>  (the id from the set page's twitter:player / scripts/verify-radio-playlists.mjs)
  fl_url  text := 'PLACEHOLDER_FLAGSHIP_SET_URL';      -- the KEEPITIL 2025 flagship set
  fl_api  text := 'PLACEHOLDER_FLAGSHIP_API_URL';
begin
  if tw_url like 'PLACEHOLDER%' or tw_api like 'PLACEHOLDER%' or fl_url like 'PLACEHOLDER%' or fl_api like 'PLACEHOLDER%' then raise exception 'radio_playlists: fill in the four PLACEHOLDER values first'; end if;
  if tw_url !~ '^https://soundcloud\.com/[^ ]+$' or fl_url !~ '^https://soundcloud\.com/[^ ]+$' then raise exception 'radio_playlists: the set URLs must be https://soundcloud.com/...'; end if;
  if tw_api !~ '^https://api\.soundcloud\.com/playlists/[^ ]+$' or fl_api !~ '^https://api\.soundcloud\.com/playlists/[^ ]+$' then raise exception 'radio_playlists: the api URLs must be https://api.soundcloud.com/playlists/...'; end if;
  select value::jsonb into cur from public.platform_config where key = 'radio_playlists' for update;
  if cur is null or coalesce(jsonb_typeof(cur->'playlists'), '') <> 'array' then raise exception 'radio_playlists: row missing or not {"playlists": [...]}'; end if;
  pls := cur->'playlists';
  if not exists (select 1 from jsonb_array_elements(pls) e where e->>'name' = 'TRENDWAVE') then
    pls := pls || jsonb_build_array(jsonb_build_object('name', 'TRENDWAVE', 'url', tw_url, 'api', tw_api));
  end if;
  if not exists (select 1 from jsonb_array_elements(pls) e where e->>'name' = 'KEEPITIL 2025') then
    pls := pls || jsonb_build_array(jsonb_build_object('name', 'KEEPITIL 2025', 'url', fl_url, 'api', fl_api));
  end if;
  cur := jsonb_set(cur, '{playlists}', pls);
  if not (cur ? 'cover_denylist') then cur := cur || jsonb_build_object('cover_denylist', '[]'::jsonb); end if;
  update public.platform_config set value = cur::text where key = 'radio_playlists';
end $$;
