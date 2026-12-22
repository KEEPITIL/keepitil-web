// node --test assets/js/connect-venue-services.test.mjs
// Instant-publish listings (Joseph 2026-12-14): Venue and Services profiles that their owners published appear on /connect, matching the brand/organizer roster pattern. Published only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../../', import.meta.url);
const JS = readFileSync(new URL('assets/js/pages/connect-roster.js', root), 'utf8');
const HTML = readFileSync(new URL('connect/index.html', root), 'utf8');

test('a Services tab exists, is styled, deep-linkable, and has a label + kind match; Venues tab is unchanged', () => {
  assert.match(HTML, /<button data-k="venue">Venues<\/button>\s*<button data-k="services">Services<\/button>/);
  assert.match(HTML, /\.seg button\[data-k=services\]\.on\{/);
  assert.match(HTML, /\.kind\.services\{/);
  assert.match(JS, /\['artist','brand','venue','services','event'\]\.indexOf\(_k\)/);
  assert.match(JS, /services:'Services'/);
  assert.match(JS, /services:\['services'\]/);
});
test('the read is profile_meta, published only, venue/services by account_type or entity_category, anon REST, only public columns', () => {
  const m = JS.match(/fetch\(U\+'(\/rest\/v1\/profile_meta\?[^']+)'/);
  assert.ok(m); const q = m[1];
  assert.match(q, /status=eq\.published/);
  assert.ok(q.includes('account_type.in.(brand,organizer,venue,services)'));
  assert.ok(q.includes('entity_category.in.(venue,services)'));
  assert.ok(!/rpc\//.test(q) && !/book_email/.test(q));
  for (const c of q.match(/select=([^&]+)/)[1].split(',')) assert.ok(['slug', 'display_name', 'account_type', 'entity_category', 'location', 'cover_url', 'avatar_url'].includes(c), c);
});
function run(rows, have = {}) {
  const i = JS.indexOf("fetch(U+'/rest/v1/profile_meta?"), j = JS.indexOf('/* ARTIST CARDS = ARTIST ARTICLES');
  const block = JS.slice(i, j); const DATA = []; let refreshed = 0;
  const fake = { then(f) { f({ json: () => rows }); return { then(g) { g(rows); return { catch() {} }; } }; } };
  const ctx = vm.createContext({ DATA, U: 'u', K: 'k', _dedupe: () => have, _refresh: () => { refreshed++; }, _done: () => {}, fetch: () => fake, Array, String });
  vm.runInContext(block, ctx); return { DATA, refreshed };
}
test('rows become Venue / Services / Brand / Organizer cards linking to the profile; unknown categories are dropped', () => {
  const { DATA, refreshed } = run([
    { slug: 'the-room', display_name: 'The Room', account_type: 'venue', location: 'Long Beach', avatar_url: 'a.png' },
    { slug: 'sound-co', display_name: 'Sound Co', account_type: null, entity_category: 'services', cover_url: 'c.png' },
    { slug: 'brandy', display_name: 'Brandy', account_type: 'brand' },
    { slug: 'orgy', display_name: 'Org', account_type: 'organizer' },
    { slug: 'dj', display_name: 'DJ', account_type: 'user', entity_category: 'artist' },
  ]);
  const by = Object.fromEntries(DATA.map((d) => [d.blog, d.kinds[0]]));
  assert.deepEqual(by, { '/profile?slug=the-room': 'venue', '/profile?slug=sound-co': 'services', '/profile?slug=brandy': 'brand', '/profile?slug=orgy': 'organizer' });
  assert.equal(DATA[0].city, 'Long Beach'); assert.equal(DATA[0].img, 'a.png'); assert.equal(DATA[1].img, 'c.png');
  assert.equal(refreshed, 1);
});
test('account_type wins over entity_category; duplicates already on the Scene are skipped', () => {
  let r = run([{ slug: 'x', display_name: 'X', account_type: 'brand', entity_category: 'venue' }]); assert.equal(r.DATA[0].kinds[0], 'brand');
  r = run([{ slug: 'x', display_name: 'The Room', account_type: 'venue' }], { 'the room': 1 }); assert.equal(r.DATA.length, 0);
});
test('Joe 12-22: Artists/Brands/Venues/Events tabs always show; only Services waits for a listing (syncTabs rule)', () => {
  assert.match(JS, /var has=k=>k!=='services'\|\|cnt\(k\)>0;/);
});
