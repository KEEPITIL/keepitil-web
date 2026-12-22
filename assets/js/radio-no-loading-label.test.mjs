// Live walk KIL-W14 (2026-12-07): the docked radio bar said "Loading…" for 10 s+ (until the deferred SoundCloud mount at
// KIL_RADIO_AUTOPLAY_MS), on every page. It now starts on LIVE READY, the honest pre-gesture label.
// METHOD: the REAL keepitil-radio.js in jsdom with a fake clock (as radio-lazy-sc.test.mjs); the SoundCloud widget never loads.
// NEGATIVE CONTROL: the same run on the script with the old "Loading…" markup shows "Loading…" for the whole wait.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RADIO = readFileSync(path.join(root, 'assets/js/keepitil-radio.js'), 'utf8');
const PLAIN = '<!doctype html><html><head></head><body><main><p>page</p></main></body></html>';

function labelsOver(code, phone) {
  const dom = new JSDOM(PLAIN, { url: 'https://keepitil.com/', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: new VirtualConsole() });
  const w = dom.window, d = w.document;
  let now = 0, seq = 0; const q = new Map();
  w.setTimeout = (fn, ms = 0) => { const id = ++seq; q.set(id, { fn, at: now + (+ms || 0) }); return id; };
  w.setInterval = (fn, ms = 0) => { const id = ++seq; q.set(id, { fn, at: now + (+ms || 0), every: Math.max(1, +ms || 0) }); return id; };
  w.clearTimeout = w.clearInterval = (id) => { q.delete(id); };
  w.requestAnimationFrame = (fn) => w.setTimeout(() => fn(now), 16);
  w.requestIdleCallback = (fn) => w.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 50 }), 50);
  w.matchMedia = (qs) => ({ matches: /max-width:\s*860px/.test(qs) ? phone : false, media: qs, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  w.fetch = () => new Promise(() => {});
  w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {};
  const advance = (ms) => { const until = now + ms;
    for (let g = 0; g < 100000; g++) { let nx = null; for (const [id, t] of q) if (t.at <= until && (!nx || t.at < nx[1].at)) nx = [id, t]; if (!nx) break;
      const [id, t] = nx; now = t.at; if (t.every) t.at = now + t.every; else q.delete(id); try { t.fn(); } catch (e) {} }
    now = until; };
  w.eval(code);
  d.dispatchEvent(new w.Event('DOMContentLoaded')); w.dispatchEvent(new w.Event('load'));
  const seen = [];
  for (let s = 0; s <= 12; s++) { const t = d.getElementById('kil-track'); seen.push(t ? t.textContent : null); advance(1000); }
  return seen;
}

test('KIL-W14: from first paint through the 10 s deferred mount the bar never says Loading (desktop and phone)', () => {
  for (const phone of [false, true]) {
    const seen = labelsOver(RADIO, phone);
    assert.ok(seen[0] !== null, 'the bar is built');
    for (const l of seen) assert.doesNotMatch(String(l), /Loading/, JSON.stringify(seen));
    assert.equal(seen[0], 'LIVE READY');
  }
});

test('NEGATIVE CONTROL: the old markup ("Loading…") shows Loading through the first 9 s', () => {
  const old = RADIO.replace(`'<span class="kr-tkt" id="kil-track">LIVE READY</span>'`, `'<span class="kr-tkt" id="kil-track">Loading…</span>'`);
  assert.notEqual(old, RADIO);
  const seen = labelsOver(old, false);
  for (const l of seen.slice(0, 9)) assert.match(String(l), /Loading/, JSON.stringify(seen));
});
