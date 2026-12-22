// node --test assets/js/connect-categories.test.mjs
// Joe 12-22: Connect lists ARTISTS | BRANDS | VENUES | EVENTS, each tab always visible; the hero count follows the tab; an empty category says so; brand/venue search is "name or city".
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
const vis = (w) => ['cA', 'cB', 'cV', 'cE'].filter((i) => D(w).getElementById(i).parentNode.style.display !== 'none');
const tap = (w, k) => { D(w).querySelector('#seg [data-k="' + k + '"]').click(); };

test('toggle: Artists, Brands, Venues, Events all show even with nothing published (Services stays out until it has a listing)', async () => {
  const w = await boot(); assert.deepEqual(tabs(w), ['Artists', 'Brands', 'Venues', 'Events']);
});
test('hero count follows the selected tab: one stat at a time', async () => {
  const w = await boot(); assert.deepEqual(vis(w), ['cA']);
  tap(w, 'brand'); assert.deepEqual(vis(w), ['cB']); assert.equal(D(w).getElementById('cB').textContent, '0');
  tap(w, 'venue'); assert.deepEqual(vis(w), ['cV']);
  tap(w, 'event'); assert.deepEqual(vis(w), ['cE']);
  assert.equal(D(w).querySelector('#cE').nextElementSibling.textContent, 'Events');
});
test('an empty category shows a short empty state, not a hidden tab', async () => {
  const w = await boot(); tap(w, 'brand');
  assert.match(D(w).getElementById('grid').textContent, /No brands yet/); tap(w, 'venue'); assert.match(D(w).getElementById('grid').textContent, /No venues yet/);
  assert.equal(D(w).querySelector('#seg [data-k="brand"]').classList.contains('on') === false, true);
  assert.equal(D(w).querySelector('#seg [data-k="venue"]').classList.contains('on'), true);
});
test('search prompt: brands and venues say name or city; artists keep name, city, or genre', async () => {
  const w = await boot(); const q = D(w).getElementById('q');
  assert.equal(q.placeholder, 'Search by name, city, or genre…');
  tap(w, 'brand'); assert.equal(q.placeholder, 'Search by name or city…'); tap(w, 'venue'); assert.equal(q.placeholder, 'Search by name or city…');
  tap(w, 'artist'); assert.equal(q.placeholder, 'Search by name, city, or genre…');
});
test('a deep link to ?kind=venue lands on Venues even though it is empty', async () => {
  const w = await boot('https://keepitil.com/connect/?kind=venue'); assert.equal(D(w).querySelector('#seg [data-k="venue"]').classList.contains('on'), true); assert.deepEqual(vis(w), ['cV']);
});
