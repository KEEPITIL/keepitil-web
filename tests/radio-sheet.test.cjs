'use strict';
// KEEPITIL APP ONLY: the /create (radio) slide-up sheet (Joe 12-29). assets/js/pages/radio-sheet.js moves the EXISTING radio bar + play button + station tiles into a draggable sheet; the website never has
// html.kil-native, so there it does nothing at all.
//   always runs: static contract + jsdom behaviour (gate, reuse, states, drag, keyboard)
//   KIL_CHROME=".../Google Chrome" : real Chrome at 390 and 1280 in app mode (geometry, 44px targets, above the bottom nav, drag/snap) + a NEGATIVE CONTROL that the web page is unchanged vs main's
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), test = require('node:test'), cp = require('node:child_process');
const { JSDOM } = require('jsdom');
const { SKIP, measure } = require('./helpers/chrome-measure.cjs');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SHEET = R('assets/js/pages/radio-sheet.js');
const CREATE = R('create/index.html');

test('CONTRACT: both pages load the sheet (deferred, after the radio script); /radio is still byte-identical to /create', () => {
  for (const f of ['create/index.html', 'radio/index.html']) {
    const h = R(f), a = h.indexOf('keepitil-radio.js'), b = h.indexOf('/assets/js/pages/radio-sheet.js');
    assert.ok(a > 0 && b > a, f + ': sheet script after keepitil-radio.js');
    assert.match(h, /<script src="\/assets\/js\/pages\/radio-sheet\.js(\?v=[\w]+)?" defer><\/script>/);
  }
  assert.equal(R('radio/index.html'), CREATE);
});
test('CONTRACT: the sheet gates on html.kil-native FIRST and builds no player and no second control (reuse rule)', () => {
  const code = SHEET.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(code.indexOf("classList.contains('kil-native')") > 0 && code.indexOf("classList.contains('kil-native')") < code.indexOf('createElement'), 'gate before any DOM work');
  assert.doesNotMatch(code, /kil-sc|iframe|new Audio|<audio|soundcloud|id="kr-|id="radioPlay|id="kil-radio/i, 'no second player, no duplicate control ids');
  assert.match(code, /getElementById\('kil-radio'\)[\s\S]*getElementById\('radioPlay'\)|getElementById\('radioPlay'\)/, 'it adopts the existing nodes');
  assert.match(R('assets/js/keepitil-radio.js'), /root\.classList\.contains\('kil-rsheet'\)\)\{ bar\.style\.removeProperty\('display'\); return; \}/, 'the bar stops hiding itself on phones only when the sheet hosts it');
});

// ── jsdom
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
  w.eval(src);
  if (!w.document.getElementById('kil-rsheet')) w.document.dispatchEvent(new w.Event('DOMContentLoaded'));   // jsdom may still report 'loading'
  return { w, d: w.document, calls };
}
const ptr = (w, type, y, id = 1) => { const e = new w.MouseEvent(type, { bubbles: true, cancelable: true, clientY: y, clientX: 100, button: 0 }); Object.defineProperty(e, 'pointerId', { value: id }); return e; };

