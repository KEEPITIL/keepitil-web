// KEEPITIL Radio Phase 1: config-driven stations (max 5, a missing playlist hides its tile), the cover denylist the bar skips, the playlist verifier, AASA + Listen link, and the platform_config draft.
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/radio-phase1.pglite.test.mjs   (the SQL tests skip without it)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evaluatePlaylist, extractPlaylist } from '../scripts/verify-radio-playlists.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const BAR = fs.readFileSync(path.join(root, 'assets/js/keepitil-radio.js'), 'latin1');
const slice = (a, b) => { const i = BAR.indexOf(a), j = BAR.indexOf(b, i + 1); assert.ok(i > 0 && j > i, 'markers: ' + a); return BAR.slice(i, j); };
const CFG = slice('/* @kil-radio-config', '/* @end-kil-radio-config */');
const lib = vm.runInNewContext(CFG + '\n({ kilCleanStations, kilDenyMap, kilIsDenied, KIL_MAX_STATIONS })', {});
const clean = (l) => JSON.parse(JSON.stringify(lib.kilCleanStations(l)));
const set = (n) => ({ name: n.toUpperCase(), url: `https://soundcloud.com/illestrated-lifestyle/sets/${n}`, api: `https://api.soundcloud.com/playlists/soundcloud:playlists:${n.length}${n.charCodeAt(0)}`, art: '/assets/images/station-edm.jpg' });

test('STATIONS: up to five, in order; the sixth is dropped', () => {
  const six = ['hiphop-rap', 'edm', 'country', 'trendwave', 'keepitil-2025', 'extra'].map(set);
  assert.deepEqual(clean(six).map((s) => s.name), ['HIPHOP-RAP', 'EDM', 'COUNTRY', 'TRENDWAVE', 'KEEPITIL-2025']);
  assert.equal(lib.KIL_MAX_STATIONS, 5);
});
test('STATIONS: a missing or unusable playlist hides its station (no broken tile)', () => {
  const good = set('edm');
  const bad = [null, undefined, 'x', {}, { name: 'NO URL' }, { name: '', url: good.url }, { name: '   ', url: good.url }, { name: 'HTTP', url: 'http://soundcloud.com/a/sets/b' }, { name: 'OTHER', url: 'https://example.com/a/sets/b' },
    { name: 'BADAPI', api: 'https://example.com/playlists/1' }, { name: 'HID', url: good.url, hidden: true }, { name: 'OFF', url: good.url, enabled: false }];
  assert.deepEqual(clean([...bad, good]).map((s) => s.name), ['EDM']);
  assert.deepEqual(clean(bad), [], 'nothing usable -> empty (the bar keeps its seed station)');
  assert.deepEqual(clean(null), []); assert.deepEqual(clean([]), []);
});
test('STATIONS: duplicates collapse; art is optional (generic tile); api-only and url-only entries both work', () => {
  const a = set('edm'), noArt = { name: 'TRENDWAVE', url: 'https://soundcloud.com/illestrated-lifestyle/sets/trendwave' }, apiOnly = { name: 'API', api: 'https://api.soundcloud.com/playlists/soundcloud:playlists:5' };
  const out = clean([a, { ...a, name: 'EDM AGAIN' }, noArt, apiOnly]);
  assert.deepEqual(out.map((s) => s.name), ['EDM', 'TRENDWAVE', 'API']);
  assert.equal(out[1].art, '', 'no art -> empty (the bar draws its no-art tile)'); assert.equal(out[2].url, apiOnly.api);
});
test('DENYLIST: empty by default; ids from config (numbers or numeric strings) are denied; junk is ignored', () => {
  assert.deepEqual(Object.keys(lib.kilDenyMap(null)), []); assert.deepEqual(Object.keys(lib.kilDenyMap({ playlists: [] })), []); assert.deepEqual(Object.keys(lib.kilDenyMap({ cover_denylist: [] })), []);
  const m = lib.kilDenyMap({ cover_denylist: [2096621700, ' 2097641382 ', 'abc', '', null, {}, '12 34', -5] });
  assert.deepEqual(Object.keys(m).sort(), ['2096621700', '2097641382']);
  assert.equal(lib.kilIsDenied(m, { id: 2096621700 }), true); assert.equal(lib.kilIsDenied(m, { id: '2097641382' }), true);
  assert.equal(lib.kilIsDenied(m, { id: 5 }), false); assert.equal(lib.kilIsDenied(m, null), false); assert.equal(lib.kilIsDenied({}, { id: 2096621700 }), false);
});

