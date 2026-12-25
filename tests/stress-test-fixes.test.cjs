'use strict';
// Run: node --test tests/stress-test-fixes.test.cjs
// Muse's 12-13 stress test (logged out, keepitil.com): Discover cards that open nothing, the event page's tickets action, Culture tabs vanishing on auto-scroll,
// legacy /v31 links in feed articles, and the /create radio play button doing nothing logged out / on a phone. Each is checked at 390 (phone) and 1280 (desktop).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const WIDTHS = [390, 1280];

test('Discover: the title, DETAILS and Event Details are real links to the event page on EVERY card (3rd-party too)', () => {
  const h = read('index.html');
  assert.match(h, /<div class="evx-title"><a class="evx-link"[^;]*href="'\+epage\+'">'\+h\(e\.title\)\+'<\/a><\/div>/);
  assert.match(h, /<a class="evx-cta evx-link"[^;]*href="'\+epage\+'"[^;]*>Details<\/a>/);
  assert.doesNotMatch(h, /<span class="evx-cta">Details<\/span>/, 'DETAILS is no longer an inert span');
  assert.match(h, /\+\('<a class="evx-act evx-act-page"/, 'Event Details is not limited to e.keepitil');
  assert.match(h, /closest\('#evx \.evx-link'\)\)\{ return; \}/, 'the card click handler lets the browser follow the links');
});

test('Event page: ONE tickets action up in the hero card; a 3rd-party listing names the seller and carries the leaving notice; no RSVP on a listing', () => {
  const j = read('assets/js/event-page.js');
  assert.match(j, /Get tickets on '\+esc\(_eh\)/);
  assert.match(j, /id="ev-leaving"[^>]*>Opens '\+esc\(_eh\)\+' in a new tab: you are leaving KEEPITIL/);
  assert.match(j, /_vn\.parentNode\.insertBefore\(_cx, _vn\.nextSibling\)/, 'the action sits right under date + place');
  assert.match(j, /_cx\.style\.display = c \? '' : 'none'/, 'the inline display:none no longer hides the action');
  assert.match(j, /!ev\.cancelled && !ev\.is_external\) window\.KilRsvp\.mount/, 'a 3rd-party listing has no free RSVP');
  assert.match(j, /ev\.ticket=''; ev\.vip=\(x\.vip===true\);\n\s*if\(ev\.is_external\)\{ try\{ var _su=new window\.URL\(x\.source_url\)/, 'the ticket action comes from the record only (Echo 2026-12-25), never the URL');
  assert.match(j, /\[ev\.venue, ev\.city, ev\.state\]/, 'venue + city + state are shown');
  assert.match(read('event.html'), /\.ev-leaving\{/);
});

/* /create play button (Joe 12-13): logged out, at 390 and 1280, the click must mount the radio's player and PLAY it, whether or not the shell bar is on screen
   (it never is on a phone). The old "Open the player" clicked the bar's drawer button and did nothing there. */
function radioDom(width, barVisible) {
  const dom = new JSDOM('<!doctype html><body><button id="radioPlay" aria-pressed="false" aria-label="Play KEEPITIL Radio"></button><p id="radioNow"></p>' +
    (barVisible ? '<div id="kil-radio"></div>' : '<div id="kil-radio" style="display:none"></div>') + '</body>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.innerWidth = width;
  const calls = { mount: 0, play: 0, pause: 0 };
  let paused = true; const handlers = {};
  w.__kilMountRadio = () => { calls.mount++; const f = w.document.createElement('iframe'); f.id = 'kil-sc'; w.document.body.appendChild(f); };
  w.SC = { Widget: () => ({
    bind: (ev, fn) => { handlers[ev] = fn; },
    isPaused: (cb) => cb(paused),
    play: () => { calls.play++; paused = false; handlers.play && handlers.play(); },
    pause: () => { calls.pause++; paused = true; handlers.pause && handlers.pause(); },
    setVolume() {},
    getCurrentSound: (cb) => cb({ title: 'Song A', user: { username: 'KEEPITIL' } }),
  }) };
  w.SC.Widget.Events = { PLAY: 'play', PAUSE: 'pause' };
  w.eval(read('assets/js/pages/radio-page.js'));
  return { w, calls };
}

for (const width of WIDTHS) {
  test('/create play button at ' + width + 'px, logged out: mounts the player and plays; a second press pauses', async () => {
    const { w, calls } = radioDom(width, width >= 861);
    const btn = w.document.getElementById('radioPlay');
    btn.dispatchEvent(new w.Event('click'));
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(calls.mount, 1, 'the click mounts the radio player even when no bar is visible');
    assert.equal(calls.play, 1, 'and starts it');
    assert.equal(btn.getAttribute('aria-pressed'), 'true');
    assert.match(w.document.getElementById('radioNow').textContent, /Now playing: Song A/);
    btn.dispatchEvent(new w.Event('click'));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(calls.pause, 1);
    assert.equal(btn.getAttribute('aria-pressed'), 'false');
  });
}

for (const width of WIDTHS) {
  test('Culture tabs at ' + width + 'px: the page moving itself never hides them; a person scrolling forward does', async () => {
    const dom = new JSDOM('<!doctype html><body><div id="culTypeBar"><button class="on">Videos</button></div></body>', { runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    w.matchMedia = (q) => ({ matches: width <= 860 && /max-width:860px/.test(q), addEventListener() {}, removeEventListener() {} });
    let y = 0; Object.defineProperty(w, 'pageYOffset', { get: () => y });
    w.KilActions = { allow() {} };
    const src = read('assets/js/pages/culture-feed-removed.js');
    // run only the tab controller IIFE (the rest of the file needs the whole Culture page)
    const start = src.indexOf('(function(){\n  var HIDE_MS');
    assert.ok(start > 0, 'controller found');
    const end = src.indexOf('\n})();', start) + 6;
    w.eval(src.slice(start, end));
    await new Promise((r) => setTimeout(r, 30));   // DOMContentLoaded
    const onScreen = () => w.document.body.classList.contains('cul-fbar');
    if (width > 860) { assert.equal(onScreen(), false, 'desktop keeps its own in-flow bar'); return; }
    assert.equal(onScreen(), true, 'tabs are on screen when the feed lands');
    y = 800; w.dispatchEvent(new w.Event('scroll'));        // auto-scroll to the player: no input before it
    assert.equal(onScreen(), true, 'auto-scroll leaves the tabs alone');
    w.dispatchEvent(new w.Event('touchmove')); y = 1700; w.dispatchEvent(new w.Event('scroll'));   // a swipe forward
    assert.equal(onScreen(), false, 'a deliberate scroll forward tucks them away');
  });
}

test('Culture feed articles: legacy /v31/event.html links are rewritten to the live /event page', () => {
  const dom = new JSDOM('<!doctype html><body><div id="t"><p><a href="/v31/event.html?e=abc">Get tickets</a> <a href="https://keepitil.com/v31/event.html?e=xyz">x</a> <a href="/article/foo/">ok</a></p></div></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  const src = read('assets/js/pages/culture-article.js');
  const a = src.indexOf('function fixLegacyLinks'); const b = src.indexOf('window.KIL_FIX_LEGACY_EVENT_LINKS');
  assert.ok(a > 0 && b > a);
  w.eval(src.slice(a, b));
  w.fixLegacyLinks(w.document.getElementById('t'));
  const hs = [...w.document.querySelectorAll('a')].map((x) => x.getAttribute('href'));
  assert.deepEqual(hs, ['/event?e=abc', '/event?e=xyz', '/article/foo/']);
});
