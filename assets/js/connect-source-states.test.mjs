// node --test assets/js/connect-source-states.test.mjs
// Echo's #707 review: a failed fetch / HTTP error / timeout must not read as a valid empty list; the capped Events count must not read as a total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../../', import.meta.url);
const HTML = readFileSync(new URL('connect/index.html', root), 'utf8');
const JS = readFileSync(new URL('assets/js/pages/connect-roster.js', root), 'utf8');
const ok = (rows) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(rows) });
const http500 = () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ message: 'boom' }) });
const never = () => new Promise(() => {});
const wait = (w, ms = 60) => new Promise((r) => w.setTimeout(r, ms));
async function boot(handler, js = JS) {
  const w = new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://keepitil.com/connect/', pretendToBeVisual: true }).window;
  w.fetch = (url) => handler(String(url));
  w.eval(js); await wait(w); return w;
}
const grid = (w) => w.document.getElementById('grid').textContent;
const tap = (w, k) => w.document.querySelector('#seg [data-k="' + k + '"]').click();
const stat = (w, id) => w.document.getElementById(id).textContent;
const src = (u) => (/profile_meta/.test(u) ? 'profile' : /blog_articles/.test(u) ? 'articles' : /\/events\?/.test(u) ? 'events' : /\/venues\?/.test(u) ? 'venues' : 'other');

test('[] everywhere: a valid empty list says "No brands yet" and the count is a real 0', async () => {
  const w = await boot(() => ok([])); tap(w, 'brand');
  assert.match(grid(w), /No brands yet/); assert.doesNotMatch(grid(w), /Try again/); assert.equal(stat(w, 'cB'), '0');
});
test('HTTP 500 on the profile source: Brands says it could not load, offers Try again, and the count stays a dash', async () => {
  const w = await boot((u) => (src(u) === 'profile' ? http500() : ok([]))); tap(w, 'brand');
  assert.match(grid(w), /Couldn’t load brands/); assert.ok(w.document.getElementById('connectRetry')); assert.doesNotMatch(grid(w), /No brands yet/); assert.equal(stat(w, 'cB'), '–');
  tap(w, 'venue'); assert.match(grid(w), /Couldn’t load venues/, 'venues also depend on the profile source');
  tap(w, 'event'); assert.match(grid(w), /No events yet/, 'a healthy source still reads as empty');
});
test('a network error (rejected fetch) is a failure, not an empty list', async () => {
  const w = await boot((u) => (src(u) === 'events' ? Promise.reject(new Error('offline')) : ok([]))); tap(w, 'event');
  assert.match(grid(w), /Couldn’t load events/);
});
test('Try again re-reads only the failed sources and recovers', async () => {
  let fail = true; const w = await boot((u) => (src(u) === 'profile' && fail ? http500() : ok(src(u) === 'profile' ? [{ slug: 'brandy', display_name: 'Brandy', account_type: 'brand' }] : [])));
  tap(w, 'brand'); assert.match(grid(w), /Couldn’t load brands/);
  fail = false; w.document.getElementById('connectRetry').click(); await wait(w);
  assert.match(grid(w), /Brandy/); assert.equal(stat(w, 'cB'), '1');
});
test('a 10 s timeout counts as failed (a hung source is not "empty")', async () => {
  const w = await boot((u) => (src(u) === 'venues' ? never() : ok([])), JS.replace(',10000);', ',50);'));
  await wait(w, 120); tap(w, 'venue');
  assert.match(grid(w), /Couldn’t load venues/);
});
test('Events at the 60-row cap read "60+" (a floor), 59 rows read 59, and "x of y" follows', async () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ slug: 'e' + i, title: 'E' + i, owner_handle: 'o', created_at: '2026-12-01T00:00:00Z' }));
  let w = await boot((u) => ok(src(u) === 'events' ? rows(61) : [])); tap(w, 'event');
  assert.equal(stat(w, 'cE'), '61+', 'rows at or over the cap are flagged'); assert.match(w.document.getElementById('count').textContent, /of 61\+$/);
  w = await boot((u) => ok(src(u) === 'events' ? rows(60) : [])); tap(w, 'event'); assert.equal(stat(w, 'cE'), '60+');
  w = await boot((u) => ok(src(u) === 'events' ? rows(59) : [])); tap(w, 'event'); assert.equal(stat(w, 'cE'), '59');
  assert.match(JS, /limit=60/); assert.match(JS, /EV_CAP=60/);
});
