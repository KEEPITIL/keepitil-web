// Culture YouTube-app treatment (Joe via KODE 12-22): header (search + bell, pills), Shorts viewer, Videos watch page, inbox, nav reset.
// Run: node --test assets/js/culture-youtube-header.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const B = req('./pages/culture-browse.js'), S = req('./pages/culture-shorts.js'), I = req('./pages/culture-inbox.js');
const HTML = fs.readFileSync(new URL('../../culture/index.html', import.meta.url), 'utf8');
const SRC = (f) => fs.readFileSync(new URL('./pages/' + f, import.meta.url), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('page: header row 1 = "Search KEEPITIL" search + ONE bell; row 2 = pills All | Articles | Shorts | Videos; no big CULTURE title; sections Shorts, Articles, Videos', () => {
  assert.match(HTML, /<input id="cbSearch" type="search" placeholder="Search KEEPITIL"/);
  assert.equal([...HTML.matchAll(/id="cbBell"/g)].length, 1);
  assert.deepEqual([...HTML.matchAll(/class="cb-chip[^"]*"[^>]*data-ch="(\w+)"/g)].map((m) => m[1]), ['all', 'article', 'short', 'video']);
  assert.deepEqual([...HTML.matchAll(/id="(cbSec(?:Article|Video|Short))"/g)].map((m) => m[1]), ['cbSecShort', 'cbSecArticle', 'cbSecVideo']);
  assert.doesNotMatch(HTML, /<header class="hero">/, 'the big title header is gone');
  assert.doesNotMatch(HTML, /<h1 aria-hidden="true">CULTURE<\/h1>/);
  assert.match(HTML, /<h1 class="kil-sr-only">CULTURE/, 'the page keeps a screen-reader h1');
  assert.ok(HTML.indexOf('id="cbSearch"') < HTML.indexOf('class="cb-chips"'), 'search row above the pills');
  assert.match(HTML, /body\.cul-browse \.kiln-wrap\{display:none!important\}/, 'the nav bell is hidden here: one bell');
  ['cbShorts', 'cbInbox', 'cbWatch', 'cbWDescBox', 'cbWRec'].forEach((id) => assert.match(HTML, new RegExp('id="' + id + '"')));
  for (const f of ['culture-browse', 'culture-shorts', 'culture-inbox']) assert.match(HTML, new RegExp('<script src="/assets/js/pages/' + f + '\\.js\\?v=h[0-9a-f]{8}"'));
});

test('search: every word must match title / channel / artist / genre; empty matches all', () => {
  const r = { title: 'Richie Hawtin on techno', creator_name: 'Resident Advisor', genre: 'techno/house' };
  assert.ok(B.matches(r, '')); assert.ok(B.matches(r, 'richie')); assert.ok(B.matches(r, 'RICHIE advisor')); assert.ok(B.matches(r, 'house'));
  assert.ok(!B.matches(r, 'richie jazz')); assert.ok(!B.matches({ title: 'x' }, 'y'));
  assert.ok(B.matches({ title: 'a', artist_name: 'Luna' }, 'luna'));
});

test('recommended: same genre first, then the rest, newest first; never the video itself or a hidden one', () => {
  const mk = (n, genre, d) => ({ id: n, title: n, genre, published_at: d, embed_url: 'https://www.youtube.com/embed/' + n.repeat(11) });
  const list = [mk('a', 'house', '2026-12-01'), mk('b', 'techno', '2026-12-20'), mk('c', 'house', '2026-12-10'), mk('d', 'house', '2026-12-15'), mk('e', 'bass', '2026-12-19')];
  const out = B.recommend(list, list[0], { ccccccccccc: 1 }).map((r) => r.id);
  assert.deepEqual(out, ['d', 'b', 'e'], 'same-genre d first (c hidden), then newest others; a (itself) never');
  assert.deepEqual(B.recommend(list, list[0], {}, 2).map((r) => r.id), ['d', 'c']);
  assert.deepEqual(B.recommend(list, { id: 'zz', genre: null }, {}).map((r) => r.id), ['b', 'e', 'd', 'c', 'a'], 'no genre: newest first');
});

test('shorts helpers: swipe steps clamp at the ends; embed address autoplays, loops, no controls, muted flag', () => {
  assert.equal(S.stepIndex(0, -1, 5), 0); assert.equal(S.stepIndex(4, 1, 5), 4); assert.equal(S.stepIndex(2, 1, 5), 3); assert.equal(S.stepIndex(2, -1, 5), 1);
  assert.equal(S.clampIndex(9, 3), 2); assert.equal(S.clampIndex(NaN, 3), 0); assert.equal(S.clampIndex(1, 0), 0);
  const u = S.embedSrc('abcdefghijk', true, 'https://keepitil.com');
  assert.match(u, /^https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefghijk\?/); assert.match(u, /autoplay=1/); assert.match(u, /loop=1&playlist=abcdefghijk/); assert.match(u, /controls=0/); assert.match(u, /mute=1/); assert.match(u, /enablejsapi=1/);
  assert.match(S.embedSrc('abcdefghijk', false), /mute=0/);
});

test('inbox helpers: unread count, 9+ badge, safe links, relative time, escaping', () => {
  assert.equal(I.unreadCount([{ read: false }, { read: true }, { read: false }, null]), 2); assert.equal(I.badgeText(3), '3'); assert.equal(I.badgeText(12), '9+');
  assert.equal(I.safeLink('/tickets'), '/tickets'); assert.equal(I.safeLink('https://x.com/a'), 'https://x.com/a');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.com', 'http://x.com', '', null]) assert.equal(I.safeLink(bad), '#', String(bad));
  const now = Date.parse('2026-12-22T12:00:00Z');
  assert.equal(I.ago('2026-12-22T11:59:30Z', now), 'just now'); assert.equal(I.ago('2026-12-22T11:00:00Z', now), '1h ago'); assert.equal(I.ago('2026-12-20T12:00:00Z', now), '2d ago');
  assert.match(I.itemHtml({ title: '<b>x</b>', body: 'y', link: 'javascript:1', created_at: '2026-12-22T11:00:00Z', read: false }, now), /^<a class="ci-item unread" href="#">.*&lt;b&gt;x&lt;\/b&gt;/);
});

function page({ session = null, notifications = [], bad = null } = {}) {
  const { JSDOM } = req('jsdom');
  const a = HTML.indexOf('<section id="culBrowse"'), b = HTML.indexOf('<div class="merge">');
  const dom = new JSDOM('<!doctype html><body><nav><a id="navCul" href="/culture/">Culture</a></nav><main class="wrap">' + HTML.slice(a, b) + '</main></body>', { url: 'https://keepitil.com/culture/', pretendToBeVisual: true, runScripts: 'outside-only' });
  const w = dom.window;
  const mkv = (c, i, extra) => Object.assign({ id: 'r' + c + i, title: 'T ' + c + i, creator_name: 'Chan', embed_url: 'https://www.youtube.com/embed/' + (c + i).padEnd(11, c), source_url: 'https://www.youtube.com/watch?v=' + (c + i).padEnd(11, c), published_at: '2026-12-2' + i + 'T00:00:00Z', genre: 'house', description: 'x'.repeat(200) }, extra);
  const shorts = ['a', 'b', 'c'].map((c, i) => mkv(c, i)), videos = ['d', 'e', 'f'].map((c, i) => mkv(c, i));
  w.fetch = (url) => (/oembed/.test(url) ? Promise.resolve({ status: 200 })
    : Promise.resolve({ ok: true, headers: { get: () => null }, json: () => Promise.resolve(/videos\?/.test(url) ? (/is_short=eq.true/.test(url) ? shorts : videos) : [{ title: 'Article Zed', image_url: '', url: '/article/z', artist_name: 'Zed', published_at: '2026-12-01T00:00:00Z' }]) }));
  const upd = [];
  w.supabase = { createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session } }) },
    from: () => { const q = { select: () => q, eq: () => q, order: () => q, limit: () => Promise.resolve({ data: notifications }), update: (v) => { upd.push(v); return q; }, then: (f) => f({}) }; return q; } }) };
  w.IntersectionObserver = class { constructor(cb) { this.cb = cb; w.__io = w.__io || []; w.__io.push(this); } observe() {} unobserve() {} disconnect() {} };   // jsdom has no layout: tests fire the observer by hand
  if (bad) w.localStorage.setItem('kil_cul_bad', JSON.stringify(bad));
  w.eval(SRC('culture-browse.js')); w.eval(SRC('culture-shorts.js')); w.eval(SRC('culture-inbox.js'));
  return { w, d: w.document, upd, shorts, videos };
}
const q = (p, s) => p.d.querySelector(s), qa = (p, s) => [...p.d.querySelectorAll(s)];
const click = (p, el) => el.dispatchEvent(new p.w.MouseEvent('click', { bubbles: true, cancelable: true }));
const type = (p, v) => { const i = q(p, '#cbSearch'); i.value = v; i.dispatchEvent(new p.w.Event('input')); };