// the bar's skip: run kilSkipDenied against a fake widget
function bar(denyIds, current) {
  const calls = [];
  const widget = { next: () => calls.push('next'), play: () => calls.push('play'), getCurrentSound: (cb) => cb(current()) };
  const sandbox = { widget, widgetReady: true, KIL_DENY: lib.kilDenyMap({ cover_denylist: denyIds }), kilDenySkips: 0, kilIsDenied: lib.kilIsDenied };
  const fn = slice('function kilSkipDenied(){', '\n\n');
  vm.runInNewContext(fn + '\nthis.run = kilSkipDenied;', sandbox);
  return { calls, run: () => sandbox.run(), sandbox };
}
test('SKIP: a denied track that starts playing is skipped (next + play); an allowed one is left alone; the counter resets', () => {
  let cur = { id: 111 }; const b = bar([111], () => cur);
  b.run(); assert.deepEqual(b.calls, ['next', 'play']);
  cur = { id: 222 }; b.run(); assert.deepEqual(b.calls, ['next', 'play'], 'allowed track: nothing'); assert.equal(b.sandbox.kilDenySkips, 0);
});
test('SKIP: bounded (a playlist that is all covers cannot spin forever); not-ready widget does nothing; empty denylist never skips', () => {
  const all = bar([7], () => ({ id: 7 })); for (let i = 0; i < 80; i++) all.run();
  assert.equal(all.calls.filter((c) => c === 'next').length, 50);
  const nr = bar([7], () => ({ id: 7 })); nr.sandbox.widgetReady = false; nr.run(); assert.deepEqual(nr.calls, []);
  const none = bar([], () => ({ id: 7 })); none.run(); assert.deepEqual(none.calls, []);
});
test('WIRING: the PLAY handler calls the skip; the config load uses the cleaner + denylist; stations come from platform_config only', () => {
  assert.match(BAR, /widget\.bind\(SC\.Widget\.Events\.PLAY,function\(\)\{playing=true;(?:try\{document\.dispatchEvent[^\n]*?catch\(e\)\{\})?try\{paintPlay\(\);\}catch\(e\)\{\}goLive\(\);reListenGesture\(\);kilSkipDenied\(\);/);
  assert.match(BAR, /var list = kilCleanStations\(v && v\.playlists\);\s*KIL_DENY = kilDenyMap\(v\);/);
  assert.doesNotMatch(BAR, /KIL_PL = list\.filter\(function\(p\)\{ return p && p\.url; \}\)/, 'the old unfiltered assignment is gone');
});

// verifier
const FIX = R('tests/fixtures/sc-set-edm-trimmed.html');
test('VERIFY: the saved real EDM set page passes (public, embeddable, streamable, tracks)', () => {
  const pl = extractPlaylist(FIX), r = evaluatePlaylist(pl, true);
  assert.equal(r.ok, true, r.problems.join('; ')); assert.match(r.api, /^https:\/\/api\.soundcloud\.com\/playlists\/soundcloud:playlists:\d+$/); assert.ok(r.count > 0 && r.tracks.length > 0);
});
test('VERIFY: each failure mode is caught (private, not embeddable, oEmbed down, empty, SNIP, BLOCK, not streamable, no data)', () => {
  const base = () => JSON.parse(JSON.stringify(extractPlaylist(FIX)));
  const bad = (mut, oe = true) => { const p = base(); mut(p); const r = evaluatePlaylist(p, oe); assert.equal(r.ok, false); return r.problems.join(' | '); };
  assert.match(bad((p) => { p.sharing = 'private'; }), /not public/);
  assert.match(bad((p) => { p.embeddable_by = 'me'; }), /not embeddable/);
  assert.match(bad(() => {}, false), /oEmbed/);
  assert.match(bad((p) => { p.track_count = 0; }), /no tracks/);
  assert.match(bad((p) => { p.tracks[0].policy = 'SNIP'; }), /SNIP/);
  assert.match(bad((p) => { p.tracks[1].policy = 'BLOCK'; }), /BLOCK/);
  assert.match(bad((p) => { p.tracks[0].streamable = false; }), /not streamable/);
  assert.equal(evaluatePlaylist(null).ok, false); assert.equal(extractPlaylist('<html>nope</html>'), null); assert.equal(extractPlaylist('window.__sc_hydration = [oops];</script>'), null);
});

// AASA + Listen: NOT shipped until the iOS handler is (same release)
test('AASA: no /radio or /listen path (an installed app would open links it has no handler for); the existing entries are untouched', () => {
  const d = JSON.parse(R('.well-known/apple-app-site-association')).applinks.details;
  for (const x of d) for (const p of x.paths) assert.ok(!/^\/(radio|listen)(\/|$)/.test(p), 'must not claim ' + p);
  const app = d.find((x) => x.appID === 'Q63XK428P5.com.keepitil.app');
  for (const p of ['/event/*', '/events/*', '/tickets/*']) assert.ok(app.paths.includes(p), p);
  assert.ok(d.some((x) => x.appID === 'Q63XK428P5.com.keepitil.thrive' && x.paths.includes('/join/*')));
});
test('LISTEN: no "Listen in the app" element is drawn on /radio or /create (markup, CSS or script); /listen/ stays a harmless web fallback to /radio/; no royalty text yet', () => {
  assert.match(R('listen/index.html'), /http-equiv="refresh" content="0;url=\/radio\/"/);
  for (const f of ['create/index.html', 'radio/index.html', 'assets/js/pages/radio-page.js']) assert.doesNotMatch(R(f), /Listen in the app|radioApp|rp-app|radio_listen_app|href="\/listen\/"/i, f);
  for (const f of ['create/index.html', 'radio/index.html']) assert.doesNotMatch(R(f).replace(/<!--[\s\S]*?-->/g, ''), /royalt|10%/i, 'the royalty sentence is Muse\'s: not here yet');
  assert.equal(R('radio/index.html'), R('create/index.html'));
});

// platform_config draft
const dir = process.env.KIL_PGLITE;
const PGlite = dir ? (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite : null;
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const UP = R('db/drafts/2026-12-29-radio-trendwave-flagship.sql'), DOWN = R('db/drafts/2026-12-29-radio-trendwave-flagship.rollback.sql');
const ORIG = /\$radio\$([\s\S]*?)\$radio\$/.exec(DOWN)[1];
const fill = (s) => s.replace('PLACEHOLDER_TRENDWAVE_SET_URL', 'https://soundcloud.com/illestrated-lifestyle/sets/trendwave').replace('PLACEHOLDER_TRENDWAVE_API_URL', 'https://api.soundcloud.com/playlists/soundcloud:playlists:11')
  .replace('PLACEHOLDER_FLAGSHIP_SET_URL', 'https://soundcloud.com/illestrated-lifestyle/sets/keepitil-2025').replace('PLACEHOLDER_FLAGSHIP_API_URL', 'https://api.soundcloud.com/playlists/soundcloud:playlists:22');
async function db() { const d = new PGlite(); await d.exec(`create table public.platform_config(key text primary key, value text); insert into public.platform_config values ('radio_playlists', $$${ORIG}$$);`); return d; }
const val = async (d) => JSON.parse((await d.query(`select value from public.platform_config where key='radio_playlists'`)).rows[0].value);
test('SQL draft: refuses to run with PLACEHOLDERs, bad URLs or a malformed row; nothing is written then', { skip }, async () => {
  const d = await db();
  await assert.rejects(d.exec(UP), /fill in the four PLACEHOLDER/);
  await assert.rejects(d.exec(fill(UP).replace('https://soundcloud.com/illestrated-lifestyle/sets/trendwave', 'http://evil.example/x')), /must be https:\/\/soundcloud\.com/);
  await assert.rejects(d.exec(fill(UP).replace('https://api.soundcloud.com/playlists/soundcloud:playlists:11', 'https://example.com/p')), /api URLs must be/);
  await d.exec(`update public.platform_config set value='{"x":1}' where key='radio_playlists'`);
  await assert.rejects(d.exec(fill(UP)), /row missing or not/);
  assert.deepEqual(await val(d), { x: 1 });
});
test('SQL draft: adds TRENDWAVE and KEEPITIL 2025 (no art) + an empty denylist, keeps the three stations, is idempotent, and the rollback restores the original exactly', { skip }, async () => {
  const d = await db(), before = await val(d);
  await d.exec(fill(UP)); const a = await val(d);
  assert.deepEqual(a.playlists.map((p) => p.name), ['HIPHOP/RAP', 'EDM', 'COUNTRY', 'TRENDWAVE', 'KEEPITIL 2025']);
  assert.deepEqual(a.playlists.slice(0, 3), before.playlists); assert.deepEqual(a.cover_denylist, []); assert.ok(a.playlists.slice(3).every((p) => !('art' in p)));
  await d.exec(fill(UP)); assert.deepEqual(await val(d), a, 'second run changes nothing');
  await d.exec(`update public.platform_config set value = (value::jsonb || '{"cover_denylist":[5]}'::jsonb)::text where key='radio_playlists'`); await d.exec(fill(UP));
  assert.deepEqual((await val(d)).cover_denylist, [5], 'an existing denylist is kept');
  await d.exec(DOWN); assert.deepEqual(await val(d), before);
});
test('SQL draft: loads through the bar\'s own cleaner as exactly five usable stations', { skip }, async () => {
  const d = await db(); await d.exec(fill(UP)); const a = await val(d);
  assert.equal(clean(a.playlists).length, 5);
});
test('SQL draft: DRAFT header, no service-role wording (secret-guard), rollback is a single update', () => {
  assert.match(UP, /^-- DRAFT, NOT APPLIED/); assert.doesNotMatch(UP + DOWN, /service_role/);
  assert.equal((DOWN.match(/^update /gm) || []).length, 1);
});
