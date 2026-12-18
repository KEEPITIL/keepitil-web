'use strict';
// Joe 12-13 (Create page brief, via KODE/Muse): /create has exactly THREE sections, in this order, and nothing else:
//   1. RADIO  (full header, big play button, plays logged out)   2. CHATS   3. CREATE AN EVENT (needs sign-in; browsing does not)
// /radio serves the same page. No floating AI bubble. No new endpoint, no new spend.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const { SKIP, measure } = require('./helpers/chrome-measure.cjs');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CREATE = read('create/index.html');
const RADIO = read('radio/index.html');
const JS = read('assets/js/pages/radio-page.js');
const markup = (h) => h.replace(/<!--[\s\S]*?-->/g, '');
const MAIN = /<main[^>]*>([\s\S]*?)<\/main>/.exec(markup(CREATE))[1];
const sections = [...MAIN.matchAll(/<section\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);

test('/radio serves the byte-identical page as /create (so /radio is not a 404)', () => {
  assert.equal(RADIO, CREATE);
  assert.match(RADIO, /<link rel="canonical" href="https:\/\/keepitil\.com\/create\/"\/>/);
});

test('ORDER: exactly three sections, RADIO then CHATS then CREATE AN EVENT, and nothing else in the page body', () => {
  assert.deepEqual(sections, ['radioListen', 'chats', 'createHub']);
  assert.equal((MAIN.match(/<section\b/g) || []).length, 3, 'no fourth section');
  assert.equal((MAIN.match(/<h1\b/g) || []).length, 1);
  const heads = [...MAIN.matchAll(/<h[12][^>]*>([^<]+)<\/h[12]>/g)].map((m) => m[1]);
  assert.deepEqual(heads, ['KEEPITIL RADIO', 'CHATS', 'CREATE AN EVENT']);
  assert.doesNotMatch(MAIN, /playlist|Ask KEEPITIL|radioAsk|Add a listing|Manage your events/i, 'the old playlist / ask / extra-door sections are gone');
});

test('RADIO: one big play button (>= 96px) with an accessible name, in the first section', () => {
  const first = /<section[^>]*id="radioListen"[\s\S]*?<\/section>/.exec(MAIN)[0];
  assert.match(first, /<button type="button" class="rp-play" id="radioPlay"[^>]*aria-label="Play KEEPITIL Radio"/);
  const size = /\.rp-play\{[^}]*width:(\d+)px;height:(\d+)px/.exec(CREATE);
  assert.ok(size && +size[1] >= 96 && +size[2] >= 96, 'play button is at least 96px');
});

test('CHATS is a real section with one clear button; signed out it goes to sign-in and back to the chats', () => {
  const s = /<section[^>]*id="chats"[\s\S]*?<\/section>/.exec(MAIN)[0];
  assert.match(s, /<h2 id="chatsTitle">CHATS<\/h2>/);
  assert.match(s, /id="chatsOpen" href="\/apply\?next=%2Fprofile%3Ftab%3Dchat"/);
  assert.ok(fs.existsSync(path.join(ROOT, 'profile.html')) || fs.existsSync(path.join(ROOT, 'profile/index.html')), 'the chats page exists');
});

test('CREATE AN EVENT: one card, one button; signed out the button goes to sign-in and then back to /create-event', () => {
  const s = /<section[^>]*id="createHub"[\s\S]*?<\/section>/.exec(MAIN)[0];
  assert.equal((s.match(/<a\b[^>]*class="rp-btn/g) || []).length, 1, 'exactly one button (the plain /pricing/ text link is not a button)');
  assert.match(s, /id="createEventBtn" href="\/apply\?next=%2Fcreate-event"/);
  assert.match(read('create-event.html'), /href="\/apply\?next=%2Fcreate-event"/, 'the wizard accepts the return trip');
});

test('NO floating AI chat bubble: the assistant script is not loaded on this page', () => {
  assert.doesNotMatch(CREATE, /keepitil-ai\.js|kilo-btn/);
  assert.doesNotMatch(CREATE, /keepitil-playlist-submit\.js/);
  assert.match(CREATE, /<script src="\/assets\/js\/pages\/radio-page\.js\?v=h[0-9a-f]{8}"><\/script>/);
});

test('Creator Rewards and the old counter row are not on the page', () => {
  assert.doesNotMatch(CREATE, /creator rewards/i);
  assert.doesNotMatch(CREATE, /\d+ CREATORS?\s*·\s*\d+ ENTRIES/i);
});

test('mobile-first spacing: even 16px gaps between sections, 56px tap targets, room for the bottom nav', () => {
  assert.match(CREATE, /\.rp\{[^}]*margin:0 0 16px/);
  assert.match(CREATE, /\.rp-btn\{[^}]*min-height:56px/);
  assert.match(CREATE, /main#createPage\{padding:[^;]*calc\(96px \+ env\(safe-area-inset-bottom/);
});

test('the page script adds no endpoint and never touches the assistant', () => {
  assert.doesNotMatch(JS, /fetch\(|XMLHttpRequest|functions\/v1|api\.anthropic|api\.openai|KIL_CHAT_OPEN|KIL_PLAYLIST_SUBMIT/);
});

test('signed in, the two buttons point at the real pages (profile chats, event wizard); signed out they stay sign-in links', () => {
  const run = (token) => {
    const dom = new JSDOM('<!doctype html><body>' + MAIN + '</body>', { url: 'https://keepitil.com/create/', runScripts: 'outside-only' });
    if (token) dom.window.localStorage.setItem('sb-x-auth-token', JSON.stringify({ access_token: 't' }));
    dom.window.eval(JS);
    const d = dom.window.document;
    return [d.getElementById('chatsOpen').getAttribute('href'), d.getElementById('createEventBtn').getAttribute('href')];
  };
  assert.deepEqual(run(false), ['/apply?next=%2Fprofile%3Ftab%3Dchat', '/apply?next=%2Fcreate-event']);
  assert.deepEqual(run(true), ['/profile?tab=chat', '/create-event']);
});

// Header not clipped: the top of the RADIO heading sits inside the viewport, below the fixed nav on desktop. Real Chrome; skipped without KIL_CHROME (like the other layout tests).
const PROBE = `(() => { const h = document.getElementById('radioListenTitle').getBoundingClientRect();
  const nav = document.querySelector('#v3shell-nav, nav[aria-label="Main"]'); const nb = nav ? nav.getBoundingClientRect() : { bottom: 0 };
  return { top: h.top, bottom: h.bottom, navBottom: nb.height ? nb.bottom : 0, vh: innerHeight, cs: getComputedStyle(document.getElementById('radioListenTitle')).overflow,
    play: document.getElementById('radioPlay').getBoundingClientRect().width, bubble: !!document.getElementById('kilo-btn') }; })()`;
for (const w of [375, 1280]) {
  test('real Chrome at ' + w + ': the KEEPITIL RADIO heading is fully on screen (not under the nav), the play button is big, no bubble', { skip: SKIP, timeout: 120000 }, async () => {
    const r = await measure('/create/', w, PROBE);
    assert.ok(r.top >= 0, 'top of heading inside the viewport: ' + r.top);
    assert.ok(r.top >= r.navBottom - 1, 'heading starts below the nav (' + r.top + ' vs ' + r.navBottom + ')');
    assert.ok(r.bottom <= r.vh);
    assert.ok(r.play >= 96, 'play button width ' + r.play);
    assert.equal(r.bubble, false);
  });
}

test('NEGATIVE CONTROL: the old four-section page (playlist, ask form, three-door hub) fails the order check', () => {
  const old = CREATE.replace('<section class="rp" id="chats"', '<section class="rp" id="radioPlaylist"></section><section class="rp" id="radioAsk"></section><section class="rp" id="chats"');
  const m = /<main[^>]*>([\s\S]*?)<\/main>/.exec(markup(old))[1];
  const s = [...m.matchAll(/<section\b[^>]*\bid="([^"]+)"/g)].map((x) => x[1]);
  assert.notDeepEqual(s, ['radioListen', 'chats', 'createHub']);
});
