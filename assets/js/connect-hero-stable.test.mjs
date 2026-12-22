// node --test assets/js/connect-hero-stable.test.mjs
// /connect hero stats must not shift when the roster settles (KODE 2026-12-21: CLS 0.05 at 375). The row is centred on phones, so a Brands/Venues stat that showed a dash and then vanished (empty category) moved the whole row.
// Measured in a browser with the roster delayed 3 s: before the fix 3 stats at x=94.5/165.7/234.8 became 1 stat at x=163.2 (layout-shift 0.0498, source "hero"); after: one Artists stat at x=163.2, width 48.7, before and after (CLS 0).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../../', import.meta.url);
const HTML = readFileSync(new URL('connect/index.html', root), 'utf8');
const JS = readFileSync(new URL('assets/js/pages/connect-roster.js', root), 'utf8');
const page = () => new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://keepitil.com/connect/' }).window;
const shown = (w, id) => { const el = w.document.getElementById(id); return !!el && el.parentNode.style.display !== 'none' && !el.parentNode.hidden; };
const settle = (w) => new Promise((r) => w.setTimeout(r, 30));

test('served HTML: only the Artists stat is visible before any script; Brands/Venues start hidden; numbers use tabular figures', () => {
  const w = page();
  assert.equal(shown(w, 'cA'), true); assert.equal(shown(w, 'cB'), false); assert.equal(shown(w, 'cV'), false);
  assert.match(HTML, /\.stat b\{font-variant-numeric:tabular-nums;min-width:2ch;/);
});
test('loading: Artists reads a dash in its final box, empty Brands/Venues stay hidden (no dash that later disappears)', () => {
  const w = page(); w.fetch = () => new Promise(() => {}); w.eval(JS);
  assert.equal(shown(w, 'cA'), true); assert.ok(/^[–\d]/.test(w.document.getElementById('cA').textContent));
  assert.equal(shown(w, 'cB'), false); assert.equal(shown(w, 'cV'), false);
});
test('settled with empty Brands/Venues: they were hidden while loading and stay hidden (nothing appears or disappears); a real count still shows', async () => {
  const w = page(); w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve([]), text: () => Promise.resolve('') }); w.eval(JS);
  const before = ['cB', 'cV'].map((i) => shown(w, i)); await settle(w);
  assert.deepEqual(before, [false, false]); assert.deepEqual(['cB', 'cV'].map((i) => shown(w, i)), [false, false]);
  /* a non-empty count is never hidden: the rule only hides n===0 */
  assert.match(JS, /w\.style\.display=\(n===0&&/);
});
test('negative control: with the old rule (empty non-artist stats shown as a dash while loading) Brands/Venues are visible then vanish, which is the shift', async () => {
  const old = JS.replace("(n===0&&(_settled||p[1]!=='artist'))", '(_settled&&n===0)');
  assert.notEqual(old, JS, 'the mutation applied');
  const w = page(); w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve([]), text: () => Promise.resolve('') }); w.eval(old);
  assert.equal(shown(w, 'cB'), true, 'old rule: visible while loading'); await settle(w);
  assert.equal(shown(w, 'cB'), false, 'old rule: gone after settle (the shift)');
});
