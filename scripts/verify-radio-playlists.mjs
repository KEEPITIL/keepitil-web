#!/usr/bin/env node
// KEEPITIL Radio: verify each station is PUBLIC, EMBEDDABLE and FULL-STREAM before it goes live.
//   node scripts/verify-radio-playlists.mjs <set-url> [<set-url> ...]      (network: reads the public SoundCloud set page + oEmbed; no key, no account, no writes)
//   node scripts/verify-radio-playlists.mjs --config                       (reads the URLs from platform_config.radio_playlists via the public anon REST endpoint the site itself uses)
// Exit 0 only if EVERY playlist passes. Prints each playlist's API url (for platform_config.api), its track count and the first tracks' ids + titles (for the cover denylist).
// Pure part (evaluatePlaylist) is unit-tested against a saved page; the checks are:
//   public     sharing === 'public'                      embeddable  embeddable_by === 'all' AND the oEmbed endpoint answers
//   full-stream every track the page lists in detail is streamable !== false and its policy is not SNIP or BLOCK (SNIP = 30-second preview only)
//   non-empty  track_count > 0
export function extractPlaylist(html) {
  const m = /window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/.exec(String(html || ''));
  if (!m) return null;
  let d; try { d = JSON.parse(m[1]); } catch { return null; }
  const e = Array.isArray(d) ? d.find((x) => x && x.hydratable === 'playlist') : null;
  return e && e.data ? e.data : null;
}
export function evaluatePlaylist(pl, oembedOk = true) {
  const problems = [];
  if (!pl) return { ok: false, problems: ['no playlist data on the page (private, deleted or not a set URL)'], tracks: [] };
  if (pl.sharing !== 'public') problems.push(`not public (sharing=${pl.sharing})`);
  if (pl.embeddable_by !== 'all') problems.push(`not embeddable (embeddable_by=${pl.embeddable_by})`);
  if (!oembedOk) problems.push('oEmbed does not answer');
  if (!(pl.track_count > 0)) problems.push('no tracks');
  const detailed = (pl.tracks || []).filter((t) => t && (t.title || t.streamable !== undefined && t.streamable !== null));
  for (const t of detailed) {
    if (t.streamable === false) problems.push(`track ${t.id} not streamable`);
    if (t.policy === 'SNIP' || t.policy === 'BLOCK') problems.push(`track ${t.id} is ${t.policy} (preview only / blocked)`);
  }
  return { ok: problems.length === 0, problems, api: pl.id ? `https://api.soundcloud.com/playlists/soundcloud:playlists:${pl.id}` : null, count: pl.track_count || 0, tracks: detailed.map((t) => ({ id: t.id, title: t.title || '' })) };
}
async function check(url) {
  const ua = { headers: { 'user-agent': 'Mozilla/5.0 (keepitil radio verify)' } };
  const page = await fetch(url, ua).then((r) => (r.ok ? r.text() : ''), () => '');
  const oe = await fetch('https://soundcloud.com/oembed?format=json&url=' + encodeURIComponent(url), ua).then((r) => r.ok, () => false);
  return { url, ...evaluatePlaylist(extractPlaylist(page), oe) };
}
async function main(argv) {
  let urls = argv.filter((a) => a !== '--config');
  if (argv.includes('--config')) {
    const SUPA = process.env.KIL_SUPABASE_URL, KEY = process.env.KIL_SUPABASE_ANON;
    if (!SUPA || !KEY) { console.error('--config needs KIL_SUPABASE_URL and KIL_SUPABASE_ANON (the public values the site ships)'); return 2; }
    const rows = await fetch(`${SUPA}/rest/v1/platform_config?select=value&key=eq.radio_playlists`, { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } }).then((r) => r.json());
    let v = rows && rows[0] && rows[0].value; if (typeof v === 'string') v = JSON.parse(v);
    urls = ((v && v.playlists) || []).map((p) => p.url);
  }
  if (!urls.length) { console.error('no playlist URLs'); return 2; }
  let bad = 0;
  for (const u of urls) {
    const r = await check(u);
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${u}\n      api=${r.api}  tracks=${r.count}${r.problems.length ? '\n      ' + r.problems.join('\n      ') : ''}\n      first tracks: ${r.tracks.slice(0, 5).map((t) => t.id + ' ' + t.title).join(' | ')}`);
    if (!r.ok) bad++;
  }
  return bad ? 1 : 0;
}
import { fileURLToPath } from 'node:url';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2)).then((c) => process.exit(c));