test('search filters the page as you type; no match shows the empty line; clearing brings everything back', async () => {
  const p = page(); await wait(1800);
  assert.equal(qa(p, '#cbShortRow .cb-card').length, 3); assert.equal(qa(p, '#cbVideoGrid .cb-card').length, 3);
  type(p, 'T b1'); await wait(250);
  assert.equal(qa(p, '#cbShortRow .cb-card').length, 1); assert.equal(qa(p, '#cbVideoGrid .cb-card').length, 0); assert.equal(q(p, '#cbNoRes').hidden, true);
  type(p, 'zzzz'); await wait(250); assert.equal(q(p, '#cbNoRes').hidden, false);
  type(p, ''); await wait(250); assert.equal(qa(p, '#cbShortRow .cb-card').length, 3); assert.equal(q(p, '#cbNoRes').hidden, true);
});

test('Short tap: the full-screen viewer opens on THAT Short, only the visible slide holds a player, the rest are posters', async () => {
  const p = page(); await wait(1800);
  click(p, qa(p, '#cbShortRow .cb-short')[1]);
  assert.equal(q(p, '#cbShorts').hidden, false); assert.equal(q(p, '#cbPlayer').hidden, true, 'not the watch page');
  assert.equal(qa(p, '#cbShorts .cs-slide').length, 3);
  const frames = qa(p, '#cbShorts iframe'); assert.equal(frames.length, 1, 'one player only');
  assert.match(frames[0].src, /embed\/b1bbbbbbbbb\?/); assert.doesNotMatch(frames[0].src, /mute=1/, 'the tap itself is the gesture: sound on');
  assert.equal(qa(p, '#cbShorts .cs-slide')[1].contains(frames[0]), true);
  assert.equal(p.w.history.state && p.w.history.state.kilOv, 'shorts');
});

