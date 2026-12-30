'use strict';
// KEEPITIL APP: the radio sheet must work on TOUCH (Joe 12-29). In the app's WKWebView the native scroll view took the vertical pan on the handle (pointercancel, page scrolled/bounced) so
// swipe-down never closed the sheet. The sheet now runs the drag on touch events with a non-passive touchmove that calls preventDefault. Reproduced in the iOS Simulator on the real 1.0 (23) app (SE):
// before: swipe from the full sheet's handle scrolled the page; after: it closes. These tests send ONLY touch events (what that scroll-view case delivers), with a negative control = the previous sheet.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), test = require('node:test');
const { JSDOM } = require('jsdom');
const { SKIP, measure } = require('./helpers/chrome-measure.cjs');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SHEET = R('assets/js/pages/radio-sheet.js'), OLD = R('tests/fixtures/radio-sheet.before-touch.js'), CREATE = R('create/index.html');

function page({ app, width = 390, src = SHEET } = {}) {
  const html = CREATE.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<html /, app ? '<html class="kil-native" ' : '<html ');
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://keepitil.com/create/' });
  const w = dom.window; Object.defineProperty(w, 'innerHeight', { value: 800, configurable: true }); Object.defineProperty(w, 'innerWidth', { value: width, configurable: true });
  // what keepitil-radio.js injects (ids that matter): the bar with its song buttons + mute, and (after KIL_SET_RADIO_UI) the drawer
  const bar = w.document.createElement('div'); bar.id = 'kil-radio'; bar.style.display = 'none';
  bar.innerHTML = '<button id="kr-live"></button><div class="krb-tracks"><button class="kr-nav" id="kr-prev"></button><div id="kr-tk-cur"></div><button class="kr-nav" id="kr-next"></button></div><div class="kr-ctrls"><button class="kr-util" id="kr-mute"></button></div>';
  w.document.body.appendChild(bar);
  const calls = { ui: [], sel: [] }; let idx = 0; const list = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
  w.KIL_SET_RADIO_UI = (s) => { calls.ui.push(s); if (!w.document.getElementById('kr-drawer')) { const d = w.document.createElement('div'); d.id = 'kr-drawer'; d.innerHTML = '<button class="kr-st"></button>'; w.document.body.appendChild(d); } };
  w.__kilRadioPlaylists = () => ({ list, index: idx }); w.__kilRadioSelect = (i) => { idx = ((i % 3) + 3) % 3; calls.sel.push(idx); w.document.dispatchEvent(new w.CustomEvent('kil-radio-state', { detail: { playlist: list[idx].name } })); };
  w.__kilRadioState = () => w.document.dispatchEvent(new w.CustomEvent('kil-radio-state', { detail: { playlist: list[idx].name } }));
  w.ontouchstart = null; w.eval(src);
  if (!w.document.getElementById('kil-rsheet')) w.document.dispatchEvent(new w.Event('DOMContentLoaded'));   // jsdom may still report 'loading'
  return { w, d: w.document, calls };
}

let T = 1;
const tch = (w, type, y, id = 1) => { const e = new w.Event(type, { bubbles: true, cancelable: true }); const t = { identifier: id, clientY: y, clientX: 100 };
  Object.defineProperty(e, 'touches', { value: type === 'touchend' || type === 'touchcancel' ? [] : [t] }); Object.defineProperty(e, 'changedTouches', { value: [t] }); Object.defineProperty(e, 'timeStamp', { value: T }); return e; };
// swipe on an element with touch events ONLY: a slow drag (ms apart) so the release is a position snap, not a flick
function swipe(w, el, dy, ms = 2000) { const y0 = 500, n = 8; const moves = []; T = 1000; el.dispatchEvent(tch(w, 'touchstart', y0));
  for (let i = 1; i <= n; i++) { T = 1000 + (ms * i) / n; const m = tch(w, 'touchmove', y0 + (dy * i) / n); el.dispatchEvent(m); moves.push(m.defaultPrevented); }
  el.dispatchEvent(tch(w, 'touchend', y0 + dy)); return moves; }