test('WEB (negative control): without html.kil-native nothing is built, moved or styled', () => {
  const { w, d } = page({ app: false });
  assert.equal(d.getElementById('kil-rsheet'), null); assert.equal(d.getElementById('kil-rsheet-css'), null); assert.ok(!d.documentElement.classList.contains('kil-rsheet'));
  assert.equal(d.getElementById('kil-radio').parentNode, d.body, 'the bar stays where the radio script put it'); assert.equal(d.getElementById('radioPlay').closest('#radioListen') !== null, true, 'the play button stays in the RADIO section');
  assert.equal(w.__kilRadioSheet, undefined);
});
test('APP: the sheet mounts, ADOPTS the one existing bar + play button (same nodes, no copies), and starts at peek', () => {
  const { d } = page({ app: true }), s = d.getElementById('kil-rsheet'), bar = d.getElementById('kil-radio'), play = d.getElementById('radioPlay');
  assert.ok(s && d.documentElement.classList.contains('kil-rsheet')); assert.equal(s.dataset.state, 'peek');
  assert.equal(bar.parentNode.id, 'rs-peek'); assert.equal(play.parentNode.id, 'rs-peek');
  assert.equal(d.querySelectorAll('#kil-radio').length, 1); assert.equal(d.querySelectorAll('#radioPlay').length, 1); assert.equal(d.querySelectorAll('#kr-mute,#kr-prev,#kr-next').length, 3);
  assert.notEqual(bar.style.display, 'none', 'the phone-hide inline style is gone');
});
test('APP: handle tap steps peek -> full -> peek; full builds the drawer ONCE (tiles + queue) and moves it into the sheet; keyboard + Escape', () => {
  const { w, d, calls } = page({ app: true }), s = d.getElementById('kil-rsheet'), h = d.getElementById('rs-handle');
  h.click(); assert.equal(s.dataset.state, 'full'); assert.deepEqual(calls.ui, ['drawer']); assert.equal(d.getElementById('kr-drawer').parentNode.id, 'rs-body');
  h.click(); assert.equal(s.dataset.state, 'peek'); assert.equal(calls.ui[calls.ui.length - 1], 'compact', 'leaving full hands the radio back to compact'); h.click(); assert.equal(d.querySelectorAll('#kr-drawer').length, 1, 'drawer built once, never copied');
  s.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(s.dataset.state, 'peek'); s.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(s.dataset.state, 'closed');
  h.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); assert.equal(s.dataset.state, 'peek'); h.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); assert.equal(s.dataset.state, 'full');
  h.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); assert.equal(s.dataset.state, 'peek');
  assert.equal(h.getAttribute('aria-expanded'), 'true'); w.__kilRadioSheet.set('closed'); assert.equal(h.getAttribute('aria-expanded'), 'false');
});
test('APP: dragging the handle snaps to the nearest state; a flick goes one state; swipe down closes from peek; a tap is not a drag', () => {
  const { w, d } = page({ app: true }), s = d.getElementById('kil-rsheet'), g = d.getElementById('rs-grab'), st = () => s.dataset.state;
  const drag = (dy, ms = 2000) => { const t0 = 1000; const a = ptr(w, 'pointerdown', 500), m = ptr(w, 'pointermove', 500 + dy), u = ptr(w, 'pointerup', 500 + dy); Object.defineProperty(a, 'timeStamp', { value: t0 }); Object.defineProperty(m, 'timeStamp', { value: t0 + ms }); Object.defineProperty(u, 'timeStamp', { value: t0 + ms }); g.dispatchEvent(a); g.dispatchEvent(m); g.dispatchEvent(u); };
  drag(-300); assert.equal(st(), 'full', 'slow drag far up -> full');
  drag(300); assert.equal(st(), 'peek', 'slow drag far down from full lands on peek (nearest), not closed');
  drag(300); assert.equal(st(), 'closed', 'swipe down from peek closes');
  drag(-150); assert.equal(st(), 'peek', 'drag up from closed to peek');
  drag(-30, 20); assert.equal(st(), 'full', 'a quick short flick up steps one state');
  drag(30, 20); assert.equal(st(), 'peek', 'a quick short flick down steps one state');
  const before = st(); g.dispatchEvent(ptr(w, 'pointerdown', 500)); g.dispatchEvent(ptr(w, 'pointerup', 502)); assert.equal(st(), before, 'a 2px wobble is a tap, not a drag');
});
test('APP: no control of the sheet\'s own (no station stepper); buttons inside the peek row do not start a drag', () => {
  const { w, d } = page({ app: true }), s = d.getElementById('kil-rsheet');
  assert.equal(d.querySelectorAll('#kil-rsheet .rs-st-nav, #rs-stepper, #rs-st-name').length, 0, 'the sheet adds no station stepper (tiles are the one station control)');
  const mute = d.getElementById('kr-mute'); mute.dispatchEvent(ptr(w, 'pointerdown', 500)); mute.dispatchEvent(ptr(w, 'pointermove', 200)); mute.dispatchEvent(ptr(w, 'pointerup', 200));
  assert.equal(s.dataset.state, 'peek', 'dragging from a button does not move the sheet');
});
test('FIX: the radio\'s outside-click close cannot leave the full sheet in "compact" (the NOW PLAYING queue sat on "still connecting" forever); negative control without the re-assert', async () => {
  const run = async (src) => {
    const { w, d, calls } = page({ app: true, src }); d.addEventListener('click', (e) => { if (!e.target.closest('#kr-drawer, #kil-radio')) calls.ui.push('compact'); });   // the radio's own document handler
    d.getElementById('rs-handle').click(); await new Promise((r) => setTimeout(r, 5));
    d.getElementById('rs-body').click(); await new Promise((r) => setTimeout(r, 5));
    return calls.ui[calls.ui.length - 1];
  };
  assert.equal(await run(SHEET), 'drawer');
  assert.equal(await run(SHEET.replace("sheet.addEventListener('click', function () {", "sheet.addEventListener('xclick', function () {")), 'compact', 'without the fix the state is stuck on compact');
});
test('CONTRACT: the sheet hides the drawer\'s NOW PLAYING prev/next copy so the bar pair is the only one', () => {
  assert.match(SHEET, /#kr-drawer \.kr-npnav\{display:none!important;\}/);
});

// ── real Chrome, app mode, 390 + 1280
const ONE = '(' + (() => {
  const q = (x) => document.querySelector(x), b = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
  const s = q('#kil-rsheet'), nav = q('#kil-bnav');
  return { has: !!s, state: s && s.dataset.state, clip: b(q('#kil-rsheet-clip')), sheet: b(s), handle: b(q('#rs-handle')), play: b(q('#radioPlay')), prev: b(q('#kr-prev')), next: b(q('#kr-next')), mute: b(q('#kr-mute')), vis: !s ? null : (() => { const c = q('#kil-rsheet-clip').getBoundingClientRect(), seen = (id) => { const e = document.getElementById(id); if (!e) return 0; const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0 && r.top < c.bottom - 1 && r.bottom > c.top + 1 && r.bottom <= c.bottom + 1 && r.top >= 0 ? 1 : 0; }; return { prev: seen('kr-prev') + seen('kr-np-prev'), next: seen('kr-next') + seen('kr-np-next') }; })(),
    tiles: [...document.querySelectorAll('#kr-drawer .kr-st')].map(b), nav: b(nav), navShown: !!nav && getComputedStyle(nav).display !== 'none', vh: innerHeight, vw: innerWidth, scrollW: document.documentElement.scrollWidth,
    bar: b(q('#kil-radio')), barDisp: q('#kil-radio') && getComputedStyle(q('#kil-radio')).display, barParent: q('#kil-radio') && q('#kil-radio').parentNode.id, playParent: q('#radioPlay') && q('#radioPlay').parentNode.id,
    plays: document.querySelectorAll('#radioPlay').length, bars: document.querySelectorAll('#kil-radio').length, frames: document.querySelectorAll('#kil-sc').length, sec: b(q('#radioListen')), chats: b(q('#chats')), btn: b(q('#radioPlay')) };
}).toString() + ')()';
const appHtml = CREATE.replace(/<html /, '<html class="kil-native" ');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const DRAG = (y0, dy, ms) => `(async()=>{const g=document.getElementById('rs-grab');const ev=(t,y)=>{const e=new MouseEvent(t,{bubbles:true,cancelable:true,clientY:y,clientX:120,button:0});Object.defineProperty(e,'pointerId',{value:7});return e};g.dispatchEvent(ev('pointerdown',${y0}));await new Promise(r=>setTimeout(r,${ms}));g.dispatchEvent(ev('pointermove',${y0 + dy}));g.dispatchEvent(ev('pointerup',${y0 + dy}));await new Promise(r=>setTimeout(r,450));return document.getElementById('kil-rsheet').dataset.state})()`;
for (const [W, H] of [[390, 844], [1280, 800]]) {
  test(`CHROME ${W}x${H} app mode: sheet at peek above the bottom nav, 44px targets, one bar + one play button, no horizontal scroll; full shows the tiles; drag snaps`, { skip: SKIP }, async () => {
    const out = await measure('/create/', W, async ({ evaluate }) => {
      const peek = await evaluate(ONE);
      const snaps = [];
      snaps.push(await evaluate(DRAG(Math.round(peek.sheet.y + 20), -260, 1500)));        // slow drag up -> full
      const full = await evaluate(ONE);
      snaps.push(await evaluate(DRAG(Math.round(full.sheet.y + 20), Math.round(peek.sheet.y - full.sheet.y) + 30, 2500)));       // slow drag far down from full -> peek (nearest)
      snaps.push(await evaluate(DRAG(Math.round((await evaluate(ONE)).sheet.y + 20), 300, 2500)));   // swipe down from peek -> closed
      const closed = await evaluate(ONE);
      await evaluate(`document.getElementById('rs-handle').click()`); await wait(450);
      return { peek, full, closed, snaps, reopened: (await evaluate(ONE)).state };
    }, { overlays: { '/create/index.html': appHtml }, height: H, settleMs: 1800 });
    const { peek, full, closed, snaps } = out;
    assert.equal(peek.has, true); assert.equal(peek.state, 'peek'); assert.equal(peek.bars, 1); assert.equal(peek.plays, 1); assert.equal(peek.barParent, 'rs-peek'); assert.equal(peek.playParent, 'rs-peek');
    assert.ok(peek.scrollW <= peek.vw + 1, 'no horizontal scroll');
    for (const k of ['handle', 'play', 'prev', 'next', 'mute']) assert.ok(peek[k].w >= 44 - 0.5 && peek[k].h >= 44 - 0.5, `${k} is a >=44px target (${Math.round(peek[k].w)}x${Math.round(peek[k].h)})`);
    assert.ok(peek.clip.b <= (peek.navShown ? peek.nav.y : peek.vh) + 1, 'the sheet area ends at the bottom nav (never covers it)');
    assert.ok(peek.sheet.y > peek.vh * 0.4, 'peek is a low bar, not the whole screen'); { const vis = peek.clip.b - peek.sheet.y; assert.ok(vis >= 100 && vis <= 140, 'peek shows handle + one control row, got ' + Math.round(vis)); }
    assert.equal(snaps[0], 'full'); assert.equal(full.state, 'full'); assert.ok(full.sheet.y < peek.sheet.y - 100);
    assert.ok(full.tiles.length >= 1, 'station tiles are drawn in full'); for (const t of full.tiles) assert.ok(t.h >= 44 - 0.5 && t.w >= 44 - 0.5, 'tile target');
    assert.deepEqual(peek.vis, { prev: 1, next: 1 }, 'peek: exactly one visible prev-track and one next-track'); assert.deepEqual(full.vis, { prev: 1, next: 1 }, 'full: exactly one visible prev-track and one next-track (the drawer\'s NOW PLAYING pair is hidden)');
    assert.ok(full.sheet.y >= 0 && Math.round(full.sheet.b) === Math.round(full.clip.b), 'full is fully on screen, resting on the nav');
    assert.equal(snaps[1], 'peek'); assert.equal(snaps[2], 'closed'); assert.equal(closed.state, 'closed'); assert.ok(Math.round(closed.sheet.y + 44) >= Math.round(closed.clip.b) - 1, 'closed leaves only the 44px handle');
    assert.deepEqual(closed.vis, { prev: 0, next: 0 }, 'closed: only the handle shows, so none (never more than one)');
    assert.equal(out.reopened, 'peek', 'tapping the handle reopens');
  });
}
test('CHROME NEGATIVE CONTROL: the WEBSITE page (no html.kil-native) at desktop width is unchanged vs main (no sheet); at phone width it has the sheet but the hero Play stays; the bar and play button stay where they were, same layout numbers', { skip: SKIP }, async () => {
  const mainHtml = cp.execSync('git show origin/main:create/index.html', { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }), mainBar = cp.execSync('git show origin/main:assets/js/keepitil-radio.js', { cwd: ROOT, encoding: 'latin1', maxBuffer: 1 << 26 });
  for (const [W, H] of [[390, 844], [1280, 800]]) {
    const now = await measure('/create/', W, ONE, { height: H, settleMs: 1800 });
    const main = await measure('/create/', W, ONE, { height: H, settleMs: 1800, overlays: { '/create/index.html': mainHtml, '/assets/js/keepitil-radio.js': mainBar } });
    // AMENDED 12-30 (Joe via KODE: the phone website gets the same radio controls as desktop): at phone width the website now gets the sheet too; the page KEEPS its own big Play button (the sheet
    // only mirrors it). A desktop-width browser is still byte-for-byte what it was on main.
    assert.equal(now.playParent, main.playParent, W + ': the hero Play button never moves on the website');
    if (W <= 860) { assert.equal(now.has, true, 'phone website: the sheet is there'); continue; }
    assert.equal(now.has, false, 'no sheet on a desktop-width browser'); assert.equal(now.barParent, main.barParent);
    assert.equal(now.barDisp, main.barDisp, W + ': the bar shows/hides exactly as on main');
    for (const k of ['sec', 'chats', 'btn', 'bar']) assert.deepEqual(now[k], main[k], `${W}px ${k} geometry is identical to main`);
  }
});
test('CHROME NEGATIVE CONTROL: without the hide rule the full sheet shows TWO prev and TWO next track buttons (so the count test can fail)', { skip: SKIP }, async () => {
  const broken = SHEET.replace('#kr-drawer .kr-npnav{display:none!important;}', '#kr-drawer .kr-npnav{}');
  assert.notEqual(broken, SHEET);
  const out = await measure('/create/', 390, async ({ evaluate }) => { await evaluate(`document.getElementById('rs-handle').click()`); await wait(500); return evaluate(ONE); }, { overlays: { '/create/index.html': appHtml, '/assets/js/pages/radio-sheet.js': broken }, height: 844, settleMs: 1800 });
  assert.deepEqual(out.vis, { prev: 2, next: 2 });
});

// ── STATIONS row = NOW PLAYING row (Joe 12-30): no arrows, full width, swiped left / right
const ROW = `(async()=>{document.getElementById('rs-handle').click();await new Promise(r=>setTimeout(r,500));
  const q=(x)=>document.querySelector(x), strip=q('#kr-stations-d'), sc=q('#kr-stations-scroll'), tr=q('#kr-tracks-scroll');
  const card=()=>{const c=document.createElement('button');c.className='kr-st';c.innerHTML='<span class="kr-st-noart"></span><span>X</span>';return c;};
  strip.innerHTML='';for(let i=0;i<6;i++)strip.appendChild(card());strip.children[4].classList.add('on');
  const arrows=[...document.querySelectorAll('#kr-drawer .kr-railbtn')].filter(e=>e.getBoundingClientRect().width>0).length;
  const a=sc.getBoundingClientRect(), t=tr.getBoundingClientRect(), left0=sc.scrollLeft;
  window.__kilRadioSheet.set('peek');strip.children[0].classList.remove('on');[...strip.children].forEach((c,i)=>c.classList.toggle('on',i===4));
  const set=window.KIL_SET_RADIO_UI;window.KIL_SET_RADIO_UI=()=>{};window.__kilRadioSheet.set('full');window.KIL_SET_RADIO_UI=set;
  const o=strip.children[4].getBoundingClientRect(), off=Math.abs((o.left+o.width/2)-(a.left+a.width/2)), max=sc.scrollWidth-sc.clientWidth;
  sc.scrollLeft=0;window.dispatchEvent(new Event('resize'));await new Promise(r=>setTimeout(r,100));
  return {arrows,row:[Math.round(a.left),Math.round(a.right)],tracks:[Math.round(t.left),Math.round(t.right)],overflowX:getComputedStyle(sc).overflowX,max,off,afterResize:sc.scrollLeft,pageW:document.documentElement.scrollWidth,vw:innerWidth};})()`;
for (const app of [true, false]) {
  test(`CHROME 390 ${app ? 'app' : 'phone website'}: STATIONS has no arrows, spans the same width as NOW PLAYING, scrolls sideways, and opens on the current station`, { skip: SKIP }, async () => {
    const out = await measure('/create/', 390, ({ evaluate }) => evaluate(ROW), { overlays: app ? { '/create/index.html': appHtml } : {}, height: 844, settleMs: 1800 });
    assert.equal(out.arrows, 0, 'no station arrows'); assert.deepEqual(out.row, out.tracks, 'same left and right edge as the track row');
    assert.equal(out.overflowX, 'auto'); assert.ok(out.max > 100, 'there is something to swipe to: ' + out.max);
    assert.ok(out.off < 2, 'the current station is centred on open, off by ' + out.off); assert.equal(out.afterResize, 0, 'a relayout never pulls the row back');
    assert.ok(out.pageW <= out.vw + 1, 'the page itself does not scroll sideways');
  });
}
test('CHROME NEGATIVE CONTROL: without the hide rule the station arrows come back (so the test can fail)', { skip: SKIP }, async () => {
  const broken = SHEET.replace("#kr-drawer .kr-railbtn{display:none!important;}", '#kr-drawer .kr-railbtn{}'); assert.notEqual(broken, SHEET);
  const out = await measure('/create/', 390, ({ evaluate }) => evaluate(ROW), { overlays: { '/create/index.html': appHtml, '/assets/js/pages/radio-sheet.js': broken }, height: 844, settleMs: 1800 });
  assert.equal(out.arrows, 2);
});
