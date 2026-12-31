// node --test assets/js/connect-map-ui.test.mjs
// Connect Maps UI logic (assets/js/pages/connect-map.js) against a FAKE Leaflet and a fake events read: search narrows the pins, venue badges need the same city, ended events drop off,
// a failed or stale events read is retried, the "Tickets link" label, the Near me note before the permission prompt, the city picker, and mock tiles. No network, no live tiles.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const root = new URL('../../', import.meta.url);
const rd = (p) => readFileSync(new URL(p, root), 'utf8');
const HTML = rd('connect/index.html'), CORE = rd('assets/js/connect-map-core.js'), UI = rd('assets/js/pages/connect-map.js');
const tick = (w, ms = 5) => new Promise((r) => w.setTimeout(r, ms));
const H = 3600e3;
const wins = []; after(() => wins.forEach((w) => { try { w.close(); } catch (e) { /* closed */ } }));
const J = (x) => JSON.parse(JSON.stringify(x));

function fakeLeaflet(rec) {
  return {
    map() { const m = { _z: 4, setView(ll, z) { this._z = z; rec.views.push([ll, z]); return this; }, getZoom() { return this._z; }, on() { return this; }, invalidateSize() {}, fitBounds() { this._z = 10; }, getBoundsZoom() { return 10; },
      latLngToContainerPoint(ll) { return { x: (ll[1] + 180) * 5000, y: (90 - ll[0]) * 5000 }; }, removeLayer() {} }; return m; },
    tileLayer(url) { rec.tiles.push(url); return { addTo() { return this; } }; },
    layerGroup() { const items = []; return { addTo() { return this; }, clearLayers() { items.length = 0; }, addLayer(x) { items.push(x); }, items }; },
    marker(ll, o) { return { ll, o, on() { return this; } }; }, divIcon(o) { return o; },
    latLngBounds(a) { return { getNorthEast() { return { distanceTo() { return 1e6; } }; }, getSouthWest() { return {}; } }; },
    circleMarker() { return { addTo() { return this; } }; }
  };
}
// events: array | function(callNo) -> array | throws. entries: roster listings.
async function open({ events = [], entries = [], tiles, phone = false, geo = null, retryMs = 5 } = {}) {
  const w = new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://keepitil.com/connect/', pretendToBeVisual: true }).window;
  wins.push(w); const rec = { views: [], tiles: [], fetches: 0, geoCalls: 0 };
  let now = NOW; const realNow = w.Date.now; w.Date.now = () => now + (rec.skip || 0);
  w.matchMedia = (q) => ({ matches: phone && /pointer:coarse/.test(q), addEventListener() {}, addListener() {} });
  if (geo) w.navigator.geolocation = { getCurrentPosition: (ok, bad) => { rec.geoCalls++; geo(ok, bad); } };
  if (tiles) w.__KIL_MAP_TILES = tiles;
  w.L = fakeLeaflet(rec);
  w.fetch = (u) => { rec.fetches++; const v = typeof events === 'function' ? events(rec.fetches) : events; if (v instanceof Error) return Promise.reject(v); return Promise.resolve({ ok: true, json: () => Promise.resolve(v) }); };
  w.eval(CORE); w.eval(UI);
  w.KilConnectMap._setRetryMs(retryMs);
  const get = () => entries;
  const api = { w, rec, get, key: '', open: async (key = '') => { api.key = key; await w.KilConnectMap.open(get, key); }, update: (key) => { api.key = key; w.KilConnectMap.update(get, key); }, pins: () => J(w.KilConnectMap._pins()), names: () => J(w.KilConnectMap._pins().map((p) => p.name).sort()), tick: (ms) => tick(w, ms), advance: (ms) => { rec.skip = (rec.skip || 0) + ms; }, realNow };
  return api;
}
// pinned clock (noon Pacific): "Tonight" must not depend on the hour the suite runs
const NOW = Date.parse('2026-12-30T20:00:00Z');
const ev = (o) => Object.assign({ id: Math.random(), slug: 'e-' + Math.random().toString(36).slice(2, 8), title: 'Show', venue: '', city: 'Los Angeles', state: 'CA', starts_at: new Date(NOW + 2 * H).toISOString(), ends_at: null, tz: 'America/Los_Angeles', cover_url: '', source_url: null }, o);

