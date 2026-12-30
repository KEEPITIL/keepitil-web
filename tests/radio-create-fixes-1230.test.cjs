'use strict';
// 12-30 /create + radio fixes from the audit (D1-D5, D7-D12). Controls compare against FROZEN copies of the previous files (tests/fixtures/*.before-1230.js, and the 6fbeb30f commit for keepitil-radio.js).
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), test = require('node:test');
const { JSDOM } = require('jsdom');
const { SKIP, measure } = require('./helpers/chrome-measure.cjs');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGE = R('assets/js/pages/radio-page.js'), OLD_PAGE = R('tests/fixtures/radio-page.before-1230.js');
const SHEET = R('assets/js/pages/radio-sheet.js'), OLD_SHEET = R('tests/fixtures/radio-sheet.before-1230.js');
const RADIO = R('assets/js/keepitil-radio.js');
const OLD_RADIO = R('tests/fixtures/keepitil-radio.before-1230.js');   // frozen copy of the 6fbeb30f radio (no git calls: CI checks out shallow)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function playPage(src) {
  const dom = new JSDOM('<body><button id="radioPlay" aria-pressed="false" aria-label="Play KEEPITIL Radio"><svg></svg></button><p id="radioNow" role="status">Press play to listen</p><a id="chatsOpen"></a><a id="createEventBtn"></a></body>', { runScripts: 'outside-only', url: 'https://keepitil.com/create/' });
  const w = dom.window, calls = []; w.__kilRadioToggle = (f) => { calls.push(f || 'toggle'); return true; };
  const fails = []; w.document.addEventListener('kil-radio-fail', (e) => fails.push(e.detail.message));
  w.eval(src); return { w, d: w.document, calls, fails, btn: w.document.getElementById('radioPlay'), now: w.document.getElementById('radioNow') };
}
const fast = (src) => src.replace('BUSY_MS = 15000', 'BUSY_MS = 40');

test('D3/D12: the limit is 15 s; pressing Play answers at once (spinner attribute + "Tuning in…"), and PLAY clears it', async () => {
  assert.match(PAGE, /BUSY_MS = 15000/);
  const { w, btn, now } = playPage(fast(PAGE)); btn.click();
  assert.equal(btn.getAttribute('data-busy'), '1'); assert.equal(btn.getAttribute('aria-busy'), 'true'); assert.equal(now.textContent, 'Tuning in…');
  w.document.dispatchEvent(new w.CustomEvent('kil-radio-play', { detail: { playing: true } }));
  assert.equal(btn.hasAttribute('data-busy'), false); assert.equal(btn.getAttribute('aria-pressed'), 'true');
  await sleep(80); assert.equal(btn.getAttribute('aria-pressed'), 'true', 'the timer was cancelled by PLAY: no false failure');
});
test('D12: no PLAY within the limit -> idle button, "could not start" + a Try again button, kil-radio-fail fired; Try again presses play again', async () => {
  const { btn, now, calls, fails } = playPage(fast(PAGE)); btn.click(); await sleep(90);
  assert.equal(btn.hasAttribute('data-busy'), false); assert.equal(btn.getAttribute('aria-pressed'), 'false');
  assert.match(now.textContent, /could not start/i); const retry = now.querySelector('button.rp-retry'); assert.ok(retry, 'Try again button');
  assert.equal(fails.length, 1);
  retry.click(); assert.equal(btn.getAttribute('data-busy'), '1'); assert.deepEqual(calls.slice(-1), ['play'], 'retry asks the radio to PLAY (never pause)');
});
test('D12 NEGATIVE CONTROL: the previous page script stays on "Tuning in…" forever (no limit, no retry)', async () => {
  const { btn, now } = playPage(OLD_PAGE); btn.click(); await sleep(90);
  assert.equal(now.textContent, 'Tuning in…'); assert.equal(now.querySelector('button'), null); assert.equal(btn.hasAttribute('data-busy'), false, 'and no busy mark either');
});
test('D1: the radio switching station (kil-radio-busy) puts the button in busy state with "Loading…"; the new PLAY clears it', () => {
  const { w, btn, now } = playPage(PAGE);
  w.document.dispatchEvent(new w.CustomEvent('kil-radio-busy', { detail: { message: 'Loading EDM…' } }));
  assert.equal(btn.getAttribute('data-busy'), '1'); assert.equal(now.textContent, 'Loading EDM…');
  w.document.dispatchEvent(new w.CustomEvent('kil-radio-play', { detail: { playing: true } })); assert.equal(btn.hasAttribute('data-busy'), false);
});