test('Short swipe lands on the next one: the player moves there (one at a time), muted with "Tap for sound"; the tap turns sound on and is remembered, so the next swipe starts with sound', async () => {
  const p = page(); await wait(1800);
  click(p, qa(p, '#cbShortRow .cb-short')[0]);
  const slides = qa(p, '#cbShorts .cs-slide'), swipeTo = (i) => p.w.__io.forEach((o) => o.cb([{ isIntersecting: true, intersectionRatio: 0.9, target: slides[i] }]));
  assert.equal(q(p, '#csSound').textContent, 'Sound on', 'opened by the tap: sound on');
  swipeTo(1);
  let f = qa(p, '#cbShorts iframe'); assert.equal(f.length, 1, 'the previous slide gave its player up'); assert.equal(slides[1].contains(f[0]), true); assert.match(f[0].src, /mute=1/, 'a swipe is not a gesture: muted autoplay');
  assert.equal(q(p, '#csSound').textContent, 'Tap for sound');
  click(p, q(p, '#csSound')); assert.equal(q(p, '#csSound').textContent, 'Sound on'); assert.equal(p.w.sessionStorage.getItem('kil_cul_snd'), '1', 'remembered');
  swipeTo(2);
  f = qa(p, '#cbShorts iframe'); assert.equal(f.length, 1); assert.equal(slides[2].contains(f[0]), true); assert.match(f[0].src, /mute=0/, 'after the tap the next Shorts try sound');
  swipeTo(0); f = qa(p, '#cbShorts iframe'); assert.equal(slides[0].contains(f[0]), true, 'swiping back works too');
});