test('TOUCH: touch events alone drive the sheet: swipe up opens, swipe down full -> peek -> closed; every touchmove is preventDefault-ed so the native scroll cannot take the pan', () => {
  const { w, d } = page({ app: true }), s = d.getElementById('kil-rsheet'), g = d.getElementById('rs-grab'), st = () => s.dataset.state;
  let mv = swipe(w, g, -300); assert.equal(st(), 'full', 'touch swipe up from peek -> full'); assert.ok(mv.every(Boolean), 'touchmove is default-prevented (this is what stops the WKWebView scroll view)');
  mv = swipe(w, g, 300); assert.equal(st(), 'peek', 'touch swipe down from full -> peek'); assert.ok(mv.every(Boolean));
  swipe(w, g, 300); assert.equal(st(), 'closed', 'touch swipe down from peek -> closed');
  swipe(w, g, -150); assert.equal(st(), 'peek', 'touch swipe up from closed -> peek');
  swipe(w, g, -30, 20); assert.equal(st(), 'full', 'a quick short flick up steps one state'); swipe(w, g, 30, 20); assert.equal(st(), 'peek', 'a quick short flick down steps one state');
});
test('TOUCH: a touch TAP is not a drag (no touchmove preventDefault, no state change from the engine); buttons in the peek row never start a drag; the click still steps the sheet', () => {
  const { w, d } = page({ app: true }), s = d.getElementById('kil-rsheet'), g = d.getElementById('rs-grab'), h = d.getElementById('rs-handle');
  const a = tch(w, 'touchstart', 500), b = tch(w, 'touchend', 500); h.dispatchEvent(a); h.dispatchEvent(b); assert.equal(a.defaultPrevented, false); assert.equal(b.defaultPrevented, false, 'touchstart/touchend are never prevented, so the browser still sends the click');
  assert.equal(s.dataset.state, 'peek'); h.click(); assert.equal(s.dataset.state, 'full'); h.click(); assert.equal(s.dataset.state, 'peek');
  const btn = d.getElementById('kr-prev'); T = 1000; btn.dispatchEvent(tch(w, 'touchstart', 500)); const m = tch(w, 'touchmove', 380); btn.dispatchEvent(m); btn.dispatchEvent(tch(w, 'touchend', 380));
  assert.equal(m.defaultPrevented, false, 'a swipe that starts on a song button scrolls as usual'); assert.equal(s.dataset.state, 'peek');
});
test('TOUCH: iOS sends pointer events (pointerType touch) AND touch events for one gesture: the sheet moves once, not twice', () => {
  const { w, d } = page({ app: true }), s = d.getElementById('kil-rsheet'), g = d.getElementById('rs-grab');
  const p = (type, y) => { const e = new w.MouseEvent(type, { bubbles: true, cancelable: true, clientY: y, clientX: 100, button: 0 }); Object.defineProperty(e, 'pointerId', { value: 3 }); Object.defineProperty(e, 'pointerType', { value: 'touch' }); return e; };
  T = 1000; g.dispatchEvent(p('pointerdown', 500)); g.dispatchEvent(tch(w, 'touchstart', 500));
  for (let i = 1; i <= 8; i++) { T = 1000 + 250 * i; g.dispatchEvent(p('pointermove', 500 - 37 * i)); g.dispatchEvent(tch(w, 'touchmove', 500 - 37 * i)); }
  g.dispatchEvent(p('pointerup', 204)); g.dispatchEvent(tch(w, 'touchend', 204)); assert.equal(s.dataset.state, 'full');
});
test('NEGATIVE CONTROL: the previous sheet (pointer events only) ignores the same touch-only swipe, so these tests can fail', () => {
  const { w, d } = page({ app: true, src: OLD }), s = d.getElementById('kil-rsheet'), g = d.getElementById('rs-grab');
  const mv = swipe(w, g, -300); assert.equal(s.dataset.state, 'peek', 'old sheet does not move on touch-only input'); assert.ok(!mv.some(Boolean), 'and never prevents the scroll');
});
// ── real Chrome with touch emulation (Input.dispatchTouchEvent): the sheet closes by touch swipe and the page does not scroll
const appHtml = CREATE.replace(/<html /, '<html class="kil-native" ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [W, H] of [[390, 844], [375, 667]]) {
  test(`CHROME ${W}x${H} touch emulation: swipe up opens, swipe down closes by steps, tap on the handle steps, the page itself does not scroll`, { skip: SKIP }, async () => {
    const out = await measure('/create/', W, async ({ evaluate, send }) => {
      await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>/No thanks/i.test(b.textContent));if(b)b.click();const c=document.getElementById('kil-consent');if(c)c.remove();return document.documentElement.classList.contains('kil-native')&&('ontouchstart' in window)})()`);
      const rect = () => evaluate(`(()=>{const r=document.getElementById('rs-handle').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,st:document.getElementById('kil-rsheet').dataset.state,sy:scrollY}})()`);
      const touch = async (x, y0, y1, steps = 12, ms = 400) => { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
        for (let i = 1; i <= steps; i++) { await sleep(ms / steps); await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / steps }] }); }
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(450); };
      const log = []; let r = await rect(); log.push(r.st);
      await touch(r.x, r.y, r.y - 300, 12, 1500); r = await rect(); log.push(r.st);        // slow swipe up -> full
      await touch(r.x, r.y, r.y + 260, 12, 1500); r = await rect(); log.push(r.st);        // slow swipe down -> peek
      await touch(r.x, r.y, r.y + 300, 12, 1500); r = await rect(); log.push(r.st);        // slow swipe down -> closed
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y }] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(450); r = await rect(); log.push(r.st);   // tap -> peek
      return { log, sy: r.sy };
    }, { overlays: { '/create/index.html': appHtml }, height: H, settleMs: 1800, touch: true });
    assert.deepEqual(out.log, ['peek', 'full', 'peek', 'closed', 'peek']); assert.equal(out.sy, 0, 'the page did not scroll under the gesture');
  });
}

// ── 12-29 nits from #743 review: (a) a jittery tap is never prevented, (b) the click after a swipe is eaten once, not on a timer tick
const OLD_PREVENT = SHEET.replace('advance(e.touches[i].clientY, e.timeStamp, drag.id, e); return;', 'advance(e.touches[i].clientY, e.timeStamp, drag.id, e); if (drag && e.cancelable) e.preventDefault(); return;');
test('NITS (a): a touchmove under the 6px threshold is NOT default-prevented (tap jitter), the move past it is', () => {
  const { w, d } = page({ app: true }), h = d.getElementById('rs-handle'), s = d.getElementById('kil-rsheet');
  T = 1000; h.dispatchEvent(tch(w, 'touchstart', 500)); const j = tch(w, 'touchmove', 503); h.dispatchEvent(j); assert.equal(j.defaultPrevented, false, '3px jitter is not prevented');
  const m = tch(w, 'touchmove', 540); h.dispatchEvent(m); assert.equal(m.defaultPrevented, true, 'past 6px the pan is prevented'); h.dispatchEvent(tch(w, 'touchend', 540)); assert.ok(s.dataset.state);
});
test('NITS (a) NEGATIVE CONTROL: with the old unconditional preventDefault the same jitter IS prevented', () => {
  assert.notEqual(OLD_PREVENT, SHEET, 'control source differs');
  const { w, d } = page({ app: true, src: OLD_PREVENT }), h = d.getElementById('rs-handle');
  T = 1000; h.dispatchEvent(tch(w, 'touchstart', 500)); const j = tch(w, 'touchmove', 503); h.dispatchEvent(j); assert.equal(j.defaultPrevented, true);
});
test('NITS (b): the click a swipe fires on the handle is eaten once even after the timer tick, and the next real tap still steps', async () => {
  const { w, d } = page({ app: true }), s = d.getElementById('kil-rsheet'), g = d.getElementById('rs-grab'), h = d.getElementById('rs-handle');
  swipe(w, g, -300); assert.equal(s.dataset.state, 'full');
  await new Promise((r) => setTimeout(r, 30));            // a late click (after the old setTimeout(0)) used to slip through and step the sheet
  h.click(); assert.equal(s.dataset.state, 'full', 'the swipe-end click is swallowed');
  h.click(); assert.equal(s.dataset.state, 'peek', 'the next tap works');
});
test('NITS (b) NEGATIVE CONTROL: the old setTimeout(0) lets a late click through', async () => {
  const OLD_B = SHEET.replace('}, 400); lastDrag = d;', '}, 0); lastDrag = d;'); assert.notEqual(OLD_B, SHEET);
  const { w, d } = page({ app: true, src: OLD_B }), s = d.getElementById('kil-rsheet'), g = d.getElementById('rs-grab'), h = d.getElementById('rs-handle');
  swipe(w, g, -300); await new Promise((r) => setTimeout(r, 30)); h.click(); assert.equal(s.dataset.state, 'peek', 'old: late click stepped the sheet');
});
