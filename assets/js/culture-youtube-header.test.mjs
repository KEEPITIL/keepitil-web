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

test('page: header row 1 = "Search KEEPITIL" search + ONE bell; row 2 = pills All | Articles | Videos | Shorts; no big CULTURE title; sections Articles, Videos, Shorts (Joe 12-22: 1.) Articles 2.) videos 3.) shorts)', () => {
  assert.match(HTML, /<input id="cbSearch" type="search" placeholder="Search KEEPITIL"/);
  assert.equal([...HTML.matchAll(/id="cbBell"/g)].length, 1);
  assert.deepEqual([...HTML.matchAll(/class="cb-chip[^"]*"[^>]*data-ch="(\w+)"/g)].map((m) => m[1]), ['all', 'article', 'video', 'short']);
  assert.deepEqual([...HTML.matchAll(/id="(cbSec(?:Article|Video|Short))"/g)].map((m) => m[1]), ['cbSecArticle', 'cbSecVideo', 'cbSecShort']);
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

function page({ session = null, notifications = [], bad = null, oembed = null } = {}) {
  const { JSDOM } = req('jsdom');
  const a = HTML.indexOf('<section id="culBrowse"'), b = HTML.indexOf('<div class="merge">');
  const dom = new JSDOM('<!doctype html><body><nav><a id="navCul" href="/culture/">Culture</a></nav><main class="wrap">' + HTML.slice(a, b) + '</main></body>', { url: 'https://keepitil.com/culture/', pretendToBeVisual: true, runScripts: 'outside-only' });
  const w = dom.window;
  const mkv = (c, i, extra) => Object.assign({ id: 'r' + c + i, title: 'T ' + c + i, creator_name: 'Chan', embed_url: 'https://www.youtube.com/embed/' + (c + i).padEnd(11, c), source_url: 'https://www.youtube.com/watch?v=' + (c + i).padEnd(11, c), published_at: '2026-12-2' + i + 'T00:00:00Z', genre: 'house', description: 'x'.repeat(200) }, extra);
  const shorts = ['a', 'b', 'c'].map((c, i) => mkv(c, i)), videos = ['d', 'e', 'f'].map((c, i) => mkv(c, i));
  w.__flags = [];
  w.fetch = (url, opts) => (/rpc\/flag_video_unplayable/.test(url) ? (w.__flags.push({ url, opts }), Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) })) : /oembed/.test(url) ? (oembed ? oembed(url) : Promise.resolve({ status: 200 }))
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
// a YouTube error as the browser delivers it: from the CURRENT player's own frame by default (the page now ignores any other source)
const curFrame = (p) => { const w = q(p, '#cbPlayerBody iframe'); if (w) return w; const sl = qa(p, '#cbShorts .cs-slide iframe'); return sl[0] || null; };
const err = (p, code, origin = 'https://www.youtube-nocookie.com', source) => p.w.dispatchEvent(new p.w.MessageEvent('message', { data: JSON.stringify({ event: 'onError', info: code }), origin, source: source === undefined ? (curFrame(p) ? curFrame(p).contentWindow : null) : source }));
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
// a watch page the way YouTube serves it: the player object assigned to ytInitialPlayerResponse, plus unrelated JSON elsewhere
const PR = (o = {}) => { const ps = Object.assign({ status: 'OK', playableInEmbed: true }, o.ps || {}); const r = { playabilityStatus: ps, videoDetails: Object.assign({ videoId: 'x' }, o.vd || {}), microformat: { playerMicroformatRenderer: Object.assign({ availableCountries: ['US', 'CA'] }, o.mf || {}) } };
  if (o.noMf) delete r.microformat; return r; };
const wpage = (o, extra = '') => '<html><script>var ytInitialPlayerResponse = ' + JSON.stringify(PR(o)) + ';</script><script>var other = ' + extra + ';</script></html>';
const wp = wpage;
test('playabilityOf parses only the ytInitialPlayerResponse object: ok needs OK + playabilityStatus.playableInEmbed:true + microformat availableCountries with US; unrelated nested flags prove nothing', () => {
  assert.deepEqual(Y.playabilityOf(wpage()), { ok: true, why: '' });
  // TRAPS: flags that look right but live elsewhere on the page / in other objects
  assert.equal(Y.playabilityOf('<script>var ytInitialPlayerResponse = ' + JSON.stringify({ playabilityStatus: { status: 'OK' }, microformat: { playerMicroformatRenderer: {} } }) + ';</script><script>var related = {"playableInEmbed":true,"availableCountries":["US"]};</script>').ok, null, 'nested flags in another blob are not proof');
  assert.equal(Y.playabilityOf('<script>var ytInitialPlayerResponse = ' + JSON.stringify({ playabilityStatus: { status: 'OK', playableInEmbed: true }, videoDetails: { shortDescription: 'x "availableCountries":["US"]' } }) + ';</script>').ok, null, 'text inside a string is not proof');
  assert.equal(Y.playabilityOf('<script>var other = {"playabilityStatus":{"status":"OK","playableInEmbed":true}}; var ytInitialPlayerResponse = ' + JSON.stringify({ playabilityStatus: { status: 'UNPLAYABLE', reason: 'Video unavailable' } }) + ';</script>').ok, false, 'the player object decides, not an earlier look-alike');
  assert.equal(Y.playabilityOf(wpage({ ps: { playableInEmbed: false } }, '{"playableInEmbed":true}')).ok, false, 'embedding off in the player object wins over a nested true');
  assert.equal(Y.playabilityOf(wpage({ mf: { availableCountries: ['CA', 'GB'] } }, '{"availableCountries":["US"]}')).ok, false, 'a US elsewhere does not rescue a US-less list');
  assert.equal(Y.playabilityOf('<script>var ytInitialPlayerResponse = {"playabilityStatus":{"status":"OK","playableInEmbed":true,"x":"}\\"{"},"microformat":{"playerMicroformatRenderer":{"availableCountries":["US"]}}};</script>').ok, true, 'braces and quotes inside strings do not break the cut');
  assert.equal(Y.playabilityOf('<script>var ytInitialPlayerResponse = {"playabilityStatus":{"status":"OK"').ok, null, 'truncated / invalid JSON is unknown'); assert.equal(Y.playabilityOf('<html>nothing</html>').ok, null); assert.equal(Y.playabilityOf('').ok, null);
});
test('playabilityOf blocked (confirmed): age wording, embedding off, private, unlisted, removed / "Video unavailable", region without US, live not started', () => {
  assert.equal(Y.playabilityOf(wpage({ ps: { playableInEmbed: false } })).why, 'embedding is off');
  assert.equal(Y.playabilityOf(wpage({ ps: { contentRating: { ytRating: 'ytAgeRestricted' } } })).why, 'age-restricted');
  assert.equal(Y.playabilityOf(wpage({ vd: { isPrivate: true } })).why, 'private'); assert.equal(Y.playabilityOf(wpage({ mf: { isUnlisted: true } })).why, 'unlisted');
  const c = wpage({ mf: { availableCountries: ['CA', 'GB'] } }); assert.equal(Y.playabilityOf(c).ok, false); assert.match(Y.playabilityOf(c).why, /US/);
  for (const reason of ['Video unavailable', 'This video has been removed by the uploader', 'This video is no longer available because the YouTube account was terminated', 'This video is private', 'The uploader has not made this video available in your country', 'This video contains content from X, who has blocked it in your country']) assert.equal(Y.playabilityOf(wpage({ ps: { status: 'UNPLAYABLE', reason, playableInEmbed: undefined } })).ok, false, reason);
  assert.equal(Y.playabilityOf(wpage({ ps: { status: 'ERROR', reason: 'Video unavailable' } })).ok, false);
  assert.equal(Y.playabilityOf(wpage({ ps: { status: 'LIVE_STREAM_OFFLINE', reason: 'This live event will begin in a few moments.' } })).ok, false);
  for (const reason of ['Sign in to confirm your age', 'This video may be inappropriate for some users', 'Age-restricted video', 'Must be 18+ to view']) assert.equal(Y.playabilityOf(wpage({ ps: { status: 'LOGIN_REQUIRED', reason } })).ok, false, reason);
});
test('playabilityOf unknown (never a drop, never a pass): generic ERROR/UNPLAYABLE with no specific reason, bot check / sign-in wall, missing or empty fields', () => {
  for (const reason of ['', 'Something went wrong. Try again later', 'An error occurred. Please try again later.', 'This content isn\u2019t available.']) for (const status of ['ERROR', 'UNPLAYABLE']) assert.equal(Y.playabilityOf(wpage({ ps: { status, reason, playableInEmbed: undefined } })).ok, null, status + ' / ' + reason);
  for (const reason of ['Sign in to confirm you\u2019re not a bot', 'Sign in: we could not verify this message', 'Unusual usage detected, sign in to continue', 'Please log in']) assert.equal(Y.playabilityOf(wpage({ ps: { status: 'LOGIN_REQUIRED', reason } })).ok, null, reason);
  assert.equal(Y.playabilityOf(wpage({ ps: { playableInEmbed: undefined } })).ok, null, 'no explicit playableInEmbed');
  assert.equal(Y.playabilityOf(wpage({ noMf: true })).ok, null, 'no microformat / country list'); assert.equal(Y.playabilityOf(wpage({ mf: { availableCountries: [] } })).ok, null, 'empty country list');
});
test('checkPlayable: a failed or non-200 read decides nothing', async () => {
  assert.equal((await Y.checkPlayable('AAAAAAAAAAA', async () => ({ ok: true, text: async () => wp() }))).ok, true);
  assert.equal((await Y.checkPlayable('AAAAAAAAAAA', async () => ({ ok: true, text: async () => wp({ ps: { playableInEmbed: false } }) }))).ok, false);
  assert.equal((await Y.checkPlayable('AAAAAAAAAAA', async () => ({ ok: false, status: 429 }))).ok, null);
  assert.equal((await Y.checkPlayable('AAAAAAAAAAA', async () => { throw new Error('offline'); })).ok, null);
});
test('check-playable function: hides (embed_status unavailable, nothing deleted), keeps the previous state; unknown is never written; the cap counts only UNKNOWN reads and a confirmed block is always applied', () => {
  const t = fs.readFileSync(new URL('../../supabase/functions/check-playable/index.ts', import.meta.url), 'utf8'), code = t.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /\.upsert\(/); assert.equal((code.match(/\.delete\(/g) || []).length, 1); assert.match(code, /from\("videos_playable_prestate"\)\.delete\(\)/); assert.equal((code.match(/\.insert\(/g) || []).length, 1); assert.match(code, /from\("videos_playable_prestate"\)\.insert\(/); assert.match(code, /embed_status: "unavailable"/); assert.match(code, /playable_prestate/); assert.match(code, /\.eq\("embed_status", "active"\)/);
  assert.match(code, /if \(v\.ok === null\) continue;/); assert.match(code, /unknown\.length \* 2 >= verdicts\.length/); assert.match(code, /console\.warn\(/);
  assert.doesNotMatch(code, /bad\.length \* 2/, 'blocked reads no longer trip the cap'); assert.doesNotMatch(code, /held/);
});
// a stub of the function's environment: the lock row, the videos rows, every read/write recorded
function runPlayable({ locked = false, answers = [true], body = {}, failPrestate = false, raced = false, stampRaced = false } = {}) {
  const src = fs.readFileSync(new URL('../../supabase/functions/check-playable/index.ts', import.meta.url), 'utf8');
  const js = src.slice(src.indexOf('Deno.serve(') + 'Deno.serve('.length, src.lastIndexOf(');')).replace('async (req: Request)', 'async (req)').replace(/\)!/g, ')').replace('const verdicts: Array<{ row: any; v: { ok: boolean | null; why: string } }> = [];', 'const verdicts = [];').replace('const hiddenSample: Array<{ id: string; why: string }> = [];', 'const hiddenSample = [];');
  const log = { prestate: [], prestateDeleted: [], hideFilters: [], warnsAll: [], prestate0: 0, failPrestate: false, lockClaims: 0, reads: [], videoReads: 0, videoWrites: [], limit: null, warns: [] }, rows = answers.map((_, i) => ({ id: 'id' + i, external_id: 'ext' + i, title: 't', metadata: {}, updated_at: '2026-12-01T00:00:00Z' }));
  const client = () => ({ from: (t) => {
    const q = { select: (c) => (t === 'playable_run_lock' ? Promise.resolve({ data: locked ? [] : [{ id: 1 }], error: null }) : (c === 'id' ? Promise.resolve({ data: q._u && ((q._u.embed_status && raced) || (!q._u.embed_status && stampRaced)) ? [] : [{ id: 'x' }], error: null }) : q)),
      eq: (c, v) => { if (t === 'videos' && c === 'id') log.videoWrites.push([q._u, v]); if (t === 'videos' && q._u && q._u.embed_status) log.hideFilters.push([c, v]); if (t === 'videos_playable_prestate' && q._del) log.prestateDeleted.push([c, v]); return q; }, is: (c, v) => { log.hideFilters.push([c, v]); return q; },
      delete: () => { q._del = true; return q; }, lt: () => q, or: () => q, order: () => q,
      limit: (n) => { log.videoReads++; log.limit = n; return Promise.resolve({ data: rows, error: null }); }, update: (u) => { if (t === 'playable_run_lock') log.lockClaims++; q._u = u; return q; }, insert: (r) => { log.prestate.push(r); return Promise.resolve({ error: failPrestate ? { message: 'x', code: failPrestate === '23505' ? '23505' : '42P01' } : null }); } };
    Object.defineProperty(q, 'then', { get() { return q._del ? (f) => f({ error: null }) : undefined; } });
    return q; } });
  const h = new Function('Deno', 'createClient', 'checkPlayable', 'console', 'setTimeout', 'return ' + js)({ env: { get: () => 'K' } }, client, async (id) => { log.reads.push(id); return { ok: answers[Number(id.slice(3))], why: 'w' }; }, { warn: (m) => log.warns.push(m) }, (f) => f());
  return h({ headers: { get: () => 'Bearer ANON' }, json: async () => body }).then((r) => ({ r, log }));
}
test('check-playable: the anon bearer is accepted (like check-embeds); a call inside 50 minutes of the last run gets 429 with NO YouTube read and NO videos read or write', async () => {
  const ok = await runPlayable({ answers: [true, true] }); assert.equal(ok.r.status, 200); assert.equal(ok.log.lockClaims, 1); assert.equal(ok.log.reads.length, 2);
  const locked = await runPlayable({ locked: true, answers: [false, false, false] }); assert.equal(locked.r.status, 429);
  assert.deepEqual(locked.log.reads, [], 'no YouTube read'); assert.equal(locked.log.videoReads, 0, 'no videos read'); assert.deepEqual(locked.log.videoWrites, [], 'no videos write');
});
test('check-playable: the request body is ignored (limit stays 60; a huge limit, max_age 0 and dry cannot change the run)', async () => {
  const x = await runPlayable({ answers: [false], body: { limit: 100000, max_age_hours: 0, dry: true } });
  assert.equal(x.log.limit, 60); assert.equal(x.log.videoWrites.length, 1, 'dry in the body is ignored: a confirmed block is written'); assert.equal(x.r.status, 200);
  const src = fs.readFileSync(new URL('../../supabase/functions/check-playable/index.ts', import.meta.url), 'utf8'); assert.doesNotMatch(src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n'), /req\.json\(/);
});
test('the lock is claimed atomically in the database (a conditional update returning the row), before any videos access; its table ships in the draft with RLS on and no grants, and the rollback drops it', () => {
  const f = fs.readFileSync(new URL('../../supabase/functions/check-playable/index.ts', import.meta.url), 'utf8'), up = fs.readFileSync(new URL('../../docs/proposed/PLAYABLE_ONLY_hide_videos.DRAFT.sql', import.meta.url), 'utf8'), down = fs.readFileSync(new URL('../../docs/proposed/PLAYABLE_ONLY_hide_videos.DRAFT.rollback.sql', import.meta.url), 'utf8');
  assert.match(f, /from\("playable_run_lock"\)\.update\([^\n]*\)\.eq\("id", 1\)\.lt\("last_run_at"[^\n]*\.select\("id"\)/); assert.ok(f.indexOf('from("playable_run_lock")') < f.indexOf('.from("videos")'));
  assert.match(up, /create table if not exists public\.playable_run_lock \(id int primary key check \(id = 1\), last_run_at timestamptz not null\)/); assert.match(up, /alter table public\.playable_run_lock enable row level security/); assert.match(up, /revoke all on public\.playable_run_lock from public, anon, authenticated/);
  assert.match(down, /drop table if exists public\.playable_run_lock/);
});
test('check-playable run: 3 unknown + 1 confirmed block of 4: warning, nothing written for the unknowns, the block is STILL applied; all-ok writes only the checked stamp', async () => {
  const a = await runPlayable({ answers: [null, null, null, false] });
  assert.equal(a.log.warns.length, 1); assert.equal((await a.r.json()).hidden, 1); assert.equal(a.log.videoWrites.length, 1); assert.equal(a.log.videoWrites[0][0].embed_status, 'unavailable'); assert.equal(a.log.videoWrites[0][1], 'id3');
  const b = await runPlayable({ answers: [true, true, null, true] }); assert.equal(b.log.warns.length, 0); assert.equal(b.log.videoWrites.length, 3); assert.ok(b.log.videoWrites.every((w) => !w[0].embed_status));
});
test('the function\u2019s own hides save the pre-state and set updated_at = hidden_at in the same statement, so the SQL rollback guard covers them; no saved pre-state = not hidden', async () => {
  const a = await runPlayable({ answers: [true, false] }); assert.equal(a.log.prestate.length, 1);
  const pre = a.log.prestate[0], upd = a.log.videoWrites.find((w) => w[0].embed_status === 'unavailable')[0];
  assert.equal(pre.id, 'id1'); assert.equal(pre.embed_status, 'active'); assert.ok(pre.hidden_at); assert.equal(upd.updated_at, pre.hidden_at, 'updated_at = hidden_at');
  const b = await runPlayable({ answers: [false], failPrestate: true }); assert.equal(b.log.videoWrites.filter((w) => w[0].embed_status).length, 0, 'pre-state not saved: not hidden');
});

test('check-playable hide is CONDITIONAL (still active AND same updated_at as read), counted only when a row changed; if nothing changed the pre-state row it inserted is deleted', async () => {
  const a = await runPlayable({ answers: [false] }); assert.equal((await a.r.json()).hidden, 1);
  assert.deepEqual(a.log.hideFilters.filter((f) => f[0] !== 'id'), [['embed_status', 'active'], ['updated_at', '2026-12-01T00:00:00Z']]); assert.deepEqual(a.log.prestateDeleted, []);
  const b = await runPlayable({ answers: [false], raced: true }), j = await b.r.json();
  assert.equal(j.hidden, 0, 'not counted: the row did not change'); assert.equal(j.not_hidden_row_changed, 1); assert.deepEqual(j.hidden_sample, []);
  assert.deepEqual(b.log.prestateDeleted, [['id', 'id0'], ['hidden_at', b.log.prestate[0].hidden_at]], 'the pre-state it just inserted is removed');
  const src = fs.readFileSync(new URL('../../supabase/functions/check-playable/index.ts', import.meta.url), 'utf8'); assert.match(src, /\.eq\("embed_status", "active"\)/); assert.match(src, /const h = await q\.select\("id"\)/); assert.match(src, /const k = await kq\.select\("id"\)/); assert.match(src, /let kq = sb\.from\("videos"\)\.update\(\{ metadata: meta \}\)\.eq\("id", row\.id\)\.eq\("embed_status", "active"\)/);
});
test('playabilityOf: a temporary / service / player-error message is UNKNOWN even with the word "unavailable"; only clear video wording is a confirmed block', () => {
  for (const reason of ['Service temporarily unavailable. Please try again later.', 'This service is currently unavailable', 'Network error. Try again later', 'Playback error. Please try again.', 'An error occurred. Please try again later.', 'Server unavailable', 'Temporarily unavailable', 'The player is unavailable right now, try again'])
    for (const status of ['ERROR', 'UNPLAYABLE']) assert.equal(Y.playabilityOf(wpage({ ps: { status, reason, playableInEmbed: undefined } })).ok, null, status + ' / ' + reason);
  for (const reason of ['Video unavailable', 'This video is unavailable', 'This video is no longer available because the YouTube account was terminated', 'This video has been removed by the uploader', 'This video is private', 'Private video', 'This video contains content from X, who has blocked it on copyright grounds', 'The uploader has not made this video available in your country', 'Video unavailable. Watch on YouTube (embedding is disabled)'])
    for (const status of ['ERROR', 'UNPLAYABLE']) assert.equal(Y.playabilityOf(wpage({ ps: { status, reason, playableInEmbed: undefined } })).ok, false, status + ' / ' + reason);
});

test('playabilityOf: same TEMPORARY / SPECIFIC wording as find-my-weed tools/learn-videos.js @870c66c4 (shared fixtures)', () => {
  const unknown = ['Temporarily unavailable', 'Video unavailable. Please try again later', 'Service unavailable', 'Network error: video unavailable', 'Connection lost', 'Server error', 'Something went wrong', 'Video unavailable. Something went wrong', 'Player error', 'An error occurred', 'Unexpected error, this video is unavailable', 'Please retry', 'Reload the page: video unavailable', 'Refresh and try again', 'Loading'];
  const blocked = ['Video unavailable', 'This video is unavailable', 'This video has been removed', 'This video is no longer available', 'Private video', 'This video is private', 'The YouTube account was terminated', 'Blocked on copyright grounds', 'This video violates our policy', 'Not available in your country', 'Deleted by the uploader', 'Members-only content', 'Embedding disabled by the owner'];
  for (const status of ['ERROR', 'UNPLAYABLE']) {
    for (const reason of unknown) {
      const want = /temporar|try again|later|service|network|connection|server|something went wrong|player error|error occurred|unexpected|retry|reload|refresh/i.test(reason) || !/video unavailable|this video is unavailable|removed|no longer available|private|terminated|copyright|violat|not available in your country|in your country|deleted|members?-only|embedd/i.test(reason) ? null : false;
      assert.equal(Y.playabilityOf(wpage({ ps: { status, reason, playableInEmbed: undefined } })).ok, want, status + ' / ' + reason);
    }
    for (const reason of blocked) assert.equal(Y.playabilityOf(wpage({ ps: { status, reason, playableInEmbed: undefined } })).ok, false, status + ' / ' + reason);
  }
  for (const reason of ['Loading', 'Video blocked', 'Unavailable']) assert.equal(Y.playabilityOf(wpage({ ps: { status: 'ERROR', reason, playableInEmbed: undefined } })).ok, null, 'bare words are not specific: ' + reason);
});

test('positive stamp is compare-and-set too: still active AND same updated_at; a stale row is skipped and reported, not stamped', async () => {
  const a = await runPlayable({ answers: [true] }), ja = await a.r.json();
  assert.equal(ja.playable, 1); assert.equal(ja.stamp_skipped_row_changed, 0);
  assert.deepEqual(a.log.hideFilters.filter((f) => f[0] !== 'id'), [], 'filters on a stamp are not tracked as hide filters (no embed_status in the payload)');
  const b = await runPlayable({ answers: [true, true], stampRaced: true }), jb = await b.r.json();
  assert.equal(jb.playable, 0); assert.equal(jb.stamp_skipped_row_changed, 2); assert.equal(b.log.warns.length, 2);
  const src = fs.readFileSync(new URL('../../supabase/functions/check-playable/index.ts', import.meta.url), 'utf8');
  assert.match(src, /kq = row\.updated_at == null \? kq\.is\("updated_at", null\) : kq\.eq\("updated_at", row\.updated_at\)/);
});
test('23505 (a pre-state row already exists): the hide is skipped this run, reported, and nothing is written to videos', async () => {
  const a = await runPlayable({ answers: [false], failPrestate: '23505' }), j = await a.r.json();
  assert.equal(j.hidden, 0); assert.equal(j.not_hidden_prestate_exists, 1); assert.deepEqual(j.hidden_sample, []);
  assert.equal(a.log.videoWrites.filter((w) => w[0].embed_status).length, 0, 'not hidden against the old hidden_at');
  assert.deepEqual(a.log.prestateDeleted, [], 'the existing pre-state row is left alone');
  assert.equal(a.log.warns.length, 1);
});

test('player refusal is REPORTED once as a flag for review: anon RPC flag_video_unplayable with the id and code, skipped at once, no direct hide of the video row', async () => {
  const p = page(); await wait(1800); click(p, qa(p, '#cbShortRow .cb-short')[0]);
  err(p, 150); await wait(50);
  assert.equal(p.w.__flags.length, 1); const f = p.w.__flags[0];
  assert.match(f.url, /\/rest\/v1\/rpc\/flag_video_unplayable$/); assert.equal(f.opts.method, 'POST');
  assert.deepEqual(JSON.parse(f.opts.body), { p_external_id: 'a0aaaaaaaaa', p_code: 150 });
  assert.equal(qa(p, '#cbShorts .cs-slide').length, 2, 'the Short is skipped at once'); assert.equal(p.upd.length, 0, 'no videos update from the page');
  err(p, 101); await wait(50); assert.equal(p.w.__flags.length, 2, 'the next Short is its own report');
  assert.equal(JSON.parse(p.w.__flags[1].opts.body).p_external_id, 'b1bbbbbbbbb');
});
test('not reported: another origin, a non-block code (2, 153), a repeat for the same id; and an invalid id is never sent', async () => {
  const p = page(); await wait(1800); click(p, qa(p, '#cbShortRow .cb-short')[0]);
  err(p, 150, 'https://evil.example'); err(p, 2); err(p, 153); await wait(50); assert.equal(p.w.__flags.length, 0);
  const H = p.w.KilCultureBrowse.host; H.report('a0aaaaaaaaa', 150); H.report('a0aaaaaaaaa', 150); H.report('bad id!', 150); H.report('a0aaaaaaaaa', 2); H.report('b1bbbbbbbbb', 5); await wait(20);
  assert.equal(p.w.__flags.length, 1, 'one report for the same id, none for a bad id, a non-block code or code 5');
});
test('flag RPC draft: records a flag only (never touches videos), validates input, only listed videos, rate limited, anon may call it, table closed; the rollback drops both', () => {
  const up = fs.readFileSync(new URL('../../docs/proposed/PLAYABLE_FLAG_rpc.DRAFT.sql', import.meta.url), 'utf8'), down = fs.readFileSync(new URL('../../docs/proposed/PLAYABLE_FLAG_rpc.DRAFT.rollback.sql', import.meta.url), 'utf8');
  const code = up.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.doesNotMatch(code, /update\s+public\.videos|delete\s+from\s+public\.videos|insert\s+into\s+public\.videos/i);
  assert.match(code, /p_code not in \(100, 101, 150, 152\)/); assert.match(code, /\^\[A-Za-z0-9_-\]\{11\}\$/); assert.match(code, /from public\.videos v where v\.provider = 'youtube' and v\.external_id = p_external_id and v\.embed_status = 'active' and v\.review_status = 'approved'/);
  assert.match(code, /interval '1 minute'/);
  assert.ok(code.indexOf("pg_try_advisory_xact_lock(hashtext('flag_video_unplayable'))") > 0 && code.indexOf('pg_try_advisory_xact_lock') < code.indexOf('select * into existing') && code.indexOf('pg_try_advisory_xact_lock') < code.indexOf('select count(*) into recent'), 'the lock is taken before the per-video read, the cap count and the insert (atomic cap, no dropped racer)');
  assert.match(code, /get diagnostics n = row_count;/); assert.match(code, /'counted', n = 1/, 'counted reflects the insert'); assert.match(code, /recent >= 200/); assert.match(code, /security definer set search_path = public, pg_temp/);
  assert.match(code, /revoke all on public\.video_playable_flags from public, anon, authenticated/); assert.match(code, /grant execute on function public\.flag_video_unplayable\(text, int\) to anon, authenticated/);
  assert.match(down, /drop function if exists public\.flag_video_unplayable\(text, int\)/); assert.match(down, /drop table if exists public\.video_playable_flags/); assert.doesNotMatch(down.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n'), /public\.videos\b(?!_)/);
});

test('flag RPC draft: try-lock (no queueing), only active + approved videos, code 5 not accepted, no auto-hide at any count, rollback revokes then drops', () => {
  const up = fs.readFileSync(new URL('../../docs/proposed/PLAYABLE_FLAG_rpc.DRAFT.sql', import.meta.url), 'utf8'), down = fs.readFileSync(new URL('../../docs/proposed/PLAYABLE_FLAG_rpc.DRAFT.rollback.sql', import.meta.url), 'utf8');
  const code = up.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.doesNotMatch(code, /perform pg_advisory_xact_lock/); assert.match(code, /if not pg_try_advisory_xact_lock\(hashtext\('flag_video_unplayable'\)\) then\s+return jsonb_build_object\('ok', false, 'error', 'busy'\)/);
  assert.match(code, /embed_status = 'active' and v\.review_status = 'approved'/); assert.doesNotMatch(code, /p_code not in \([^)]*\b5\b/);
  assert.doesNotMatch(code, /embed_status\s*=\s*'unavailable'|update\s+public\.videos/i, 'no auto-hide at any count');
  const dn = down.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n'); assert.ok(dn.indexOf('revoke execute') < dn.indexOf('drop function'));
});
// --- the player acts only on an error from ITS OWN current frame (Echo 12-22 20:30)
test('watch page: a stale error from video A arriving after B opened, an unrelated frame, or a window that is no frame are ignored; a valid error from B skips and reports', async () => {
  const p = page(); await wait(1800);
  click(p, qa(p, '#cbVideoGrid .cb-vid')[0]); await wait(400);
  const fA = q(p, '#cbPlayerBody iframe'); assert.ok(fA, 'the watch page mounted a player frame');
  const winA = fA.contentWindow, idA = fA.src.match(/embed\/([^?]+)/)[1];
  const stray = p.d.createElement('iframe'); p.d.body.appendChild(stray);
  err(p, 150, undefined, stray.contentWindow); err(p, 150, undefined, p.w); err(p, 150, undefined, null); await wait(30);
  assert.equal(p.w.__flags.length, 0, 'unrelated frame / top window / no source: ignored'); assert.equal(q(p, '#cbPlayerBody iframe'), fA, 'nothing skipped');
  err(p, 150); await wait(400);
  const fB = q(p, '#cbPlayerBody iframe'); assert.ok(fB && fB !== fA, 'valid error from the current frame skips to the next video'); assert.equal(p.w.__flags.length, 1); assert.equal(JSON.parse(p.w.__flags[0].opts.body).p_external_id, idA);
  err(p, 150, undefined, winA); await wait(30);
  assert.equal(p.w.__flags.length, 1, 'a late error from A (now removed) after B opened: no skip, no report'); assert.equal(q(p, '#cbPlayerBody iframe'), fB);
});
test('Shorts viewer: stale / unrelated / no-frame errors are ignored; the active frame\u2019s own error skips and reports; code 5 skips but is not reported', async () => {
  const p = page(); await wait(1800); click(p, qa(p, '#cbShortRow .cb-short')[0]);
  const f0 = qa(p, '#cbShorts iframe')[0], win0 = f0.contentWindow;
  const stray = p.d.createElement('iframe'); p.d.body.appendChild(stray);
  err(p, 150, undefined, stray.contentWindow); err(p, 150, undefined, p.w); err(p, 150, undefined, null); await wait(30);
  assert.equal(qa(p, '#cbShorts .cs-slide').length, 3, 'nothing removed'); assert.equal(p.w.__flags.length, 0);
  err(p, 150); await wait(50);
  assert.equal(qa(p, '#cbShorts .cs-slide').length, 2); assert.equal(p.w.__flags.length, 1);
  err(p, 150, undefined, win0); await wait(30);
  assert.equal(qa(p, '#cbShorts .cs-slide').length, 2, 'a late error from the first Short (removed) cannot skip the second'); assert.equal(p.w.__flags.length, 1);
  err(p, 5); await wait(50);
  assert.equal(qa(p, '#cbShorts .cs-slide').length, 1, 'code 5 still skips'); assert.equal(p.w.__flags.length, 1, 'but is not reported');
});
test('native card (no iframe): a YouTube error message does nothing', async () => {
  const p = page(); await wait(1800); click(p, qa(p, '#cbShortRow .cb-short')[0]);
  qa(p, '#cbShorts iframe').forEach((f) => f.remove());   // a native <video> slide has no frame
  err(p, 150, undefined, p.w); err(p, 150); await wait(30);
  assert.equal(qa(p, '#cbShorts .cs-slide').length, 3); assert.equal(p.w.__flags.length, 0);
});

test('a LATE bad verdict for Short A after the viewer was closed (or reopened elsewhere) mutates nothing and never throws; the id is still remembered', async () => {
  const unhandled = []; const onU = (e) => unhandled.push(e); process.on('unhandledRejection', onU);
  for (const reopen of [false, true]) {
    let release; const gate = new Promise((r) => { release = r; });
    const p = page({ oembed: (url) => (/a0aaaaaaaaa/.test(url) ? gate : Promise.resolve({ status: 200 })) });
    await wait(1800);
    click(p, qa(p, '#cbShortRow .cb-short')[0]);                       // A: verdict pending (not cached ok), no iframe yet
    assert.equal(qa(p, '#cbShorts .cs-slide').length, 3); assert.equal(qa(p, '#cbShorts iframe').length, 0, 'A waits for its verdict');
    click(p, q(p, '#csBack')); await wait(100); assert.equal(q(p, '#cbShorts').hidden, true, 'closed');
    if (reopen) { click(p, qa(p, '#cbShortRow .cb-short')[1]); await wait(50); assert.equal(qa(p, '#cbShorts .cs-slide').length, 3); }
    release({ status: 404 }); await wait(100);                          // the late bad verdict for A
    if (reopen) {
      assert.equal(qa(p, '#cbShorts .cs-slide').length, 3, 'no slide removed by a stale verdict'); assert.equal(q(p, '#cbShorts').hidden, false);
      assert.match(qa(p, '#cbShorts iframe')[0].src, /embed\/b1bbbbbbbbb\?/, 'B keeps playing');
    } else assert.equal(q(p, '#cbShorts').hidden, true);
    assert.ok(JSON.parse(p.w.localStorage.getItem('kil_cul_bad'))['a0aaaaaaaaa'], 'the verdict is still remembered on this device');
  }
  process.off('unhandledRejection', onU); assert.deepEqual(unhandled, []);
});