test('Short viewer: Back closes it and the address history entry goes with it; Esc too; the page underneath is untouched', async () => {
  const p = page(); await wait(1800);
  const row = qa(p, '#cbShortRow .cb-short')[0];
  click(p, row); assert.equal(q(p, '#cbShorts').hidden, false);
  click(p, q(p, '#csBack')); await wait(100);
  assert.equal(q(p, '#cbShorts').hidden, true); assert.equal(q(p, '#cbShorts').innerHTML, ''); assert.equal(p.w.document.documentElement.classList.contains('cb-lock'), false);
  assert.equal(p.w.history.state, null);
  assert.ok(p.d.body.contains(row), 'cards still there');
  click(p, qa(p, '#cbShortRow .cb-short')[0]); p.d.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(100);
  assert.equal(q(p, '#cbShorts').hidden, true);
});

test('Video tap: watch page = player, title, source, expandable description, recommended (same genre first); a recommended tap plays in place; Back returns', async () => {
  const p = page(); await wait(1800);
  click(p, qa(p, '#cbVideoGrid .cb-vid')[0]); await wait(100);
  assert.equal(q(p, '#cbPlayer').hidden, false);
  assert.equal(q(p, '#cbWTitle').textContent, 'T d0'); assert.match(q(p, '#cbWMeta').textContent, /^Chan · /);
  assert.equal(q(p, '#cbWDescBox').hidden, false); assert.equal(q(p, '#cbWDescBox').classList.contains('open'), false);
  click(p, q(p, '#cbWDescBtn')); assert.equal(q(p, '#cbWDescBox').classList.contains('open'), true); assert.equal(q(p, '#cbWDescBtn').textContent, 'Show less');
  const recs = qa(p, '#cbWRec .cb-rc'); assert.equal(recs.length, 2, 'the other two videos, not itself'); assert.equal(q(p, '#cbWRecH').hidden, false);
  assert.equal(recs[0].querySelector('.cb-t').textContent, 'T f2', 'same genre, newest first');
  assert.ok(!recs.some((r) => r.querySelector('.cb-t').textContent === 'T d0'));
  click(p, recs[0]); await wait(100);
  assert.equal(q(p, '#cbWTitle').textContent, 'T f2', 'plays in place'); assert.equal(qa(p, '#cbPlayerBody iframe').length, 1);
  assert.equal(p.w.history.length - 1 <= 1, true, 'still ONE history entry for the watch page');
  click(p, q(p, '#cbClose')); await wait(100);
  assert.equal(q(p, '#cbPlayer').hidden, true); assert.equal(p.w.history.state, null);
});

test('bell: inbox opens full-screen with Notifications | Messages; signed out = sign-in prompt; Messages = honest empty state; Back closes', async () => {
  const p = page(); await wait(1800);
  click(p, q(p, '#cbBell')); await wait(300);
  assert.equal(q(p, '#cbInbox').hidden, false);
  assert.deepEqual(qa(p, '#cbInbox .ci-tab').map((t) => t.textContent), ['Notifications', 'Messages']);
  assert.match(q(p, '#cbInbox .ci-body').textContent, /Sign in to see your notifications/);
  click(p, qa(p, '#cbInbox .ci-tab')[1]); assert.match(q(p, '#cbInbox .ci-body').textContent, /No messages yet/); assert.equal(qa(p, '#cbInbox .ci-tab')[1].classList.contains('on'), true);
  click(p, qa(p, '#cbInbox .ci-tab')[0]); assert.match(q(p, '#cbInbox .ci-body').textContent, /Sign in/);
  click(p, q(p, '#cbInbox .ci-back')); await wait(100);
  assert.equal(q(p, '#cbInbox').hidden, true);
});

