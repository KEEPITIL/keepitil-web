// node --test assets/js/connect-events-category.test.mjs
// Joe 2026-12-11 (via KODE): Connect has an Events category. One card per PUBLISHED member-created event, read from the same `events` row the
// /create-event wizard writes. No second entry, no new table, no SQL, no policy change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../../', import.meta.url);
const JS = readFileSync(new URL('assets/js/pages/connect-roster.js', root), 'utf8');
const HTML = readFileSync(new URL('connect/index.html', root), 'utf8');

test('the Events segment exists, is styled, and ?kind=event is a valid deep link', () => {
  assert.match(HTML, /<button data-k="event">Events<\/button>/);
  assert.match(HTML, /\.seg button\[data-k=event\]\.on\{/);
  assert.match(HTML, /\.kind\.event\{/);
  assert.match(JS, /\['artist','brand','venue','services','event'\]\.indexOf\(_k\)/);
  assert.match(JS, /event:\['event'\]/);
});

test('the read is the events row itself: published, member-created, newest first, anon REST, no RPC and no other table', () => {
  const m = JS.match(/load\('events',U\+'(\/rest\/v1\/events\?[^']+)'/);
  assert.ok(m, 'events fetch present');
  const q = m[1];
  assert.match(q, /status=eq\.published/);
  assert.match(q, /owner_handle=not\.is\.null/);
  assert.match(q, /order=created_at\.desc/);
  assert.ok(q.includes('or=(show_on_explore.is.null,show_on_explore.eq.true)'), 'unlisted (link-only) events never appear');
  const cols = (q.match(/select=([^&]+)/) || [])[1].split(',');
  // only columns the anon role can already read (verified read-only against prod 2026-12-11)
  for (const c of cols) assert.ok(['slug', 'title', 'venue', 'city', 'state', 'starts_at', 'tz', 'cover_url', 'owner_handle', 'created_at', 'show_on_explore'].includes(c), c);
  assert.ok(!/rpc\//.test(q));
});

test('rows become Event cards that link to the event page, with a slug guard (behavioural: the real mapping code runs)', () => {
  const block = JS.slice(JS.indexOf("LOADERS.events=function"), JS.indexOf('// venues (incl. auto-created'));
  const rows = [
    { slug: 'my-night', title: 'My Night <b>', venue: 'The Room', city: 'Long Beach', starts_at: '2026-12-20T05:00:00Z', tz: 'America/Los_Angeles', cover_url: 'https://x/y.jpg', owner_handle: 'org1' },
    { slug: 'Bad Slug/../x', title: 'nope', owner_handle: 'org1' },
  ];
  const DATA = []; let refreshed = 0;
  const load = (_n, _u, cb) => cb(rows);   // synchronous stand-in for the per-source loader
  const ctx = vm.createContext({ DATA, U: 'u', K: 'k', _dedupe: () => ({}), _refresh: () => { refreshed++; }, _done: () => {}, load, LOADERS: {}, EV_CAP: 60, _evCapped: false, encodeURIComponent, Array, String, Date });
  vm.runInContext(block, ctx);
  assert.equal(DATA.length, 1, 'bad slug dropped');
  const e = DATA[0];
  assert.equal(e.blog, '/event?e=my-night'); assert.equal(JSON.stringify(e.kinds), '["event"]'); assert.equal(e.img, 'https://x/y.jpg'); assert.equal(e.ig, 'org1');
  assert.match(e.genre, /Dec 19|Dec 20/); assert.match(e.genre, /The Room/);
  assert.equal(e.name, 'My Night <b>', 'raw text is kept: card() escapes it on render');
  assert.equal(refreshed, 0, 'the loader (not the row handler) repaints');
});

test('NEGATIVE CONTROL: card() output is escaped, and imported listings (no owner) are not in the query', () => {
  assert.match(JS, /function card\(x\)[\s\S]*escHtml\(x\.name\|\|''\)/);
  const mutated = JS.replace('&owner_handle=not.is.null', '');
  assert.ok(!/owner_handle=not\.is\.null/.test(mutated), 'control: without the filter the check would fail');
});
