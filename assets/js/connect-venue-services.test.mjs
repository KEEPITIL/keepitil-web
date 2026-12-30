// node --test assets/js/connect-venue-services.test.mjs
// Instant-publish listings (Joseph 2026-12-14): Venue and Services profiles that their owners published appear on /connect, matching the brand/organizer roster pattern. Published only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const KIND = createRequire(import.meta.url)('./kil-profile-kind.js');

const root = new URL('../../', import.meta.url);
const JS = readFileSync(new URL('assets/js/pages/connect-roster.js', root), 'utf8');
const HTML = readFileSync(new URL('connect/index.html', root), 'utf8');

test('Connect has no Services tab (Joe 12-22 17:40: exactly Artists | Brands | Venues); Venues tab is deep-linkable', () => {
  assert.match(HTML, /<button data-k="brand">Brands<\/button>\s*<button data-k="venue">Venues<\/button>\s*<button data-k="maps" aria-controls="mapSec">Maps<\/button>\s*<\/div>/);
  assert.doesNotMatch(HTML, /data-k="services"/);
  assert.match(JS, /\['artist','brand','venue'\]\.indexOf\(_k\)/);
});
test('the read is profile_meta, published only, venue/services by account_type or entity_category, anon REST, only public columns', () => {
  const m = JS.match(/load\('profile',U\+'(\/rest\/v1\/profile_meta\?[^']+)'/);
  assert.ok(m); const q = m[1];
  assert.match(q, /status=eq\.published/);
  assert.ok(q.includes('account_type.in.(brand,organizer,venue,services,editorial_brand,editorial_organizer,editorial_venue)'));
  assert.ok(q.includes('entity_category.in.(brand,organizer,venue,services)'));
  assert.ok(!/rpc\//.test(q) && !/book_email/.test(q));
  for (const c of q.match(/select=([^&]+)/)[1].split(',')) assert.ok(['slug', 'display_name', 'account_type', 'entity_category', 'location', 'cover_url', 'avatar_url'].includes(c), c);
});
function run(rows, have = {}) {
  const i = JS.indexOf("LOADERS.profile=function"), j = JS.indexOf('/* ARTIST CARDS = ARTIST ARTICLES');
  const block = JS.slice(i, j); const DATA = []; let refreshed = 0;
  const load = (_n, _u, cb) => cb(rows);
  const ctx = vm.createContext({ DATA, U: 'u', K: 'k', _dedupe: () => have, _refresh: () => { refreshed++; }, _done: () => {}, load, LOADERS: {}, Array, String, window: { KilProfileKind: KIND } });
  vm.runInContext(block, ctx); return { DATA, refreshed };
}
test('rows become Venue / Brand / Organizer cards linking to the profile; Services and unknown categories are dropped', () => {
  const { DATA, refreshed } = run([
    { slug: 'the-room', display_name: 'The Room', account_type: 'venue', location: 'Long Beach', avatar_url: 'a.png' },
    { slug: 'sound-co', display_name: 'Sound Co', account_type: null, entity_category: 'services', cover_url: 'c.png' },
    { slug: 'brandy', display_name: 'Brandy', account_type: 'brand' },
    { slug: 'orgy', display_name: 'Org', account_type: 'organizer' },
    { slug: 'dj', display_name: 'DJ', account_type: 'user', entity_category: 'artist' },
  ]);
  const by = Object.fromEntries(DATA.map((d) => [d.blog, d.kinds[0]]));
  assert.deepEqual(by, { '/profile?slug=the-room': 'venue', '/profile?slug=brandy': 'brand', '/profile?slug=orgy': 'organizer' });
  assert.equal(DATA[0].city, 'Long Beach'); assert.equal(DATA[0].img, 'a.png');
  assert.equal(refreshed, 0, 'the loader (not the row handler) repaints');
});
test('entity_category wins over account_type (the admin\'s choice; one canonical kind); duplicates already on the Scene are skipped', () => {
  let r = run([{ slug: 'x', display_name: 'X', account_type: 'brand', entity_category: 'venue' }]); assert.equal(r.DATA[0].kinds[0], 'venue');
  r = run([{ slug: 'x', display_name: 'The Room', account_type: 'venue' }], { 'the room': 1 }); assert.equal(r.DATA.length, 0);
});
test('Joe 12-22 17:40: every Connect tab always shows (syncTabs has no hide rule)', () => {
  assert.match(JS, /var has=k=>true;/);
});
test('12-22: the real prod account_type values (editorial_brand/organizer/venue) and entity_category brand/organizer reach their Connect tab; editorial_artist and subscriber_profile do not', () => {
  const { DATA } = run([
    { slug: 'b1', display_name: 'B1', account_type: 'editorial_brand' }, { slug: 'o1', display_name: 'O1', account_type: 'editorial_organizer' }, { slug: 'v1', display_name: 'V1', account_type: 'editorial_venue' },
    { slug: 'b2', display_name: 'B2', account_type: 'subscriber_profile', entity_category: 'brand' }, { slug: 'o2', display_name: 'O2', account_type: null, entity_category: 'organizer' },
    { slug: 'a1', display_name: 'A1', account_type: 'editorial_artist', entity_category: 'artist' }, { slug: 's1', display_name: 'S1', account_type: 'subscriber_profile' },
  ]);
  assert.deepEqual(Object.fromEntries(DATA.map((d) => [d.blog, d.kinds[0]])), { '/profile?slug=b1': 'brand', '/profile?slug=o1': 'organizer', '/profile?slug=v1': 'venue', '/profile?slug=b2': 'brand', '/profile?slug=o2': 'organizer' });
});