test('search: pins follow the roster search, including event title, venue and city (Echo, #748)', async () => {
  const events = [ev({ slug: 'a', title: 'Bass Night', venue: 'Warehouse', city: 'Los Angeles' }), ev({ slug: 'b', title: 'Sunset Set', venue: 'Pier', city: 'Austin', state: 'TX' }), ev({ slug: 'c', title: 'Techno Friday', venue: 'The Club', city: 'Anaheim' })];
  const m = await open({ events, entries: [{ name: 'DJ Alpha', kind: 'artist', city: 'Garden Grove, CA', img: '', href: '/article/artist/dj-a/' }] });
  await m.open('');
  assert.deepEqual(m.names(), ['Bass Night', 'DJ Alpha', 'Sunset Set', 'Techno Friday']);
  m.update('austin'); assert.deepEqual(m.names().filter((n) => n !== 'DJ Alpha'), ['Sunset Set'], 'city');
  m.update('bass'); assert.deepEqual(m.names().filter((n) => n !== 'DJ Alpha'), ['Bass Night'], 'title');
  m.update('the club'); assert.deepEqual(m.names().filter((n) => n !== 'DJ Alpha'), ['Techno Friday'], 'venue');
  m.update('ZZZ nothing'); assert.deepEqual(m.names().filter((n) => n !== 'DJ Alpha'), [], 'no event matches');
  m.update(''); assert.equal(m.names().length, 4, 'clearing the search brings them all back');
});
test('venue badges need the same venue: name AND city AND state. A same-name venue elsewhere gets none (Echo, #748)', async () => {
  const events = [ev({ slug: 'x', title: 'Late Show', venue: 'The Club', city: 'Los Angeles', state: 'CA' })];
  const entries = [{ name: 'The Club', kind: 'venue', city: 'Los Angeles, CA', img: '', href: '/venue?v=club-la' }, { name: 'The Club', kind: 'venue', city: 'Austin, TX', img: '', href: '/venue?v=club-atx' }, { name: 'Other Place', kind: 'venue', city: 'Los Angeles, CA', img: '', href: '/venue?v=other' }];
  const m = await open({ events, entries }); await m.open('');
  const badges = (href) => m.pins().find((p) => p.href === href).badges;
  assert.deepEqual(badges('/venue?v=club-la'), ['Tonight']); assert.deepEqual(badges('/venue?v=club-atx'), []); assert.deepEqual(badges('/venue?v=other'), []);
});
test('venue key: a same-name venue in a same-name city in ANOTHER state gets no badge; a blank or state-less city never matches (Echo, #749 follow-up)', async () => {
  // only Portland, OR is in the map's city list, so the Maine show has no pin of its own, but it must not light up the Oregon club either
  const events = [ev({ slug: 'me', title: 'Maine Show', venue: 'The Club', city: 'Portland', state: 'ME' }), ev({ slug: 'nocity', title: 'No City', venue: 'Blank Bar', city: '', state: 'OR' })];
  const entries = [{ name: 'The Club', kind: 'venue', city: 'Portland, OR', img: '', href: '/venue?v=club-or' }, { name: 'Blank Bar', kind: 'venue', city: 'Portland, OR', img: '', href: '/venue?v=blank-or' }];
  const m = await open({ events, entries }); await m.open('');
  const badges = (href) => m.pins().find((p) => p.href === href).badges;
  assert.deepEqual(badges('/venue?v=club-or'), [], 'Portland, ME is not Portland, OR'); assert.deepEqual(badges('/venue?v=blank-or'), [], 'an event with no city matches no venue');
  const same = await open({ events: [ev({ slug: 'or', title: 'Oregon Show', venue: 'The Club', city: 'Portland', state: 'OR' })], entries }); await same.open('');
  assert.deepEqual(same.pins().find((p) => p.href === '/venue?v=club-or').badges, ['Tonight'], 'the same club in the same city and state does get it');
});
test('Core.venueKey / placeKey: state from the column or a "City, ST" suffix (name or code, ZIP ignored); mismatches and blanks give no key', () => {
  const C = require('./connect-map-core.js');
  assert.equal(C.venueKey('The Club', 'Springfield, IL'), 'the club|springfield|il');
  assert.equal(C.venueKey('The Club', 'Springfield', 'Illinois'), 'the club|springfield|il');
  assert.equal(C.venueKey('THE CLUB', 'springfield', 'il'), C.venueKey('The Club', 'Springfield, IL'));
  assert.notEqual(C.venueKey('The Club', 'Springfield, MA'), C.venueKey('The Club', 'Springfield, IL'));
  assert.equal(C.venueKey('The Club', 'Westminster, CA 92683'), 'the club|westminster|ca');
  for (const a of [['The Club', '', ''], ['The Club', 'Springfield'], ['The Club', 'Springfield, MA', 'IL'], ['', 'Springfield', 'IL'], ['The Club', ', CA'], [null, null, null]]) assert.equal(C.venueKey(...a), '', JSON.stringify(a));
});
test('ended events are dropped; a night with no end stays for 6 h; a multi-day event with an end ahead stays (Echo, #748)', async () => {
  const events = [ev({ slug: 'old', title: 'Over', starts_at: new Date(NOW - 9 * H).toISOString() }), ev({ slug: 'ended', title: 'Ended', starts_at: new Date(NOW - 5 * H).toISOString(), ends_at: new Date(NOW - 1 * H).toISOString() }),
    ev({ slug: 'now', title: 'On Now', starts_at: new Date(NOW - 3 * H).toISOString() }), ev({ slug: 'multi', title: 'Festival', starts_at: new Date(NOW - 30 * H).toISOString(), ends_at: new Date(NOW + 20 * H).toISOString() })];
  const m = await open({ events }); await m.open('');
  assert.deepEqual(m.names(), ['Festival', 'On Now']);
  m.advance(8 * H); m.update(''); assert.deepEqual(m.names(), ['Festival'], 'a map left open drops them as time passes');
});
test('the events read is retried once when it fails, and again when the list is stale', async () => {
  const good = [ev({ slug: 'g', title: 'Good Show' })];
  let m = await open({ events: (n) => (n === 1 ? new Error('net') : good) }); await m.open('');
  assert.equal(m.rec.fetches, 2, 'one retry'); assert.deepEqual(m.names(), ['Good Show']); assert.doesNotMatch(m.w.document.getElementById('mapNote').textContent, /unavailable/);
  m = await open({ events: () => new Error('down') }); await m.open('');
  assert.equal(m.rec.fetches, 2, 'exactly one retry, not a loop'); assert.match(m.w.document.getElementById('mapNote').textContent, /events unavailable/);
  m = await open({ events: good }); await m.open(''); assert.equal(m.rec.fetches, 1);
  m.update('a'); assert.equal(m.rec.fetches, 1, 'a fresh list is not re-read');
  m.advance(11 * 60 * 1000); m.update('b'); await m.tick(20); assert.equal(m.rec.fetches, 2, 'a list older than 10 minutes is read again');
  assert.deepEqual(m.names(), [], 'and the search still applies after the refresh');
});
test('a failed REFRESH keeps the stale list instead of emptying the map', async () => {
  let n = 0; const m = await open({ events: () => { n++; return n === 1 ? [ev({ slug: 'k', title: 'Keep Me' })] : new Error('down'); } }); await m.open('');
  m.advance(11 * 60 * 1000); m.update(''); await m.tick(40); assert.deepEqual(m.names(), ['Keep Me']);
});
test('the ticket badge reads "Tickets link", only for a real ticket link', async () => {
  const events = [ev({ slug: 't1', title: 'Has Link', source_url: 'https://seatgeek.com/x' }), ev({ slug: 't2', title: 'Home Page', source_url: 'https://thevenue.example/' })];
  const m = await open({ events }); await m.open('');
  assert.deepEqual(m.pins().find((p) => p.name === 'Has Link').badges, ['Tonight', 'Tickets link']); assert.deepEqual(m.pins().find((p) => p.name === 'Home Page').badges, ['Tonight']);
});
test('Near me: the note about OpenStreetMap comes FIRST; the browser permission prompt only after Continue; Not now never asks', async () => {
  const m = await open({ phone: true, geo: (ok) => ok({ coords: { latitude: 34.05, longitude: -118.24 } }) }); await m.open('');
  const d = m.w.document, btn = d.getElementById('mapNear'), note = d.getElementById('mapNearNote');
  assert.equal(btn.hidden, false); assert.equal(note.hidden, true); assert.equal(m.rec.geoCalls, 0);
  btn.click(); assert.equal(note.hidden, false); assert.equal(m.rec.geoCalls, 0, 'asking has NOT happened yet');
  assert.match(note.querySelector('p').textContent, /Map images load from OpenStreetMap, which sees the area you are viewing/); assert.match(note.querySelector('p').textContent, /does not save or share it/); assert.match(note.querySelector('p').textContent, /city from the list/i);
  note.querySelector('.no').click(); assert.equal(note.hidden, true); assert.equal(m.rec.geoCalls, 0);
  btn.click(); note.querySelector('.go').click(); assert.equal(m.rec.geoCalls, 1); assert.equal(note.hidden, true);
  assert.deepEqual(J(m.rec.views[m.rec.views.length - 1]), [[34.05, -118.24], 11]);
});
test('Near me is hidden on a desktop and when the browser has no geolocation; the city picker is there either way', async () => {
  let m = await open({ phone: false, geo: () => {} }); await m.open(''); assert.equal(m.w.document.getElementById('mapNear').hidden, true);
  m = await open({ phone: true, geo: null }); await m.open(''); assert.equal(m.w.document.getElementById('mapNear').hidden, true);
  assert.ok(m.w.document.getElementById('mapCity').options.length > 39, 'a city list is the default way to move the map');
});
test('the city picker moves the map to that city without any geolocation call', async () => {
  const m = await open({ phone: true, geo: () => {} }); await m.open('');
  const sel = m.w.document.getElementById('mapCity'); const opt = [...sel.options].find((o) => /^Austin, TX$/.test(o.textContent)); assert.ok(opt);
  sel.value = opt.value; sel.dispatchEvent(new m.w.Event('change')); assert.deepEqual(J(m.rec.views[m.rec.views.length - 1]), [[30.2672, -97.7431], 11]); assert.equal(m.rec.geoCalls, 0);
  assert.ok([...sel.options].some((o) => /^New Orleans, LA$/.test(o.textContent)));
});
test('tiles: the free OpenStreetMap tiles by default; a same-origin mock path replaces them in tests; an absolute or protocol-relative override is ignored', async () => {
  let m = await open({}); await m.open(''); assert.equal(m.rec.tiles[0], 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  m = await open({ tiles: '/tests/fixtures/map-tile.svg?{z}/{x}/{y}' }); await m.open(''); assert.equal(m.rec.tiles[0], '/tests/fixtures/map-tile.svg?{z}/{x}/{y}');
  for (const bad of ['https://evil.example/{z}.png', '//evil.example/{z}.png', '/\\evil.example/{z}.png', 'javascript:1']) { m = await open({ tiles: bad }); await m.open(''); assert.equal(m.rec.tiles[0], 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', bad); }
  assert.ok(rd('tests/fixtures/map-tile.svg').includes('<svg'));
});