test('bell, signed in: notifications listed, badge counts unread, opening marks them read', async () => {
  const rows = [{ title: 'Ticket sold', body: 'Luna', link: '/tickets', read: false, created_at: new Date().toISOString() }, { title: 'Old', link: '#', read: true, created_at: '2026-12-01T00:00:00Z' }];
  const p = page({ session: { user: { id: 'u1' } }, notifications: rows }); await wait(2200);
  assert.equal(q(p, '#cbBellBadge').hidden, false, 'badge before opening'); assert.equal(q(p, '#cbBellBadge').textContent, '1');
  click(p, q(p, '#cbBell')); await wait(400);
  assert.equal(qa(p, '#cbInbox .ci-item').length, 2); assert.equal(qa(p, '#cbInbox .ci-item.unread').length, 1);
  assert.equal(JSON.stringify(p.upd), '[{"read":true}]'); assert.equal(q(p, '#cbBellBadge').hidden, true);
});

test('Culture in the nav, even when already here, returns to the Culture home: All, top, players closed, search cleared', async () => {
  const p = page(); await wait(1800);
  click(p, q(p, '[data-ch=short]')); type(p, 'T'); await wait(250); p.w.scrollTo(0, 500);
  click(p, qa(p, '#cbShortRow .cb-short')[0]); assert.equal(q(p, '#cbShorts').hidden, false);
  const nav = q(p, '#navCul'); const ev = new p.w.MouseEvent('click', { bubbles: true, cancelable: true }); nav.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true, 'no page reload');
  assert.equal(q(p, '#cbShorts').hidden, true); assert.equal(q(p, '.cb-chip.on').getAttribute('data-ch'), 'all'); assert.equal(q(p, '#cbSearch').value, '');
  assert.equal(qa(p, '#cbVideoGrid .cb-card').length, 3, 'every section is back');
  assert.equal(p.w.scrollY, 0);
});

test('a plain Culture card keeps its address for the app: the in-page player handles the tap (kil-native lets #culBrowse cards through)', () => {
  assert.doesNotMatch(SRC('culture-browse.js'), /window\.open|location\.href\s*=\s*r\.source_url/);
  assert.match(HTML, /class="cb-chip on"/);
});

// ---- PLAYABLE ONLY (Joe 2026-12-22: "Should only allow videos that can play on the app") ----
const err = (p, code, origin = 'https://www.youtube-nocookie.com') => p.w.dispatchEvent(new p.w.MessageEvent('message', { data: JSON.stringify({ event: 'onError', info: code }), origin }));
test('a Short the player refuses (onError 150, also 101/100/5/152, and an age-restricted object form) never shows YouTube\u2019s error screen: the card goes, the feed moves to the next Short, the id is remembered', async () => {
  for (const code of [150, 101, 100, 5, 152, { errorCode: 150 }]) {
    const p = page(); await wait(1800);
    click(p, qa(p, '#cbShortRow .cb-short')[0]);
    assert.equal(qa(p, '#cbShorts .cs-slide').length, 3);
    err(p, code);
    const slides = qa(p, '#cbShorts .cs-slide'), f = qa(p, '#cbShorts iframe');
    assert.equal(slides.length, 2, 'the bad slide is removed (' + JSON.stringify(code) + ')'); assert.equal(f.length, 1, 'one player, now on the NEXT Short'); assert.match(f[0].src, /embed\/b1bbbbbbbbb\?/);
    assert.ok(JSON.parse(p.w.localStorage.getItem('kil_cul_bad'))['a0aaaaaaaaa'], 'remembered on this device');
    assert.equal(q(p, '#cbShorts').hidden, false, 'the viewer stays open on the next Short');
  }
});
test('an error from another origin, or a code that is not a block (e.g. 2 = bad id param, 153 = app referrer), does not remove anything', async () => {
  const p = page(); await wait(1800); click(p, qa(p, '#cbShortRow .cb-short')[0]);
  err(p, 150, 'https://evil.example'); err(p, 2); err(p, 153);
  assert.equal(qa(p, '#cbShorts .cs-slide').length, 3);
});
test('the last Short failing closes the viewer instead of showing an error', async () => {
  const p = page(); await wait(1800); click(p, qa(p, '#cbShortRow .cb-short')[0]);
  for (let i = 0; i < 3; i++) err(p, 150);
  await wait(400); assert.equal(q(p, '#cbShorts').hidden, true);
});
test('ids flagged bad (age-restricted / non-embeddable, remembered or hidden in data) never render in the Shorts row or the Videos grid', async () => {
  const p = page({ bad: { a0aaaaaaaaa: 1, d0ddddddddd: Date.now() + 86400000 } }); await wait(1800);
  const ids = (sel) => qa(p, sel).map((c) => c.outerHTML).join('');
  assert.equal(qa(p, '#cbShortRow .cb-card').length, 2); assert.doesNotMatch(ids('#cbShortRow .cb-card'), /a0aaaaaaaaa/);
  assert.equal(qa(p, '#cbVideoGrid .cb-card').length, 2); assert.doesNotMatch(ids('#cbVideoGrid .cb-card'), /d0ddddddddd/);
});
test('the feed only asks for approved + embed_status=active rows (check-playable moves an age-restricted / non-embeddable video out of active)', () => {
  assert.match(fs.readFileSync(new URL('./pages/culture-browse.js', import.meta.url), 'utf8'), /review_status=eq\.approved&embed_status=eq\.active/);
});

