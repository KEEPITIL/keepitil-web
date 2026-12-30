// node --test assets/js/connect-maps.test.mjs
// Connect "Maps" (Joe 12-30): the pure core (positions from saved city text, badges from real data, clustering), the toggle beside the tabs, and the privacy / no-paid-API guards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const Core = require('./connect-map-core.js');
const root = new URL('../../', import.meta.url);
const rd = (p) => readFileSync(new URL(p, root), 'utf8');
const HTML = rd('connect/index.html'), JS = rd('assets/js/pages/connect-roster.js'), UI = rd('assets/js/pages/connect-map.js'), CORE = rd('assets/js/connect-map-core.js'), CSS = rd('assets/css/connect-map.css');

test('positions come from the listing\'s saved city or address text, never from the network', () => {
  assert.deepEqual(Core.lookup('Garden Grove, CA'), [33.7739, -117.9414]);
  assert.deepEqual(Core.lookup('123 Main St, Santa Ana, CA 92701'), [33.7455, -117.8677]);   // a street address resolves by its city
  assert.deepEqual(Core.lookup('Orange County'), [33.7175, -117.8311]);
  assert.deepEqual(Core.lookup('LA'), Core.lookup('Los Angeles'));
  assert.deepEqual(Core.lookup('Garden Grove', 'CA'), Core.lookup('Garden Grove, CA'));
  assert.equal(Core.lookup('Portland, ME'), null, 'a stated state must agree with the city');
  assert.equal(Core.lookup('Los Angeles', 'TX'), null);
  assert.equal(Core.lookup('Narnia'), null);
  assert.equal(Core.lookup(''), null);
  assert.equal(Core.lookup(null), null);
});
test('every city the site already knows (city_geo) has a position', () => {
  for (const c of ['Anaheim', 'Atlanta', 'Austin', 'Baltimore', 'Boston', 'Brooklyn', 'Charlotte', 'Chicago', 'Columbus', 'Dallas', 'Denver', 'Detroit', 'Houston', 'Kansas City', 'Las Vegas', 'Long Beach', 'Los Angeles', 'Miami', 'Minneapolis', 'Nashville', 'New Orleans', 'New York', 'Oakland', 'Orlando', 'Philadelphia', 'Phoenix', 'Pittsburgh', 'Portland', 'Raleigh', 'Sacramento', 'San Antonio', 'San Diego', 'San Francisco', 'San Jose', 'Santa Ana', 'Seattle', 'St. Louis', 'Tampa', 'Washington'])
    assert.ok(Core.lookup(c), c);
});
test('spread is deterministic, stays within a few km of the city and separates neighbours', () => {
  const c = Core.lookup('Los Angeles'), a = Core.spread(c, 'a:1'), a2 = Core.spread(c, 'a:1'), b = Core.spread(c, 'a:2');
  assert.deepEqual(a, a2); assert.notDeepEqual(a, b);
  for (const p of [a, b]) { assert.ok(Math.abs(p[0] - c[0]) < 0.04); assert.ok(Math.abs(p[1] - c[1]) < 0.06); }
});
test('place() keeps listings with a known position and counts the rest, it never invents one', () => {
  const r = Core.place([{ id: 'a', name: 'A', city: 'Garden Grove, CA' }, { id: 'b', name: 'B', city: '' }, { id: 'c', name: 'C', city: 'Nowhere' }, { id: 'd', name: 'D', city: 'Austin', state: 'TX' }]);
  assert.equal(r.pins.length, 2); assert.equal(r.missing, 2);
  assert.ok(r.pins.every((p) => Array.isArray(p.pos) && p.pos.length === 2));
});
test('badges are real data only: Tonight, This week, Tickets', () => {
  const now = new Date('2026-12-30T20:00:00Z'), H = 3600e3, iso = (ms) => new Date(now.getTime() + ms).toISOString();
  assert.deepEqual(Core.eventBadges({ starts_at: iso(2 * H), tz: 'America/Los_Angeles', source_url: 'https://seatgeek.com/e' }, now), ['Tonight', 'Tickets']);
  assert.deepEqual(Core.eventBadges({ starts_at: iso(3 * 86400e3), tz: 'America/Los_Angeles' }, now), ['This week'], 'no ticket link, so no Tickets badge');
  assert.deepEqual(Core.eventBadges({ starts_at: iso(20 * 86400e3), source_url: 'https://www.axs.com/events/1' }, now), ['Tickets'], 'a far-off event is neither tonight nor this week');
  assert.deepEqual(Core.eventBadges({ starts_at: iso(2 * H), source_url: 'javascript:alert(1)' }, now), ['Tonight'], 'only http(s) counts as a ticket link');
  assert.deepEqual(Core.eventBadges({ starts_at: iso(2 * H), source_url: 'https://thevenue.example/' }, now), ['Tonight'], 'a venue home page is not a ticket link');
  assert.deepEqual(Core.eventBadges({ starts_at: iso(2 * H), source_url: 'https://instagram.com/thevenue' }, now), ['Tonight'], 'a social profile is not a ticket link');
  assert.deepEqual(Core.eventBadges({ starts_at: iso(-12 * H), ends_at: iso(-10 * H) }, now), [], 'an ended event has no badge');
  assert.deepEqual(Core.eventBadges({}, now), []);
  assert.deepEqual(Core.eventBadges(null, now), []);
});
test('Tickets badge: known ticketing hosts (and their subdomains) or a /tickets path, nothing else', () => {
  for (const u of ['https://seatgeek.com/x', 'https://www.ticketmaster.com/e/1', 'http://tickets.axs.com/a', 'https://dice.fm/event/abc', 'https://www.eventbrite.com/e/1', 'https://posh.vip/e/x', 'https://thevenue.example/tickets', 'https://thevenue.example/shows/tickets/12', 'https://thevenue.example/ticket'])
    assert.equal(Core.isTicketLink(u), true, u);
  for (const u of ['https://thevenue.example/', 'https://instagram.com/x', 'https://evilseatgeek.com/x', 'https://seatgeek.com.evil.example/x', 'https://x.example/?next=seatgeek.com/tickets', 'https://x.example/ticketing-info', 'ftp://seatgeek.com/x', 'javascript:alert(1)', 'seatgeek.com/x', '', null, undefined])
    assert.equal(Core.isTicketLink(u), false, String(u));
});
test('internal link guard: one leading slash only; "//host", "/\\host", "/\\/host", control characters and spaces are rejected', () => {
  for (const h of ['/event?e=a-b', '/venue?v=club-1', '/article/artist/dj-a/', '/profile?slug=x']) assert.equal(Core.internalPath(h), h, h);
  for (const h of ['//evil.example', '/\\evil.example', '/\\/evil.example', '\\\\evil.example', '/ok\\x', '/a\u0000b', '/a\nb', '/a b', 'https://x.example', 'evil.example', '', null, undefined]) assert.equal(Core.internalPath(h), '', JSON.stringify(h));
});
test('cluster merges pins closer than the radius into one bubble with a count', () => {
  const g = Core.cluster([{ x: 10, y: 10 }, { x: 30, y: 12 }, { x: 400, y: 400 }, { x: 405, y: 395 }, { x: 900, y: 10 }], 54);
  assert.deepEqual(g.map((c) => c.items.length).sort(), [1, 2, 2]);
  assert.equal(Core.cluster([], 54).length, 0);
});
test('initials fall back for a name with no picture', () => {
  assert.equal(Core.initials('Garden Grove Live'), 'GG'); assert.equal(Core.initials('  '), '?'); assert.equal(Core.initials(null), '?');
});

