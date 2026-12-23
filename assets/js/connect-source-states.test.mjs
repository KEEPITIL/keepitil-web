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
  w.eval(readFileSync(new URL('assets/js/kil-profile-kind.js', root), 'utf8'));   /* the shared kind rule the page loads before the roster */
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
  tap(w, 'artist'); assert.doesNotMatch(grid(w), /Couldn’t load/, 'a healthy source is unaffected');
});
test('a network error (rejected fetch) is a failure, not an empty list', async () => {
  const w = await boot((u) => (src(u) === 'venues' ? Promise.reject(new Error('offline')) : ok([]))); tap(w, 'venue');
  assert.match(grid(w), /Couldn’t load venues/);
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
test('a retried source gets its own 10 s timeout: a hung retry ends as failed again, not stuck on loading (Duet nit on #709)', async () => {
  let hang = false; const fast = JS.replace(/,10000\);/g, ',60);');
  const w = await boot((u) => (src(u) === 'profile' ? (hang ? never() : http500()) : ok([])), fast); tap(w, 'brand');
  assert.match(grid(w), /Couldn’t load brands/); hang = true;
  w.document.getElementById('connectRetry').click(); await wait(w, 20);
  assert.equal(w.document.getElementById('grid').getAttribute('aria-busy'), 'true', 'a retry in flight shows loading, not "No brands yet"'); assert.doesNotMatch(grid(w), /No brands yet|Couldn’t load/);
  await wait(w, 150); assert.match(grid(w), /Couldn’t load brands/);
  assert.match(JS, /var _t=setTimeout\(function\(\)\{ if\(SRC\[name\]==='loading'\)/);
});
