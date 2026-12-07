import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(import.meta.url);
const G = require(path.join(root, 'assets/js/kil-guestlist.js'));
const html = fs.readFileSync(path.join(root, 'guests.html'), 'utf8');
const L = [
  { kind: 'order', id: 1, name: 'Pat', email: 'p@x.test', tier: 'GA', qty: 2, checked_in_at: null },
  { kind: 'order', id: 2, name: '<img src=x onerror=alert(1)>', email: 'q@x.test', tier: 'VIP', qty: 1, checked_in_at: '2026-12-02T20:00:00Z' },
  { kind: 'rsvp', id: null, name: '=HYPERLINK("x")', email: 'rae@x.test', tier: 'RSVP', qty: 1, checked_in_at: null },
];
test('stats count people, not orders', () => assert.deepEqual(G.stats(L), { guests: 4, checkedIn: 1, left: 3 }));
test('filter: search by name, email, ticket; in/out filters; empty query returns all', () => {
  assert.equal(G.filterGuests(L, 'PAT', 'all').length, 1); assert.equal(G.filterGuests(L, 'rae@', 'all').length, 1); assert.equal(G.filterGuests(L, 'vip', 'all').length, 1);
  assert.equal(G.filterGuests(L, '', 'in').length, 1); assert.equal(G.filterGuests(L, '', 'out').length, 2); assert.equal(G.filterGuests(L, '', 'all').length, 3); assert.equal(G.filterGuests(L, 'zzz', 'all').length, 0);
});
test('CSV: header, quoting, and spreadsheet-formula cells are neutralised', () => {
  const c = G.toCsv(L).split('\n'); assert.equal(c[0], 'name,email,ticket,quantity,type,checked_in_at');
  assert.ok(c[3].startsWith(`"'=HYPERLINK(""x"")",`) || c[3].startsWith(`'=HYPERLINK`), c[3]); assert.ok(!/^=/.test(c[3]));
  assert.equal(G.csvCell('a,b'), '"a,b"'); assert.equal(G.csvCell('@x'), "'@x"); assert.equal(G.csvCell(null), '');
});
function page(search) { return new JSDOM(html, { url: 'https://keepitil.com/guests.html' + search, runScripts: 'outside-only' }); }
test('boot: renders guests as TEXT (no markup injection), manual check-in calls the RPC and updates counts', async () => {
  const dom = page('?e=night'); const w = dom.window; const calls = [];
  const client = { auth: { getSession: async () => ({ data: { session: { user: {} } } }) },
    rpc: async (fn, args) => { calls.push([fn, args]); if (fn === 'kil_event_guestlist') return { data: { ok: true, guests: JSON.parse(JSON.stringify(L)) }, error: null }; return { data: { ok: true, checked_in_at: '2026-12-02T21:00:00Z' }, error: null }; } };
  await G.boot({ win: w, client });
  assert.equal(w.document.querySelectorAll('li.g').length, 3); assert.equal(w.document.querySelector('img'), null, 'name is text, not HTML');
  assert.equal(w.document.getElementById('n-guests').textContent, '4'); assert.equal(w.document.getElementById('body').hidden, false);
  const btn = [...w.document.querySelectorAll('li.g button')].find((b) => b.textContent === 'Check in'); btn.click(); await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls.at(-1), ['kil_event_set_checkin', { p_slug: 'night', p_order_id: 1, p_in: true }]); assert.equal(w.document.getElementById('n-in').textContent, '3');
  assert.equal(w.document.querySelectorAll('li.g').length, 3); assert.equal([...w.document.querySelectorAll('li.g')].filter((li) => li.querySelector('button')).length, 2, 'RSVPs have no check-in button');
});
test('boot: bad or missing slug makes no request; signed-out shows a sign-in link; a refused list shows the server message and no list', async () => {
  let n = 0; const client = (sess, res) => ({ auth: { getSession: async () => ({ data: { session: sess } }) }, rpc: async () => { n++; return res; } });
  let w = page('').window; await G.boot({ win: w, client: client({}, {}) }); assert.equal(n, 0); assert.match(w.document.getElementById('status').textContent, /missing event/);
  w = page('?e=Bad%20Slug').window; await G.boot({ win: w, client: client({}, {}) }); assert.equal(n, 0);
  w = page('?e=night').window; await G.boot({ win: w, client: client(null, {}) }); assert.equal(n, 0); assert.match(w.document.querySelector('#status a').getAttribute('href'), /^\/apply\?next=%2Fguests\.html%3Fe%3Dnight$/);
  w = page('?e=night').window; await G.boot({ win: w, client: client({ x: 1 }, { data: { error: 'forbidden', message: 'This is not your event.' }, error: null }) });
  assert.equal(w.document.getElementById('status').textContent, 'This is not your event.'); assert.equal(w.document.getElementById('body').hidden, true);
});
test('page: noindex, no inline handlers, same-origin scripts only', () => {
  assert.match(html, /name="robots" content="noindex,nofollow"/); assert.doesNotMatch(html, /\son[a-z]+=/i);
  for (const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) assert.ok(m[1].startsWith('/'), m[1]);
});

test('sub-heading: the event name replaces the slug once the list loads; the slug stays when the name cannot be read (fixture walk 2026-12-03)', async () => {
  const L2 = [{ kind: 'order', id: 1, name: 'a', email: '', tier: 'GA', qty: 1, checked_in_at: null }];
  const mk = (ev) => ({ auth: { getSession: async () => ({ data: { session: { user: {} } } }) },
    rpc: async (fn) => fn === 'kil_event_guestlist' ? { data: { ok: true, guests: L2 }, error: null } : ev });
  let w = page('?e=night').window; await G.boot({ win: w, client: mk({ data: [{ slug: 'night', title: 'Friday <b>Night</b>' }], error: null }) });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(w.document.getElementById('sub').textContent, 'Friday <b>Night</b>'); assert.equal(w.document.querySelector('#sub b'), null, 'text, not markup');
  for (const bad of [{ data: [], error: null }, { data: null, error: { message: 'x' } }, { data: [{ title: '  ' }], error: null }]) {
    w = page('?e=night').window; await G.boot({ win: w, client: mk(bad) }); await new Promise((r) => setTimeout(r, 0));
    assert.equal(w.document.getElementById('sub').textContent, 'night');
  }
});