// ---- the page: a toggle beside Artists | Brands | Venues, not a fourth category ----
const settle = (w) => new Promise((r) => w.setTimeout(r, 60));
async function boot(url = 'https://keepitil.com/connect/') {
  const w = new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url }).window;
  const rows = (u) => /blog_articles/.test(u) ? [{ artist_slug: 'dj-a', artist_name: 'DJ Alpha', artist_city: 'Garden Grove, CA', artist_genre: 'house', artist_avatar: 'https://img.example/a.jpg' }, { artist_slug: 'dj-b', artist_name: 'Beta', artist_city: '', artist_genre: 'techno' }]
    : /\/venues\?/.test(u) ? [{ slug: 'club-1', name: 'Club One', city: 'Los Angeles', cover_url: '' }] : [];
  w.fetch = (u) => Promise.resolve({ ok: true, json: () => Promise.resolve(rows(String(u))), text: () => Promise.resolve('') });
  const calls = []; let seen = [];
  w.KilConnectMap = { open: (get, key) => { calls.push(['open', key]); seen = JSON.parse(JSON.stringify(get())); return Promise.resolve(); }, update: (get, key) => { calls.push(["update", key]); seen = JSON.parse(JSON.stringify(get())); }, close: () => calls.push(['close']) };
  w.eval(JS); await settle(w); return { w, calls, entries: () => seen };
}
test('served HTML: the three tabs are unchanged and Maps is a separate toggle with its own section', () => {
  assert.deepEqual([...HTML.matchAll(/<button data-k="(\w+)">/g)].map((m) => m[1]), ['artist', 'brand', 'venue']);
  assert.match(HTML, /<button type="button" class="mapsbtn" id="mapsBtn" aria-pressed="false" aria-controls="mapSec">[\s\S]*?Maps<\/button>/);
  assert.match(HTML, /<section class="mapsec" id="mapSec"[^>]*\bhidden>/);
  assert.match(HTML, /connect-map-core\.js[\s\S]*connect-map\.js[\s\S]*connect-roster\.js/, 'the map scripts load before the roster');
  assert.doesNotMatch(HTML, /leaflet/i, 'Leaflet itself is loaded on demand, not on every Connect view');
});
test('Maps on: pressed state, grid hidden by body class, ?view=maps, artists + venues only, search applies; off restores', async () => {
  const { w, calls, entries } = await boot();
  const btn = w.document.getElementById('mapsBtn');
  assert.equal(btn.getAttribute('aria-pressed'), 'false'); assert.equal(w.document.body.classList.contains('maps-on'), false);
  btn.click();
  assert.equal(btn.getAttribute('aria-pressed'), 'true'); assert.ok(w.document.body.classList.contains('maps-on'));
  assert.match(w.location.search, /view=maps/);
  assert.deepEqual(calls[0], ['open', '']);
  assert.deepEqual(entries().map((e) => e.name).sort(), ['Beta', 'Club One', 'DJ Alpha']);
  assert.deepEqual(entries().find((e) => e.name === 'Club One'), { name: 'Club One', kind: 'venue', city: 'Los Angeles', img: '', href: '/venue?v=club-1' });
  const q = w.document.getElementById('q'); q.value = 'club'; q.dispatchEvent(new w.Event('input'));
  assert.deepEqual(entries().map((e) => e.name), ['Club One']); assert.deepEqual(calls[calls.length - 1], ['update', 'club']);
  btn.click();
  assert.equal(btn.getAttribute('aria-pressed'), 'false'); assert.equal(w.document.body.classList.contains('maps-on'), false);
  assert.doesNotMatch(w.location.search, /view=/); assert.deepEqual(calls[calls.length - 1], ['close']);
});
test('/connect/?view=maps opens straight on the map; ?kind= still picks the tab', async () => {
  const { w, calls } = await boot('https://keepitil.com/connect/?view=maps&kind=venue');
  assert.equal(w.document.getElementById('mapsBtn').getAttribute('aria-pressed'), 'true'); assert.equal(calls[0][0], 'open');
  assert.equal(w.document.querySelector('#seg .on').dataset.k, 'venue');
});
test('if the map code is missing the toggle does nothing instead of hiding the list', async () => {
  const w = new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://keepitil.com/connect/' }).window;
  w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve([]), text: () => Promise.resolve('') });
  w.eval(JS); await settle(w);
  w.document.getElementById('mapsBtn').click();
  assert.equal(w.document.body.classList.contains('maps-on'), false);
});

