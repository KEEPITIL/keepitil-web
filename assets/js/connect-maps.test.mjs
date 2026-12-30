// node --test assets/js/connect-maps.test.mjs
// Connect "Maps" (Joe 12-30): the pure core (positions from saved city text with the state parsed first, badges from real data, clustering), Maps as the 4th option of the tab bar, and the privacy / no-paid-API guards.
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
const LA = Core.lookup('Los Angeles'), NOLA = Core.lookup('New Orleans');

test('positions come from the listing\'s saved city or address text, never from the network', () => {
  assert.deepEqual(Core.lookup('Garden Grove, CA'), [33.7739, -117.9414]);
  assert.deepEqual(Core.lookup('123 Main St, Santa Ana, CA 92701'), [33.7455, -117.8677]);   // a street address resolves by its city
  assert.deepEqual(Core.lookup('Orange County'), [33.7175, -117.8311]);
  assert.deepEqual(Core.lookup('LA'), LA, 'with no state, LA is the city alias');
  assert.deepEqual(Core.lookup('Garden Grove', 'CA'), Core.lookup('Garden Grove, CA'));
  assert.equal(Core.lookup('Narnia'), null); assert.equal(Core.lookup(''), null); assert.equal(Core.lookup(null), null);
});
test('the state is parsed FIRST (Echo, #748): New Orleans, LA is New Orleans, never Los Angeles; Baton Rouge / Alexandria, LA are unknown; Portland, Maine is not Oregon', () => {
  assert.deepEqual(Core.lookup('New Orleans, LA'), NOLA); assert.deepEqual(Core.lookup('New Orleans LA'), NOLA); assert.deepEqual(Core.lookup('New Orleans, Louisiana'), NOLA);
  assert.deepEqual(Core.lookup('New Orleans', 'LA'), NOLA, 'an event row\'s own state column counts');
  assert.equal(Core.lookup('Baton Rouge, LA'), null); assert.equal(Core.lookup('Alexandria, LA'), null); assert.equal(Core.lookup('Shreveport, Louisiana'), null);
  assert.equal(Core.lookup('Portland, Maine'), null); assert.equal(Core.lookup('Portland, ME'), null);
  assert.deepEqual(Core.lookup('Portland, OR'), Core.lookup('Portland, Oregon')); assert.deepEqual(Core.lookup('Portland'), Core.lookup('Portland, OR'));
  assert.deepEqual(Core.lookup('Los Angeles, CA'), LA); assert.deepEqual(Core.lookup('Los Angeles, California'), LA); assert.deepEqual(Core.lookup('Los Angeles CA'), LA);
  assert.equal(Core.lookup('Los Angeles, Louisiana'), null, 'a stated state that disagrees means no pin, not a guess');
  assert.equal(Core.lookup('Los Angeles', 'LA'), null); assert.equal(Core.lookup('Austin', 'CA'), null); assert.equal(Core.lookup('Narnia, TX'), null);
  assert.deepEqual(Core.lookup('Washington, DC'), Core.lookup('Washington DC')); assert.deepEqual(Core.lookup('Washington'), Core.lookup('Washington, DC')); assert.equal(Core.lookup('Washington, WA'), null);
  assert.deepEqual(Core.lookup('St. Louis, MO'), Core.lookup('St. Louis')); assert.deepEqual(Core.lookup('San Jose, California'), Core.lookup('San Jose, CA'));
  assert.notDeepEqual(Core.lookup('New Orleans, LA'), LA);
});
test('every city the site already knows (city_geo) has a position', () => {
  for (const c of ['Anaheim', 'Atlanta', 'Austin', 'Baltimore', 'Boston', 'Brooklyn', 'Charlotte', 'Chicago', 'Columbus', 'Dallas', 'Denver', 'Detroit', 'Houston', 'Kansas City', 'Las Vegas', 'Long Beach', 'Los Angeles', 'Miami', 'Minneapolis', 'Nashville', 'New Orleans', 'New York', 'Oakland', 'Orlando', 'Philadelphia', 'Phoenix', 'Pittsburgh', 'Portland', 'Raleigh', 'Sacramento', 'San Antonio', 'San Diego', 'San Francisco', 'San Jose', 'Santa Ana', 'Seattle', 'St. Louis', 'Tampa', 'Washington'])
    assert.ok(Core.lookup(c), c);
});
test('spread is deterministic, stays within a few km of the city and separates neighbours', () => {
  const a = Core.spread(LA, 'a:1'), a2 = Core.spread(LA, 'a:1'), b = Core.spread(LA, 'a:2');
  assert.deepEqual(a, a2); assert.notDeepEqual(a, b);
  for (const p of [a, b]) { assert.ok(Math.abs(p[0] - LA[0]) < 0.04); assert.ok(Math.abs(p[1] - LA[1]) < 0.06); }
});
test('place() keeps listings with a known position and counts the rest, it never invents one', () => {
  const r = Core.place([{ id: 'a', name: 'A', city: 'Garden Grove, CA' }, { id: 'b', name: 'B', city: '' }, { id: 'c', name: 'C', city: 'Nowhere' }, { id: 'd', name: 'D', city: 'Austin', state: 'TX' }, { id: 'e', name: 'E', city: 'Baton Rouge', state: 'LA' }]);
  assert.equal(r.pins.length, 2); assert.equal(r.missing, 3);
  assert.ok(r.pins.every((p) => Array.isArray(p.pos) && p.pos.length === 2));
});
test('badges are real data only: Tonight, This week, and "Tickets link" (not "Tickets": we cannot verify availability)', () => {
  const now = new Date('2026-12-30T20:00:00Z'), H = 3600e3, iso = (ms) => new Date(now.getTime() + ms).toISOString();
  assert.deepEqual(Core.eventBadges({ starts_at: iso(2 * H), tz: 'America/Los_Angeles', source_url: 'https://seatgeek.com/e' }, now), ['Tonight', 'Tickets link']);
  assert.deepEqual(Core.eventBadges({ starts_at: iso(3 * 86400e3), tz: 'America/Los_Angeles' }, now), ['This week'], 'no ticket link, so no badge');
  assert.deepEqual(Core.eventBadges({ starts_at: iso(20 * 86400e3), source_url: 'https://www.axs.com/events/1' }, now), ['Tickets link']);
  assert.deepEqual(Core.eventBadges({ starts_at: iso(2 * H), source_url: 'javascript:alert(1)' }, now), ['Tonight']);
  assert.deepEqual(Core.eventBadges({ starts_at: iso(2 * H), source_url: 'https://thevenue.example/' }, now), ['Tonight']);
  assert.deepEqual(Core.eventBadges({ starts_at: iso(-12 * H), ends_at: iso(-10 * H) }, now), []);
  assert.deepEqual(Core.eventBadges({}, now), []); assert.deepEqual(Core.eventBadges(null, now), []);
  assert.doesNotMatch(UI + CSS, /'Tickets'|b-tickets[^l]/, 'the old label is gone from the UI and its CSS');
});
test('isLive: an event stays on the map until it ends (ends_at, else start + 6 h)', () => {
  const now = new Date('2026-12-30T20:00:00Z'), H = 3600e3, iso = (ms) => new Date(now.getTime() + ms).toISOString();
  assert.equal(Core.isLive({ starts_at: iso(H) }, now), true); assert.equal(Core.isLive({ starts_at: iso(-3 * H) }, now), true, 'started 3 h ago, no end: still on');
  assert.equal(Core.isLive({ starts_at: iso(-8 * H) }, now), false, 'started 8 h ago, no end: over');
  assert.equal(Core.isLive({ starts_at: iso(-8 * H), ends_at: iso(2 * H) }, now), true, 'a multi-day event with an end ahead stays'); assert.equal(Core.isLive({ starts_at: iso(-8 * H), ends_at: iso(-H) }, now), false);
  assert.equal(Core.isLive({}, now), false); assert.equal(Core.isLive(null, now), false); assert.equal(Core.isLive({ starts_at: 'garbage' }, now), false);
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
  assert.deepEqual(g.map((c) => c.items.length).sort(), [1, 2, 2]); assert.equal(Core.cluster([], 54).length, 0);
});
test('initials fall back for a name with no picture', () => {
  assert.equal(Core.initials('Garden Grove Live'), 'GG'); assert.equal(Core.initials('  '), '?'); assert.equal(Core.initials(null), '?');
});

