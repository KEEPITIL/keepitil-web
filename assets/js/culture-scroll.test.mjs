// Culture scroll regression (Joe, KEEPITIL 1.0 (14), 12-22): "Broken page. Glitches. Don't scroll."
// Cause: the browse layout has no <header class="hero">, but the legacy landing scripts still ran:
// autoadvance bailed without settle(), so html.cul-landing stayed forever and head-snap forced scrollTo(0,0) on every scroll.
// Run: node --test assets/js/culture-scroll.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const { JSDOM } = req('jsdom');
const SRC = (f) => fs.readFileSync(new URL('./pages/' + f, import.meta.url), 'utf8');
const HTML = fs.readFileSync(new URL('../../culture/index.html', import.meta.url), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function boot(body) {
  const dom = new JSDOM('<!doctype html><html><body>' + body + '</body></html>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  let forced = 0, y = 0;
  Object.defineProperty(w, 'scrollY', { get: () => y, configurable: true });
  w.scrollTo = (a, b) => { const t = typeof a === 'object' ? a.top : b; if (t === 0) forced++; y = t; };
  w.matchMedia = w.matchMedia || (() => ({ matches: false }));
  w.eval(SRC('culture-head-snap.js'));
  w.eval(SRC('culture-autoadvance.js'));
  return { w, doc: w.document, setY: (v) => { y = v; w.dispatchEvent(new w.Event('scroll')); }, forced: () => forced };
}

test('the Culture page has no landing hero (so the landing state must end by itself)', () => {
  assert.doesNotMatch(HTML, /<header class="hero">/);
});

test('no hero: landing state ends, and a scroll to 600 is NOT snapped back to 0', async () => {
  const t = boot('<main class="wrap"><div id="culBrowse"></div></main>');
  await wait(60);
  assert.equal(t.doc.documentElement.classList.contains('cul-landing'), false, 'cul-landing removed');
  assert.equal(t.doc.documentElement.classList.contains('cul-in'), false, 'no hero = nothing to freeze: cul-in (desktop overflow:hidden lock) is NOT set');
  const before = t.forced();
  t.setY(600);
  await wait(20);
  assert.equal(t.forced(), before, 'no scrollTo(0) forced by head-snap');
});

test('head-snap alone (hero absent, autoadvance never ran) does not pin the page', async () => {
  const dom = new JSDOM('<!doctype html><html><body><main class="wrap"></main></body></html>', { runScripts: 'outside-only' });
  const w = dom.window; let forced = 0, y = 0;
  Object.defineProperty(w, 'scrollY', { get: () => y, configurable: true });
  w.scrollTo = () => { forced++; };
  w.eval(SRC('culture-head-snap.js'));
  y = 500; w.dispatchEvent(new w.Event('scroll'));
  assert.equal(forced, 0);
});

test('with a hero the landing is still held at 0 (legacy behaviour kept)', async () => {
  const dom = new JSDOM('<!doctype html><html><body><header class="hero"></header><main class="wrap"></main></body></html>', { runScripts: 'outside-only' });
  const w = dom.window; let forced = 0, y = 0;
  Object.defineProperty(w, 'scrollY', { get: () => y, configurable: true });
  w.scrollTo = () => { forced++; y = 0; };
  w.eval(SRC('culture-head-snap.js'));
  y = 500; w.dispatchEvent(new w.Event('scroll'));
  assert.equal(forced, 1);
});

test('desktop (>=861px): the legacy document lock is scoped away from the browse layout, so html/body can scroll; the lock still exists for the old feed', () => {
  const css = HTML.slice(HTML.indexOf('<style id="cul-advance-css">'), HTML.indexOf('</style>', HTML.indexOf('<style id="cul-advance-css">')));
  const lockRules = [...css.matchAll(/html\.cul-in[^{]*\{[^}]*overflow:hidden[^}]*\}/g)].map((m) => m[0]);
  assert.ok(lockRules.length >= 1, 'the lock rule is still there for a real feed');
  for (const r of lockRules) assert.match(r.split('{')[0], /:not\(:has\(body\.cul-browse\)\)/, 'every overflow lock excludes body.cul-browse: ' + r.slice(0, 80));
  const at = css.indexOf('@media(min-width:861px)'); assert.ok(at > 0 && css.indexOf('overflow:hidden') > at, 'the lock only ever applies at desktop width');
});
test('phone and desktop alike: with the browse layout the page ends in a scrollable state (no cul-landing, no cul-in), and a scroll is never forced back', async () => {
  for (const width of [375, 1363]) {
    const t = boot('<main class="wrap"><div id="culBrowse" data-w="' + width + '"></div></main>'); await wait(60);
    const c = t.doc.documentElement.classList;
    assert.equal(c.contains('cul-landing') || c.contains('cul-in'), false, width + 'px: no lock class');
    const before = t.forced(); t.setY(900); await wait(10); assert.equal(t.forced(), before, width + 'px: scroll kept');
  }
});