const Y = await import('../../supabase/functions/_shared/yt-playability.mjs');
const OKX = '"playableInEmbed":true,"availableCountries":["US","CA"]';
const wp = (extra, status = 'OK') => '<script>var ytInitialPlayerResponse = {"playabilityStatus":{"status":"' + status + '"},' + (extra == null ? OKX : extra) + '};</script>';
test('playabilityOf, three outcomes: ok needs status OK + explicit playableInEmbed:true + a present country list with US; a confirmed block is false; a bot check or missing/empty field is unknown (null)', () => {
  assert.deepEqual(Y.playabilityOf(wp()), { ok: true, why: '' });
  assert.match(Y.playabilityOf(wp('"playableInEmbed":false,"availableCountries":["US"]')).why, /embedding/);
  assert.match(Y.playabilityOf(wp('"playableInEmbed":true,"availableCountries":["US"],"contentRating":{"ytRating":"ytAgeRestricted"}')).why, /age/);
  assert.match(Y.playabilityOf(wp('"playableInEmbed":true,"availableCountries":["US"],"isPrivate":true')).why, /private/); assert.match(Y.playabilityOf(wp('"playableInEmbed":true,"availableCountries":["US"],"isUnlisted":true')).why, /unlisted/);
  assert.match(Y.playabilityOf(wp('"playableInEmbed":true,"availableCountries":["CA","GB"]')).why, /US/); assert.equal(Y.playabilityOf(wp('"playableInEmbed":true,"availableCountries":["CA","GB"]')).ok, false);
  assert.equal(Y.playabilityOf(wp('', 'UNPLAYABLE')).ok, false); assert.equal(Y.playabilityOf(wp('', 'ERROR')).ok, false); assert.equal(Y.playabilityOf(wp('', 'LIVE_STREAM_OFFLINE')).ok, false);
  // UNKNOWN, never ok: no explicit playableInEmbed, no country list, empty country list
  assert.equal(Y.playabilityOf(wp('"availableCountries":["US"]')).ok, null, 'no explicit playableInEmbed');
  assert.equal(Y.playabilityOf(wp('"playableInEmbed":true')).ok, null, 'no country list');
  assert.equal(Y.playabilityOf(wp('"playableInEmbed":true,"availableCountries":[]')).ok, null, 'empty country list');
  const login = (reason) => '<script>{"playabilityStatus":{"status":"LOGIN_REQUIRED","reason":"' + reason + '"}}</script>';
  for (const r of ['Sign in to confirm your age', 'This video may be inappropriate for some users', 'Age-restricted video', 'Must be 18+ to view']) assert.equal(Y.playabilityOf(login(r)).ok, false, r);
  for (const r of ['Sign in to confirm you\u2019re not a bot', 'Sign in: we could not verify this message', 'Unusual usage detected, sign in to continue', 'Sign in to confirm you\u2019re not a bot. Reload this page', 'Please log in']) assert.equal(Y.playabilityOf(login(r)).ok, null, r);
  assert.equal(Y.playabilityOf('<html>nothing</html>').ok, null); assert.equal(Y.playabilityOf('').ok, null);
  assert.equal(Y.playabilityOf('<script>{"playabilityStatus": {"status": "OK"}, "playableInEmbed": true, "availableCountries": ["US"]}</script>').ok, true, 'spacing in the JSON does not matter');
});
test('checkPlayable: a failed or non-200 read decides nothing', async () => {
  assert.equal((await Y.checkPlayable('AAAAAAAAAAA', async () => ({ ok: true, text: async () => wp() }))).ok, true);
  assert.equal((await Y.checkPlayable('AAAAAAAAAAA', async () => ({ ok: true, text: async () => wp('"playableInEmbed":false') }))).ok, false);
  assert.equal((await Y.checkPlayable('AAAAAAAAAAA', async () => ({ ok: false, status: 429 }))).ok, null);
  assert.equal((await Y.checkPlayable('AAAAAAAAAAA', async () => { throw new Error('offline'); })).ok, null);
});
test('check-playable function: hides (embed_status unavailable, nothing deleted), keeps the previous state; unknown is never written; the cap counts only UNKNOWN reads and a confirmed block is always applied', () => {
  const t = fs.readFileSync(new URL('../../supabase/functions/check-playable/index.ts', import.meta.url), 'utf8'), code = t.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /\.delete\(|\.upsert\(|\.insert\(/); assert.match(code, /embed_status: "unavailable"/); assert.match(code, /playable_prestate/); assert.match(code, /\.eq\("embed_status", "active"\)/);
  assert.match(code, /if \(v\.ok === null\) continue;/); assert.match(code, /unknown\.length \* 2 >= verdicts\.length/); assert.match(code, /console\.warn\(/);
  assert.doesNotMatch(code, /bad\.length \* 2/, 'blocked reads no longer trip the cap'); assert.doesNotMatch(code, /held/);
});
test('check-playable caller check: only the built-in service-role key passes, anything else gets 401 before any database read', async () => {
  const src = fs.readFileSync(new URL('../../supabase/functions/check-playable/index.ts', import.meta.url), 'utf8');
  assert.ok(src.indexOf('unauthorized') > 0 && src.indexOf('unauthorized') < src.indexOf('createClient(Deno.env') && src.indexOf('status: 401') < src.indexOf('.from("videos")'));
  // run the real handler with a stubbed Deno
  const body = src.slice(src.indexOf('Deno.serve(') + 'Deno.serve('.length, src.lastIndexOf(');')), calls = [];
  const js = body.replace('async (req: Request)', 'async (req)').replace('createClient(Deno.env.get("SUPABASE_URL")!', 'createClient(Deno.env.get("SUPABASE_URL")').replace('const verdicts: Array<{ row: any; v: { ok: boolean | null; why: string } }> = [];', 'const verdicts = [];');
  const handler = new Function('Deno', 'createClient', 'checkPlayable', 'console', 'return ' + js)(
    { env: { get: (k) => (k === 'SUPABASE_SERVICE_ROLE_KEY' ? 'SERVICE-KEY' : 'https://x.supabase.co') } },
    () => { calls.push('client'); return { from: () => { calls.push('from'); const q = { select: () => q, eq: () => q, or: () => q, order: () => q, limit: () => Promise.resolve({ data: [], error: null }) }; return q; } }; },
    async () => ({ ok: true }), { warn() {} });
  const call = (h) => handler({ headers: { get: (n) => (n === 'Authorization' ? h : null) }, json: async () => ({}) });
  for (const h of [null, '', 'Bearer ANON-KEY', 'Bearer SERVICE-KEY2', 'SERVICE', 'Bearer ']) { const r = await call(h); assert.equal(r.status, 401, String(h)); }
  assert.deepEqual(calls, [], 'no client, no read before the check passes');
  const ok = await call('Bearer SERVICE-KEY'); assert.equal(ok.status, 200); assert.deepEqual(calls, ['client', 'from']);
});
test('hide-stored-videos SQL (draft): saves the previous state BEFORE hiding, deletes nothing, only touches embed_status of the named active rows; the rollback restores first, forgets after', () => {
  const dir = new URL('../../docs/proposed/', import.meta.url), up = fs.readFileSync(new URL('PLAYABLE_ONLY_hide_videos.DRAFT.sql', dir), 'utf8'), down = fs.readFileSync(new URL('PLAYABLE_ONLY_hide_videos.DRAFT.rollback.sql', dir), 'utf8');
  const code = (t) => t.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.doesNotMatch(code(up), /\bdelete\b|\btruncate\b|\bdrop table\b/i); assert.ok(code(up).indexOf('insert into public.videos_playable_prestate') < code(up).indexOf('update public.videos v set embed_status'));
  assert.match(code(up), /embed_status = 'unavailable'/); assert.match(code(up), /v\.embed_status = 'active'/); assert.doesNotMatch(code(up), /review_status|set title|set thumbnail/);
  const ids = [...up.matchAll(/^\s+\('([A-Za-z0-9_-]{11})', '/gm)].map((m) => m[1]); assert.ok(ids.length >= 10 && new Set(ids).size === ids.length);
  for (const id of ['BTuBIdI-4ys', 'jexS1iLBV9U', 'd0PHFuDZa10', 'jDc2pCmqleE']) assert.ok(ids.includes(id), id + ' (Joe\u2019s age-restricted Rinse FM videos)');
  assert.ok(code(down).indexOf('update public.videos') < code(down).indexOf('delete from public.videos_playable_prestate'));
  assert.match(code(up), /embed_status = 'unavailable', health_checked_at = now\(\), updated_at = now\(\)/, 'hidden_at (default now()) = updated_at, same transaction');
  assert.match(code(down), /where p\.id = v\.id and v\.embed_status = 'unavailable' and v\.updated_at = p\.hidden_at/, 'restore only an untouched row'); assert.match(code(down), /raise notice 'rollback SKIPPED/); assert.match(code(down), /delete from public\.videos_playable_prestate where id in \(select id from pv_restored\)/); assert.match(code(down), /if not exists \(select 1 from public\.videos_playable_prestate\) then drop table/);
});
test('check-playable run: 3 unknown + 1 confirmed block of 4: warning, nothing written for the unknowns, the block is STILL applied; all-ok writes only the checked stamp', async () => {
  const src = fs.readFileSync(new URL('../../supabase/functions/check-playable/index.ts', import.meta.url), 'utf8');
  const js = src.slice(src.indexOf('Deno.serve(') + 'Deno.serve('.length, src.lastIndexOf(');')).replace('async (req: Request)', 'async (req)').replace('createClient(Deno.env.get("SUPABASE_URL")!', 'createClient(Deno.env.get("SUPABASE_URL")').replace('const verdicts: Array<{ row: any; v: { ok: boolean | null; why: string } }> = [];', 'const verdicts = [];');
  const run = async (answers) => {
    const writes = [], warns = [], rows = answers.map((_, i) => ({ id: 'id' + i, external_id: 'ext' + i, title: 't', metadata: {} }));
    const client = () => ({ from: () => { const q = { select: () => q, eq: (c, v) => { if (c === 'id') writes.push([q._u, v]); return q; }, or: () => q, order: () => q, limit: () => Promise.resolve({ data: rows, error: null }), update: (u) => { q._u = u; return q; } }; return q; } });
    const h = new Function('Deno', 'createClient', 'checkPlayable', 'console', 'setTimeout', 'return ' + js)({ env: { get: (k) => (k === 'SUPABASE_SERVICE_ROLE_KEY' ? 'K' : 'u') } }, client, async (id) => ({ ok: answers[Number(id.slice(3))], why: 'why' }), { warn: (m) => warns.push(m) }, (f) => f());
    const r = await h({ headers: { get: () => 'Bearer K' }, json: async () => ({}) }); return { out: await r.json(), writes, warns };
  };
  const a = await run([null, null, null, false]);
  assert.equal(a.warns.length, 1); assert.equal(a.out.hidden, 1); assert.equal(a.out.unknown, 3); assert.equal(a.writes.length, 1); assert.equal(a.writes[0][0].embed_status, 'unavailable'); assert.equal(a.writes[0][1], 'id3');
  const b = await run([true, true, null, true]); assert.equal(b.warns.length, 0); assert.equal(b.writes.length, 3); assert.ok(b.writes.every((w) => !w[0].embed_status));
});
