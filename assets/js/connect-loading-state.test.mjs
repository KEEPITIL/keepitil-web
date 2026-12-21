// node --test assets/js/connect-loading-state.test.mjs
// /connect first paint: until the roster fetches settle the grid shows skeleton cards, never a blank grid and never "No matches" (Muse 2026-12-21: empty grid flashed before the cards loaded).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../../', import.meta.url);
const HTML = readFileSync(new URL('connect/index.html', root), 'utf8');
const JS = readFileSync(new URL('assets/js/pages/connect-roster.js', root), 'utf8');
const page = () => new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://keepitil.com/connect/' }).window;
const tick = (w) => new Promise((r) => w.setTimeout(r, 30));

test('the served HTML already holds skeleton cards in the grid (no blank grid before the script runs)', () => {
  const g = page().document.getElementById('grid');
  assert.equal(g.getAttribute('aria-busy'), 'true');
  assert.ok(g.querySelectorAll('.skel').length >= 4, 'at least a row of skeletons');
  assert.equal(g.querySelector('.card'), null);
  assert.match(HTML, /@media\(prefers-reduced-motion:no-preference\)\{\.skel-img/, 'the shimmer is off for reduced motion');
});
test('first render with every roster fetch still in flight: skeletons, no "No matches", busy', () => {
  const w = page(); w.fetch = () => new Promise(() => {}); w.eval(JS);
  const g = w.document.getElementById('grid');
  assert.ok(g.querySelectorAll('.skel').length >= 4);
  assert.equal(g.querySelector('.empty'), null); assert.doesNotMatch(g.textContent, /No matches/);
  assert.equal(g.getAttribute('aria-busy'), 'true');
});
test('once the fetches settle, skeletons are gone; a search with no hit then says "No matches" (the honest empty state)', async () => {
  const w = page(); w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve([]), text: () => Promise.resolve('') }); w.eval(JS);
  await tick(w);
  const g = w.document.getElementById('grid');
  assert.equal(g.querySelector('.skel'), null); assert.equal(g.getAttribute('aria-busy'), 'false');
  const q = w.document.getElementById('q'); q.value = 'zzzzqqqq'; q.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.ok(g.querySelector('.empty'), 'No matches after settle'); assert.equal(g.querySelector('.skel'), null);
});
test('negative control: with the loading rule removed the first paint has no skeleton (the test can fail)', () => {
  const mutant = JS.replace('var loading=!_settled&&!list.length;', 'var loading=false;');
  assert.notEqual(mutant, JS, 'the mutation applied');
  const w = page(); w.fetch = () => new Promise(() => {}); w.eval(mutant);
  assert.equal(w.document.getElementById('grid').querySelector('.skel'), null);
});