// ── keepitil-radio.js (source pins; the widget cannot be driven in CI) ──
test('D1/D2: no station name posing as a song title, no false Live now, stubs are "Loading…" tiles, station switch clears the old queue + tells the button (source pins)', () => {
  assert.match(RADIO, /nowEl\.textContent = t \|\| 'Loading\\u2026'/, 'current title is never the station name');
  assert.doesNotMatch(RADIO, /nowEl\.textContent = t \|\| here/);
  assert.match(RADIO, /k===i && known && playing \? '<span class="kr-tcnow">/, 'Live now only for a titled, playing track');
  assert.match(RADIO, /known \? String\(sn\.title\) : 'Loading\\u2026'/);
  assert.match(RADIO, /function kilStubRetry\(now\)/); assert.match(RADIO, /\+\+kilStubTries > 10/, 'bounded');
  assert.match(RADIO, /KIL_NOW = null; kilStubTries = 0;/); assert.match(RADIO, /new CustomEvent\('kil-radio-busy'/);
  assert.match(RADIO, /!isStation && !sound\.title/, 'a stub is not painted as a neighbour card');
});
test('D1/D2 NEGATIVE CONTROL: the 6fbeb30f radio has none of that (station name as title, Live now on every current card, station switch leaves the stale queue)', () => {
  assert.match(OLD_RADIO, /nowEl\.textContent = t \|\| here/); assert.doesNotMatch(OLD_RADIO, /kil-radio-busy/); assert.doesNotMatch(OLD_RADIO, /kilStubRetry/);
  assert.match(OLD_RADIO, /k===i \? '<span class="kr-tcnow">/);
});
test('D7: artwork is the widget\'s own PER-TRACK artwork_url (largest crop), for the bar, the neighbour cards and the queue; a shared cover is the source data, not a fallback', () => {
  assert.match(RADIO, /function kilArt\(sound\)\{\s*var u = sound && sound\.artwork_url;/);
  assert.match(RADIO, /var art=kilArt\(sn\), known=/); assert.match(RADIO, /var art = isStation \? \(sound\.art \|\| ''\) : kilArt\(sound\);/); assert.match(RADIO, /var ca=kilArt\(cur\);/);
});
test('D10: the same station image is not re-requested (krSetThumb skips an unchanged src)', () => {
  assert.match(RADIO, /if\(img\.getAttribute\('src'\)===t\) return;/); assert.doesNotMatch(OLD_RADIO, /getAttribute\('src'\)===t\) return/);
});

// ── the sheet: phone website + closed mini state ──
function sheetPage({ native, phone, src = SHEET }) {
  const html = '<html' + (native ? ' class="kil-native"' : '') + '><body><div id="kil-bnav"></div><button id="radioPlay" aria-pressed="false" aria-label="Play KEEPITIL Radio"><svg></svg></button><p id="radioNow"></p>' +
    '<div id="kil-radio"><button id="kr-prev"></button><div id="kr-tk-cur"></div><button id="kr-next"></button></div></body></html>';
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://keepitil.com/create/' }), w = dom.window;
  Object.defineProperty(w, 'innerHeight', { value: 800, configurable: true }); w.matchMedia = (q) => ({ matches: !!phone && /max-width:860px/.test(q), addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  w.KIL_SET_RADIO_UI = () => {}; w.eval(src); if (!w.document.getElementById('kil-rsheet')) w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return { w, d: w.document };
}
test('D5: the phone WEBSITE gets the sheet; the hero Play stays on the page and a mirror button inside the sheet presses it; a desktop-width browser gets nothing', () => {
  const ph = sheetPage({ phone: true }); assert.ok(ph.d.getElementById('kil-rsheet'), 'sheet on phone web');
  const hero = ph.d.getElementById('radioPlay'), mirror = ph.d.getElementById('rs-play'); assert.ok(mirror); assert.equal(hero.closest('#kil-rsheet'), null, 'hero Play did not move');
  let clicked = 0; hero.addEventListener('click', () => clicked++); mirror.click(); assert.equal(clicked, 1, 'mirror presses the real button');
  hero.setAttribute('aria-pressed', 'true'); hero.setAttribute('data-busy', '1');
  return new Promise((r) => setTimeout(r, 20)).then(() => { assert.equal(mirror.getAttribute('aria-pressed'), 'true'); assert.equal(mirror.getAttribute('data-busy'), '1', 'mirror follows the real button'); });
});
test('D5: desktop-width website: no sheet', () => { assert.equal(sheetPage({ phone: false }).d.getElementById('kil-rsheet'), null); });
test('D5 NEGATIVE CONTROL: the previous sheet is app-only (phone web gets nothing)', () => { assert.equal(sheetPage({ phone: true, src: OLD_SHEET }).d.getElementById('kil-rsheet'), null); });
test('D4: the closed strip carries a title and a real play/pause button that follow the radio events, show the busy state and press the radio', async () => {
  const { w, d } = sheetPage({ native: true }); const t = d.getElementById('rs-mini-t'), b = d.getElementById('rs-mini-btn'), s = d.getElementById('kil-rsheet'); assert.ok(b && t);
  assert.equal(b.getAttribute('aria-label'), 'Play KEEPITIL Radio'); assert.equal(s.dataset.playing, '0');
  d.dispatchEvent(new w.CustomEvent('kil-radio-state', { detail: { current: 'Op Check' } })); assert.equal(t.textContent, 'Op Check');
  d.dispatchEvent(new w.CustomEvent('kil-radio-play', { detail: { playing: true } })); assert.equal(s.dataset.playing, '1'); assert.equal(b.getAttribute('aria-label'), 'Pause KEEPITIL Radio');
  d.dispatchEvent(new w.CustomEvent('kil-radio-busy', { detail: {} })); assert.equal(t.textContent, 'Loading…');
  d.dispatchEvent(new w.CustomEvent('kil-radio-fail', { detail: { message: 'Could not start. Tap play to try again.' } })); assert.match(t.textContent, /Could not start/); assert.equal(s.dataset.playing, '0');
  const hero = d.getElementById('radioPlay'); hero.setAttribute('data-busy', '1'); await sleep(20);
  assert.equal(s.dataset.busy, '1'); assert.equal(t.textContent, 'Tuning in…'); assert.equal(b.getAttribute('aria-busy'), 'true');
  hero.removeAttribute('data-busy'); await sleep(20); assert.equal(s.dataset.busy, '0');
  let n = 0; hero.addEventListener('click', () => n++); b.click(); assert.equal(n, 1);
  assert.match(SHEET, /\[data-state="closed"\] \.rs-mini\{display:flex;\}/);
});
test('D4 NEGATIVE CONTROL: the previous sheet has no closed-strip state', () => { assert.equal(sheetPage({ native: true, src: OLD_SHEET }).d.getElementById('rs-mini-btn'), null); });
test('D4: persistence across in-app navigation is NOT attempted (a navigation replaces the document that holds the player; the website\'s Stage keeps one only by framing pages, and login/auth pages are top-level by design)', () => {
  assert.match(RADIO, /TOP_ONLY = \/\^\\\/\(games\\\/\|radio-tuner\\\/\?\|apply\\\/\?\$/, 'login (/apply) stays a top-level page, so the player cannot survive that hop');
});

// ── D8 login context ──
function loginPage(search) {
  const dom = new JSDOM('<body><div class="login-sub">Log in to your account</div></body>', { runScripts: 'outside-only', url: 'https://keepitil.com/apply' + search }), w = dom.window;
  const src = R('assets/js/pages/apply-main.js'), fn = /function kilNext\(\)\{[\s\S]*?\n\}/.exec(src)[0], tail = src.slice(src.indexOf('/* Arriving from "Create an event"'));
  let lit = null; w.__kilBnavActive = (p) => { lit = p; }; w.eval(fn + '\n' + tail); return { sub: w.document.querySelector('.login-sub').textContent, lit: () => lit };
}
test('D8: login from "Create an event" says why and lights the CREATE tab; a plain login is unchanged', async () => {
  const a = loginPage('?next=%2Fcreate-event'); assert.equal(a.sub, 'Log in or create a free account to create an event'); await sleep(30); assert.equal(a.lit(), '/create/');
  const b = loginPage(''); assert.equal(b.sub, 'Log in to your account'); await sleep(30); assert.equal(b.lit(), null);
  assert.equal(loginPage('?next=%2Fprofile').sub, 'Log in to your account');
  assert.equal(loginPage('?next=%2F%2Fevil.example').sub, 'Log in to your account', 'unsafe next is ignored (kilNext)');
});

// ── D9 / D11 ──
test('D9: phone footer social icons and Install are >= 44px (rule placed AFTER the 24px floor); Create page links are 44px; pins', () => {
  assert.match(R('keepitil-shell.js').replace(/'\s*\+\s*'/g, '').replace(/\s+/g, ' '), /@media\(max-width:860px\)\{#v3-footer \.v3-foot-social a\{min-height:44px\}#v3-footer \.v3-foot-legal button\.kil-install-link\{min-width:44px\}\}/);
  for (const f of ['create/index.html', 'radio/index.html']) assert.match(R(f), /\.rp \.rp-lead a\{display:inline-block;min-height:44px;line-height:44px;margin:-10px 0/);
});
test('D9 (real Chrome, 390): no footer social icon or page link under 44px tall', { skip: SKIP }, async () => {
  const out = await measure('/create/', 390, `(()=>{const q=s=>[...document.querySelectorAll(s)].map(e=>Math.round(e.getBoundingClientRect().height));return {social:q('#v3-footer .v3-foot-social a'),links:q('#createHub .rp-lead a')}})()`, { settleMs: 1800 });
  assert.ok(out.social.length >= 5 && out.social.every((h) => h >= 44), JSON.stringify(out)); assert.ok(out.links.length === 2 && out.links.every((h) => h >= 44), JSON.stringify(out));
});
test('D11: both pages carry mobile-web-app-capable (the apple-only meta is deprecated); the social script reuses the shell\'s ONE Supabase client', () => {
  for (const f of ['create/index.html', 'radio/index.html']) assert.match(R(f), /<meta name="mobile-web-app-capable" content="yes"\/>/);
  assert.match(R('assets/js/keepitil-social.js'), /window\.__kilShellSB \|\| \(window\.__kilShellSB = window\.supabase\.createClient/);
});