// ---- the page: Maps is the 4th option of the Artists | Brands | Venues bar (Joe 12-30) ----
const settle = (w) => new Promise((r) => w.setTimeout(r, 60));
async function boot(url = 'https://keepitil.com/connect/') {
  const w = new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url }).window;
  const rows = (u) => /blog_articles/.test(u) ? [{ artist_slug: 'dj-a', artist_name: 'DJ Alpha', artist_city: 'Garden Grove, CA', artist_genre: 'house', artist_avatar: 'https://img.example/a.jpg' }, { artist_slug: 'dj-b', artist_name: 'Beta', artist_city: '', artist_genre: 'techno' }]
    : /\/venues\?/.test(u) ? [{ slug: 'club-1', name: 'Club One', city: 'Los Angeles', cover_url: '' }] : [];
  w.fetch = (u) => Promise.resolve({ ok: true, json: () => Promise.resolve(rows(String(u))), text: () => Promise.resolve('') });
  const calls = []; let seen = [];
  w.KilConnectMap = { open: (get, key) => { calls.push(['open', key]); seen = JSON.parse(JSON.stringify(get())); return Promise.resolve(); }, update: (get, key) => { calls.push(['update', key]); seen = JSON.parse(JSON.stringify(get())); }, close: () => calls.push(['close']) };
  w.eval(JS); await settle(w); return { w, calls, entries: () => seen };
}
const seg = (w) => [...w.document.getElementById('seg').children];
const on = (w) => seg(w).filter((b) => b.classList.contains('on')).map((b) => b.dataset.k);
test('served HTML: Maps is the 4th button of the SAME bar, no separate pink button, and its section exists', () => {
  const bar = HTML.slice(HTML.indexOf('<div class="seg" id="seg">'), HTML.indexOf('</div>', HTML.indexOf('<div class="seg" id="seg">')));
  assert.deepEqual([...bar.matchAll(/data-k="(\w+)"/g)].map((m) => m[1]), ['artist', 'brand', 'venue', 'maps']);
  assert.match(bar, /<button data-k="maps" aria-controls="mapSec">Maps<\/button>/);
  assert.doesNotMatch(HTML, /mapsbtn|id="mapsBtn"/); assert.doesNotMatch(CSS, /mapsbtn/);
  assert.match(HTML, /<section class="mapsec" id="mapSec"[^>]*\bhidden>/);
  assert.match(HTML, /connect-map-core\.js[\s\S]*connect-map\.js[\s\S]*connect-roster\.js/); assert.doesNotMatch(HTML, /leaflet/i, 'Leaflet itself is loaded on demand');
  assert.match(HTML, /\.seg button\[data-k=maps\]\.on/, 'the same active-state treatment as the other options');
});
test('phone fit: at <= 480px the four options share one row (no wrap, no horizontal scroll), declared AFTER the older .seg rules so it wins', () => {
  const css = HTML.slice(HTML.lastIndexOf('@media (max-width:480px){#seg'), HTML.indexOf('</style>', HTML.lastIndexOf('@media (max-width:480px){#seg')));
  assert.match(css, /#seg\{overflow:visible/); assert.match(css, /#seg button\{[^}]*flex:1 1 0[^}]*min-width:0/);
  assert.ok(HTML.lastIndexOf('@media (max-width:480px){#seg') > HTML.lastIndexOf('.seg button{flex:0 0 auto;white-space:nowrap;}'), 'later in the sheet than the rule it must out-rank');
});
test('choosing Maps: the Maps option is the only active one, grid hidden by body class, ?view=maps, artists + venues only, search applies; another tab returns to the list', async () => {
  const { w, calls, entries } = await boot();
  assert.deepEqual(on(w), ['artist']); assert.equal(w.document.body.classList.contains('maps-on'), false);
  w.document.querySelector('#seg [data-k="maps"]').click();
  assert.deepEqual(on(w), ['maps']); assert.ok(w.document.body.classList.contains('maps-on')); assert.match(w.location.search, /view=maps/);
  assert.deepEqual(calls[0], ['open', '']);
  assert.deepEqual(entries().map((e) => e.name).sort(), ['Beta', 'Club One', 'DJ Alpha']);
  assert.deepEqual(entries().find((e) => e.name === 'Club One'), { name: 'Club One', kind: 'venue', city: 'Los Angeles', img: '', href: '/venue?v=club-1' });
  const q = w.document.getElementById('q'); q.value = 'club'; q.dispatchEvent(new w.Event('input'));
  assert.deepEqual(entries().map((e) => e.name), ['Club One']); assert.deepEqual(calls[calls.length - 1], ['update', 'club']);
  w.document.querySelector('#seg [data-k="maps"]').click(); assert.deepEqual(on(w), ['maps'], 'choosing Maps again keeps it open');
  w.document.querySelector('#seg [data-k="venue"]').click();
  assert.deepEqual(on(w), ['venue']); assert.equal(w.document.body.classList.contains('maps-on'), false); assert.doesNotMatch(w.location.search, /view=/); assert.deepEqual(calls[calls.length - 1], ['close']);
  assert.equal(w.document.body.dataset.kind, 'venue');
});
test('the list tab you were on is kept under Maps: Brands -> Maps -> Brands lands back on Brands', async () => {
  const { w } = await boot('https://keepitil.com/connect/?kind=brand');
  assert.deepEqual(on(w), ['brand']); w.document.querySelector('#seg [data-k="maps"]').click(); assert.deepEqual(on(w), ['maps']);
  w.document.querySelector('#seg [data-k="brand"]').click(); assert.deepEqual(on(w), ['brand']); assert.equal(w.document.body.dataset.kind, 'brand');
});
test('/connect/?view=maps opens straight on the map; ?kind= still picks the tab underneath', async () => {
  const { w, calls } = await boot('https://keepitil.com/connect/?view=maps&kind=venue');
  assert.deepEqual(on(w), ['maps']); assert.equal(calls[0][0], 'open');
  w.document.querySelector('#seg [data-k="venue"]').click(); assert.deepEqual(on(w), ['venue']);
});
test('if the map code is missing the Maps option does nothing instead of hiding the list', async () => {
  const w = new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://keepitil.com/connect/' }).window;
  w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve([]), text: () => Promise.resolve('') });
  w.eval(JS); await settle(w);
  w.document.querySelector('#seg [data-k="maps"]').click();
  assert.equal(w.document.body.classList.contains('maps-on'), false); assert.deepEqual(on(w), ['artist'], 'the list tab stays the active one');
});