// ---- privacy and cost guards ----
test('privacy wording is honest: location never saved or shared with KEEPITIL; map images load from OpenStreetMap (which sees the IP and tiles)', () => {
  assert.match(UI, /never saved or shared with KEEPITIL/); assert.match(UI, /Map images load from OpenStreetMap/); assert.match(UI, /sees the visitor's IP address/);
  assert.doesNotMatch(UI, /sent anywhere|never collected|not sent, saved or logged/);
  assert.match(UI, /el\.near\.title = '[^']*never saved or shared with KEEPITIL[^']*OpenStreetMap/);
});
test('the visitor\'s location is never stored or sent by KEEPITIL: geolocation is used once, on this screen only', () => {
  assert.doesNotMatch(UI + CORE, /localStorage|sessionStorage|sendBeacon|XMLHttpRequest|indexedDB|document\.cookie|watchPosition/);
  const near = UI.slice(UI.indexOf('function nearMe'), UI.indexOf('function init'));
  assert.match(near, /getCurrentPosition/); assert.doesNotMatch(near, /fetch\(|\.send\(|postMessage|\.href\s*=|\.setItem/);
  assert.equal([...UI.matchAll(/fetch\(/g)].length, 1, 'the only request is the public events read');
  assert.match(UI, /el\.near\.hidden = false/); assert.match(UI, /pointer:coarse/, 'Near me is for phones only');
});
test('free tiles and a vendored library only: no paid map API, no Google Places, no price literals', () => {
  for (const f of [UI, CORE, CSS]) { assert.doesNotMatch(f, /googleapis|maps\.google|google\.com\/maps|mapbox|api\.maptiler|places\.|\$\s?\d/i); }
  assert.match(UI, /tile\.openstreetmap\.org/); assert.match(UI, /OpenStreetMap/, 'attribution stays on the map');
  assert.doesNotMatch(UI + CORE, /nominatim|geocod(e|ing)\.|\/geocode/i, 'no geocoding service: positions come from the bundled city table');
  assert.ok(readFileSync(new URL('assets/js/vendor/leaflet.js', root), 'utf8').length < 200000);
});
test('no HTML sinks in the map UI: text is set with textContent and links are safe-checked', () => {
  assert.doesNotMatch(UI, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  assert.match(UI, /safeUrl\(/);
});
