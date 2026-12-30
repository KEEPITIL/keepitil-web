// node --test assets/js/connect-categories.test.mjs
// Joe 12-22 17:40: Connect lists EXACTLY Artists | Brands | Venues (no Events, no Services); default tab Artists; hero count follows the tab; an empty category says so; brand/venue search is "name or city".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../../', import.meta.url);
const HTML = readFileSync(new URL('connect/index.html', root), 'utf8');
const JS = readFileSync(new URL('assets/js/pages/connect-roster.js', root), 'utf8');
const settle = (w) => new Promise((r) => w.setTimeout(r, 60));
async function boot(url = 'https://keepitil.com/connect/') {
  const w = new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url }).window;
  w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve([]), text: () => Promise.resolve('') });
  w.eval(JS); await settle(w); return w;
}
const D = (w) => w.document;
const tabs = (w) => [...D(w).getElementById('seg').children].filter((b) => b.style.display !== 'none').map((b) => b.textContent.trim());
const vis = (w) => ['cA', 'cB', 'cV'].filter((i) => D(w).getElementById(i).parentNode.style.display !== 'none');
const tap = (w, k) => { D(w).querySelector('#seg [data-k="' + k + '"]').click(); };

test('served HTML: exactly three tabs (Artists, Brands, Venues), no Events/Services tab or stat anywhere', () => {
  assert.deepEqual([...HTML.matchAll(/<button data-k="(\w+)">/g)].map((m) => m[1]), ['artist', 'brand', 'venue']);
  assert.doesNotMatch(HTML, /data-k="event"|data-k="services"|id="cE"|statSvc|<span>Events<\/span>/);
});
test('toggle: Artists, Brands, Venues and Maps (the 4th option, Joe 12-30) even with nothing published; the default tab is Artists', async () => {
  const w = await boot(); assert.deepEqual(tabs(w), ['Artists', 'Brands', 'Venues', 'Maps']);
  assert.equal(D(w).querySelector('#seg .on').dataset.k, 'artist');
});
test('the roster makes no events request and has no events loader', async () => {
  const urls = []; const w = new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://keepitil.com/connect/' }).window;
  w.fetch = (u) => { urls.push(String(u)); return Promise.resolve({ ok: true, json: () => Promise.resolve([]) }); }; w.eval(JS); await settle(w);
  assert.ok(!urls.some((u) => /\/events\?/.test(u))); assert.equal(urls.length, 3);
  assert.doesNotMatch(JS, /LOADERS\.events|show_on_explore|EV_CAP/);
});
test('hero count follows the selected tab and never says events', async () => {
  const w = await boot(); assert.deepEqual(vis(w), ['cA']);
  tap(w, 'brand'); assert.deepEqual(vis(w), ['cB']); assert.equal(D(w).getElementById('cB').textContent, '0');
  tap(w, 'venue'); assert.deepEqual(vis(w), ['cV']);
  assert.doesNotMatch(D(w).querySelector('.stats').textContent, /events/i);
});
test('an empty category shows a short empty state, not a hidden tab', async () => {
  const w = await boot(); tap(w, 'brand');
  assert.match(D(w).getElementById('grid').textContent, /No brands yet/); tap(w, 'venue'); assert.match(D(w).getElementById('grid').textContent, /No venues yet/);
  assert.equal(D(w).querySelector('#seg [data-k="venue"]').classList.contains('on'), true);
});
test('search prompt: brands and venues say name or city; artists keep name, city, or genre', async () => {
  const w = await boot(); const q = D(w).getElementById('q');
  assert.equal(q.placeholder, 'Search by name, city, or genre…');
  tap(w, 'brand'); assert.equal(q.placeholder, 'Search by name or city…'); tap(w, 'venue'); assert.equal(q.placeholder, 'Search by name or city…');
  tap(w, 'artist'); assert.equal(q.placeholder, 'Search by name, city, or genre…');
});
test('deep links: ?kind=venue lands on Venues; ?kind=event (retired) and ?kind=services fall back to Artists', async () => {
  let w = await boot('https://keepitil.com/connect/?kind=venue'); assert.equal(D(w).querySelector('#seg [data-k="venue"]').classList.contains('on'), true); assert.deepEqual(vis(w), ['cV']);
  for (const k of ['event', 'services']) { w = await boot('https://keepitil.com/connect/?kind=' + k); assert.equal(D(w).querySelector('#seg .on').dataset.k, 'artist', k); }
});