// ---- privacy and cost guards ----
test('privacy wording is honest: location never saved or shared with KEEPITIL; map images load from OpenStreetMap (which sees the IP and the area viewed)', () => {
  assert.match(UI, /never saved or shared with KEEPITIL/); assert.match(UI, /Map images load from OpenStreetMap/); assert.match(UI, /sees the visitor's IP address/);
  assert.doesNotMatch(UI, /sent anywhere|never collected|not sent, saved or logged/);
  assert.match(UI, /el\.near\.title = '[^']*never saved or shared with KEEPITIL[^']*OpenStreetMap/);
  assert.match(UI, /NEAR_NOTE = '[^']*Map images load from OpenStreetMap, which sees the area you are viewing/);
});
test('the visitor\'s location is never stored or sent by KEEPITIL: geolocation is used once, behind a note, on this screen only', () => {
  assert.doesNotMatch(UI + CORE, /localStorage|sessionStorage|sendBeacon|XMLHttpRequest|indexedDB|document\.cookie|watchPosition/);
  const near = UI.slice(UI.indexOf('function nearGo'), UI.indexOf('function fillCities'));
  assert.match(near, /getCurrentPosition/); assert.doesNotMatch(near, /fetch\(|\.send\(|postMessage|\.href\s*=|\.setItem/);
  assert.equal([...UI.matchAll(/getCurrentPosition/g)].length, 1, 'one call site, only reachable from the note\'s Continue');
  assert.equal([...UI.matchAll(/fetch\(/g)].length, 1, 'the only request is the public events read'); assert.match(UI, /pointer:coarse/, 'Near me is for phones only');
});
test('free tiles and a vendored library only: no paid map API, no Google Places, no price literals; tests swap in a same-origin mock tile, never live OSM', () => {
  for (const f of [UI, CORE, CSS]) { assert.doesNotMatch(f, /googleapis|maps\.google|google\.com\/maps|mapbox|api\.maptiler|places\.|\$\s?\d/i); }
  assert.match(UI, /tile\.openstreetmap\.org/); assert.match(UI, /OpenStreetMap/, 'attribution stays on the map'); assert.match(UI, /__KIL_MAP_TILES/);
  assert.doesNotMatch(UI + CORE, /nominatim|geocod(e|ing)\.|\/geocode/i);
  assert.ok(readFileSync(new URL('assets/js/vendor/leaflet.js', root), 'utf8').length < 200000);
  assert.doesNotMatch(readFileSync(new URL('tests/connect-maps-chrome.test.cjs', root), 'utf8') + readFileSync(new URL('assets/js/connect-map-ui.test.mjs', root), 'utf8'), /fetch\(['"`]https:\/\/tile\.openstreetmap/, 'no test fetches live tiles');
});
test('no HTML sinks in the map UI: text is set with textContent and links are safe-checked', () => {
  assert.doesNotMatch(UI, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/); assert.match(UI, /safeUrl\(/); assert.match(UI, /Core\.internalPath\(/);
});
