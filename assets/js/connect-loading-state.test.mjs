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
  const mutant = JS.replace('var loading=(!_settled||srcState(kind)===\'loading\')&&!list.length&&!failed;', 'var loading=false;');
  assert.notEqual(mutant, JS, 'the mutation applied');
  const w = page(); w.fetch = () => new Promise(() => {}); w.eval(mutant);
  assert.equal(w.document.getElementById('grid').querySelector('.skel'), null);
});

/* Layout-shift guard (Duet CHANGES on #694): the skeleton must be the card's exact box. Real layout was measured in a browser at 375 and 1280 with the roster delayed:
   skeleton 260.25 x 173.5 / 333.75 x 222.5 = card, row tops identical, nothing in the grid shifts on the swap. jsdom has no layout, so CI pins the CSS contract that produces it. */
const rule = (sel, css = HTML) => { const m = css.match(new RegExp('(?:^|\\n|\\})\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}')); return m ? m[1] : ''; };
const contractOk = (html) => { const sk = rule('.skel', html), img = rule('.skel-img', html), card = [...html.matchAll(/\n\.card\{([^}]*)\}/g)].map((m) => m[1]).join(';');
  return /aspect-ratio:2\/3/.test(sk) && /aspect-ratio:2\/3/.test(card) && /display:flex/.test(sk) && /flex-direction:column/.test(sk) && /border:1px solid var\(--panel-brd\)/.test(sk) && /box-sizing:border-box/.test(sk)
    && /border-radius:16px/.test(sk) && /@media\(max-width:680px\)\{\.skel\{border-radius:9px;\}\}/.test(html) && /\.card\{border-radius:9px;aspect-ratio:2\/3;/.test(html) && /flex:1 1 auto/.test(img) && !/aspect-ratio/.test(img); };
test('skeleton box = card box: 2:3, column flex, 1px border, same radii at desktop and phone, image flexes', () => assert.equal(contractOk(HTML), true));
test('negative control: the old 1:1 image skeleton, a different ratio or a missing border each fail the contract', () => {
  for (const [from, to] of [['.skel-img{flex:1 1 auto;min-height:0;', '.skel-img{aspect-ratio:1/1;'], ['.skel{position:relative;box-sizing:border-box;aspect-ratio:2/3;', '.skel{position:relative;box-sizing:border-box;aspect-ratio:1/1;'], ['background:var(--panel);border:1px solid var(--panel-brd);}   /* the card', 'background:var(--panel);}   /* the card']]) {
    assert.ok(HTML.includes(from), 'mutation target present: ' + from.slice(0, 30)); assert.equal(contractOk(HTML.replace(from, to)), false, to.slice(0, 40));
  }
});
test('10 s fallback: if the roster fetches hang, the skeletons stop and the honest state shows', () => {
  const w = page(); const timers = []; w.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  w.fetch = () => new Promise(() => {}); w.eval(JS);
  const g = w.document.getElementById('grid'); assert.ok(g.querySelector('.skel'), 'skeleton while waiting');
  const t = timers.find((x) => x.ms === 10000); assert.ok(t, 'a 10 s settle timer is armed');
  t.fn();
  assert.equal(g.querySelector('.skel'), null); assert.equal(g.getAttribute('aria-busy'), 'false');
});
