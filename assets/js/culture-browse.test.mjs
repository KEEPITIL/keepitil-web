import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const B = createRequire(import.meta.url)('./pages/culture-browse.js');
const HTML = fs.readFileSync(new URL('../../culture/index.html', import.meta.url), 'utf8');

test('video id from embed or source url (shorts, watch, youtu.be), none for junk', () => {
  assert.equal(B.ytId({ embed_url: 'https://www.youtube.com/embed/-WkDqvFvuSQ' }), '-WkDqvFvuSQ');
  assert.equal(B.ytId({ source_url: 'https://www.youtube.com/shorts/abcdefghijk' }), 'abcdefghijk');
  assert.equal(B.ytId({ source_url: 'https://www.youtube.com/watch?v=hsOIJzJWf3w&t=2' }), 'hsOIJzJWf3w');
  assert.equal(B.ytId({ source_url: 'https://youtu.be/hsOIJzJWf3w' }), 'hsOIJzJWf3w');
  assert.equal(B.ytId({ embed_url: 'https://example.com/a.mp4' }), '');
  assert.equal(B.isNative({ embed_url: 'https://x.co/a.mp4?x=1' }), true);
  assert.equal(B.isNative({ embed_url: 'https://www.youtube.com/embed/abcdefghijk' }), false);
});
test('blocked videos: player error 5/100/101/150/152 and oEmbed 401/404 hide; 200 ok; 5xx unknown (kept)', () => {
  [5, 100, 101, 150, '150', 152].forEach((c) => assert.equal(B.isBlockedCode(c), true));
  [2, 153, 0, undefined].forEach((c) => assert.equal(B.isBlockedCode(c), false));
  assert.equal(B.oembedVerdict(401), 'bad'); assert.equal(B.oembedVerdict(404), 'bad'); assert.equal(B.oembedVerdict(200), 'ok'); assert.equal(B.oembedVerdict(503), 'unknown'); assert.equal(B.oembedVerdict(403), 'unknown'); assert.equal(B.oembedVerdict(429), 'unknown');
  const rows = [{ embed_url: 'https://www.youtube.com/embed/aaaaaaaaaaa' }, { embed_url: 'https://www.youtube.com/embed/bbbbbbbbbbb' }, { embed_url: 'https://x.co/a.mp4' }];
  assert.deepEqual(B.visible(rows, { aaaaaaaaaaa: 1 }).map((r) => r.embed_url), ['https://www.youtube.com/embed/bbbbbbbbbbb', 'https://x.co/a.mp4']);
});
test('one mute state drives a native <video> directly and a YouTube iframe by postMessage', () => {
  const video = { muted: false, volume: 0 };
  B.applyMute(video, true); assert.equal(video.muted, true);
  B.applyMute(video, false); assert.equal(video.muted, false); assert.equal(video.volume, 0.5);
  const sent = [];
  const frame = { contentWindow: { postMessage: (m) => sent.push(JSON.parse(m)) } };
  B.applyMute(frame, true); assert.deepEqual(sent.map((s) => s.func), ['mute']);
  sent.length = 0; B.applyMute(frame, false); assert.deepEqual(sent.map((s) => s.func), ['unMute', 'setVolume']);
});
test('blocked video: the next playable item in the same row is chosen, hidden ones skipped, none at the end', () => {
  const L = ['a', 'b', 'c', 'd'].map((c, i) => ({ id: 'r' + i, embed_url: 'https://www.youtube.com/embed/' + c.repeat(11) }));
  assert.equal(B.nextPlayable(L, L[0], { bbbbbbbbbbb: 1 }).id, 'r2');
  assert.equal(B.nextPlayable(L, L[1], {}).id, 'r2');
  assert.equal(B.nextPlayable(L, L[3], {}), null);
  assert.equal(B.nextPlayable(L, L[2], { ddddddddddd: 1 }), null);
});
test('cards: 16:9 video, 9:16 short, article cover; text escaped; date and byline only when the row has them', () => {
  const v = B.cardVideo({ id: 'r1', title: '<b>x</b>', creator_name: 'C', published_at: '2026-12-20T21:00:00Z', source_url: 'https://www.youtube.com/watch?v=hsOIJzJWf3w', embed_url: 'https://www.youtube.com/embed/hsOIJzJWf3w', thumbnail_url: 'https://i1.ytimg.com/vi/hsOIJzJWf3w/hqdefault.jpg' }, false);
  assert.match(v, /cb-vid/); assert.match(v, /&lt;b&gt;x&lt;\/b&gt;/); assert.match(v, /C · Dec 20, 2026/); assert.doesNotMatch(v, /<b>/);
  assert.match(B.cardVideo({ id: 'r2', title: 't', embed_url: 'https://www.youtube.com/embed/hsOIJzJWf3w' }, true), /cb-short/);
  const a = B.cardArticle({ title: 'T', artist_name: 'A', url: '/article/artist/a', image_url: '/i.jpg' });
  assert.match(a, /cb-art/); assert.match(a, /href="\/article\/artist\/a"/);
  assert.doesNotMatch(B.cardArticle({ title: 'T', url: '/x' }), / · /);
});
test('YouTube-mobile cards (Muse 12-22): duration badge, round channel avatar, title + grey meta; no duration or channel = no badge, no initial', () => {
  assert.equal(B.fmtDur(75), '1:15'); assert.equal(B.fmtDur(3725), '1:02:05'); assert.equal(B.fmtDur(9), '0:09'); assert.equal(B.fmtDur(null), ''); assert.equal(B.fmtDur(0), ''); assert.equal(B.fmtDur('x'), '');
  assert.equal(B.initial('  the Mix'), 'T'); assert.equal(B.initial(''), ''); assert.equal(B.initial(null), '');
  const v = B.cardVideo({ id: 'r1', title: 'T', creator_name: 'Dj Kai', duration_seconds: 125, published_at: '2026-12-20T21:00:00Z', embed_url: 'https://www.youtube.com/embed/hsOIJzJWf3w' });
  assert.match(v, /<span class="cb-dur">2:05<\/span>/); assert.match(v, /class="cb-av"[^>]*>D</); assert.match(v, /Dj Kai · Dec 20, 2026/); assert.match(v, /^<a class="cb-card cb-vid"/);   // the whole card is the link
  const bare = B.cardVideo({ id: 'r2', title: 'T', embed_url: 'https://www.youtube.com/embed/hsOIJzJWf3w' });
  assert.doesNotMatch(bare, /cb-dur/); assert.match(bare, /class="cb-av"[^>]*><\/span>/);
  const s = B.cardVideo({ id: 'r3', title: 'T', duration_seconds: 40, embed_url: 'https://www.youtube.com/embed/hsOIJzJWf3w' }, true);
  assert.match(s, /cb-short/); assert.match(s, /cb-dur">0:40/); assert.doesNotMatch(s, /cb-av/);
  assert.deepEqual(B.CHIPS, ['all', 'article', 'video', 'short']);
});
test('no customer-facing \"watch on YouTube\" fallback text anywhere in the module or page', () => {
  const src = fs.readFileSync(new URL('./pages/culture-browse.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /can.{0,8}t be played|Open on YouTube|Watch on YouTube/i);
  assert.doesNotMatch(HTML, /cb-blocked/);
});
test('page: Culture = Videos, Shorts, Articles only; no CREATE chip/stat; chips + skeleton + player exist; script loaded', () => {
  assert.doesNotMatch(HTML, /data-tp="create"/);
  assert.doesNotMatch(HTML, /class="stat photos"/);
  /* 12-22 (Joe, Muse's YouTube-mobile design): the clickable counters row is gone; chips are the ONLY filter; sections run Articles, Videos, Shorts (Joe 12-22 own words; pills All | Articles | Videos | Shorts) */
  assert.doesNotMatch(HTML, /class="stats"|class="stat |id="cbK[AVS]"/);
  assert.deepEqual([...HTML.matchAll(/class="cb-chip[^"]*"[^>]*data-ch="(\w+)"/g)].map((m) => m[1]), ['all', 'article', 'video', 'short']);
  assert.deepEqual([...HTML.matchAll(/id="(cbSec(?:Article|Video|Short))"/g)].map((m) => m[1]), ['cbSecArticle', 'cbSecVideo', 'cbSecShort']);
  assert.doesNotMatch(HTML.slice(HTML.indexOf('class="cb-chips"'), HTML.indexOf('id="cbSecArticle"')), /cb-n/);
  ['cbVideoGrid', 'cbShortRow', 'cbArtGrid', 'cbPlayer', 'cbMute'].forEach((id) => assert.match(HTML, new RegExp('id="' + id + '"')));
  assert.match(HTML, /<script src="\/assets\/js\/pages\/culture-browse\.js\?v=h[0-9a-f]{8}"><\/script>/);
  assert.match(HTML, /\.cb-vid \.cb-thumb,\.cb-sk\.cb-vid\{aspect-ratio:16\/9\}/);
  assert.match(HTML, /\.cb-short \.cb-thumb,\.cb-sk\.cb-short\{aspect-ratio:9\/16\}/);
});

test('verdicts expire: an oEmbed/player verdict hides only until its expiry; legacy 1 never expires', () => {
  const now = 1000000, bad = { a: now + 5, b: now - 5, c: 1 };
  assert.equal(B.isBad(bad, 'a', now), true); assert.equal(B.isBad(bad, 'b', now), false); assert.equal(B.isBad(bad, 'c', now), true); assert.equal(B.isBad(bad, 'z', now), false);
  assert.equal(B.TTL_OEMBED, 86400000); assert.ok(B.TTL_PLAYER > B.TTL_OEMBED);
  const rows = ['a', 'b'].map((c) => ({ embed_url: 'https://www.youtube.com/embed/' + c.repeat(11) }));
  assert.equal(B.visible(rows, { aaaaaaaaaaa: now + 5, bbbbbbbbbbb: now - 5 }, now).length, 1);
});
test('skeleton = final first view: 8 video cards, a Shorts row, 6 article cards, each with thumb + title + meta; heights are reserved in CSS', () => {
  const sec = (id) => HTML.slice(HTML.indexOf('id="' + id + '"'), HTML.indexOf('</div>', HTML.indexOf('id="' + id + '"')));
  assert.equal((sec('cbVideoGrid').match(/cb-skc/g) || []).length, 8);
  assert.equal((sec('cbArtGrid').match(/cb-skc/g) || []).length, 6);
  assert.ok((sec('cbShortRow').match(/cb-skc/g) || []).length >= 3);
  for (const id of ['cbVideoGrid', 'cbShortRow', 'cbArtGrid']) { const b = sec(id); assert.match(b, /cb-thumb cb-sk/); assert.match(b, /class="cb-t/); assert.match(b, /class="cb-m"/); }
  assert.match(HTML, /\.cb-t\{[^}]*height:calc\(2\*1\.3\*\.98rem\)/);
  assert.match(HTML, /\.cb-short \.cb-t\{[^}]*height:calc\(3\*1\.3\*\.86rem\)/);
  assert.match(HTML, /\.cb-t-art\{[^}]*height:calc\(2\*1\.25\*1rem\)/);
  assert.match(HTML, /\.cb-m\{[^}]*height:calc\(1\.3\*\.8rem\)/);
  assert.match(HTML, /\.cb-av\{[^}]*border-radius:50%/); assert.match(HTML, /\.cb-dur\{/);
  assert.match(HTML, /id="cbMoreVideo"[^>]*style="visibility:hidden;display:none"/);
});
test('tap: the oEmbed verdict is awaited BEFORE any iframe is mounted; a bad video is skipped silently and the next one plays', async () => {
  const { JSDOM } = createRequire(import.meta.url)('jsdom');
  const dom = new JSDOM('<!doctype html><body><section id="culBrowse"><div class="cb-chips"></div><div id="cbSecVideo"><div id="cbVideoGrid"></div><button id="cbMoreVideo"></button></div><div id="cbSecShort"><div id="cbShortRow"></div></div><div id="cbSecArticle"><div id="cbArtGrid"></div></div></section><div id="cbPlayer" hidden><span id="cbPlayerTitle"></span><button id="cbMute"></button><button id="cbClose"></button><div id="cbPlayerBody"></div></div></body>', { runScripts: 'outside-only', url: 'https://keepitil.com/culture/' });
  const w = dom.window, calls = [], mounted = [];
  const row = (c, i) => ({ id: 'r' + i, title: c, embed_url: 'https://www.youtube.com/embed/' + c.repeat(11), source_url: 'https://www.youtube.com/watch?v=' + c.repeat(11), published_at: '2026-12-20T00:00:00Z' });
  const videos = ['a', 'b', 'c'].map(row);
  let release;
  w.fetch = (url) => {
    if (/oembed/.test(url)) { calls.push(url); const bad = /aaaaaaaaaaa/.test(decodeURIComponent(url)); return new Promise((res) => { const go = () => res({ status: bad ? 404 : 200 }); if (bad) release = go; else go(); }); }
    const body = /videos\?/.test(url) ? (/is_short=eq.false/.test(url) ? videos : []) : [];
    return Promise.resolve({ ok: true, headers: { get: () => null }, json: () => Promise.resolve(body) });
  };
  new w.MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.tagName === 'IFRAME') mounted.push(n.src); }))).observe(w.document.getElementById('cbPlayerBody'), { childList: true });
  w.eval(fs.readFileSync(new URL('./pages/culture-browse.js', import.meta.url), 'utf8'));
  await new Promise((r) => setTimeout(r, 1800));   /* the 1.5 s cap on the pre-paint check passes with "a" still unanswered */
  const first = w.document.querySelector('#cbVideoGrid .cb-vid[data-id="aaaaaaaaaaa"]');
  assert.ok(first, 'card a painted while its verdict is pending');
  assert.equal(w.document.getElementById('cbSecShort').hidden, true, 'an empty section (no shorts) is hidden, never filled'); assert.equal(w.document.getElementById('cbSecArticle').hidden, true); assert.equal(w.document.getElementById('cbSecVideo').hidden, false);
  first.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(mounted.length, 0, 'no iframe while the verdict is pending');
  assert.equal(w.document.getElementById('cbPlayer').hidden, false, 'the sheet is already open (empty)');
  release();   /* YouTube answers 404 for "a" */
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(mounted.length, 1, 'exactly one iframe');
  assert.match(mounted[0], /embed\/bbbbbbbbbbb\?/, 'it is the NEXT video, never the bad one');
  assert.doesNotMatch(w.document.getElementById('cbPlayerBody').textContent, /\S/, 'no message in the player body');
  assert.ok(!w.document.querySelector('.cb-vid[data-id="aaaaaaaaaaa"]'), 'the bad card was removed');
});

function harness(fetchImpl) {
  const { JSDOM } = createRequire(import.meta.url)('jsdom');
  const dom = new JSDOM('<!doctype html><body><section id="culBrowse"><div id="cbSecVideo"><div id="cbVideoGrid"></div><button id="cbMoreVideo"></button></div><div id="cbSecShort"><div id="cbShortRow"></div></div><div id="cbSecArticle"><div id="cbArtGrid"></div></div></section><div id="cbPlayer" hidden><span id="cbPlayerTitle"></span><button id="cbMute"></button><button id="cbClose"></button><div id="cbPlayerBody"></div></div></body>', { runScripts: 'outside-only', url: 'https://keepitil.com/culture/' });
  const w = dom.window;
  const row = (c, i) => ({ id: 'r' + i, title: c, embed_url: 'https://www.youtube.com/embed/' + c.repeat(11), source_url: 'https://www.youtube.com/watch?v=' + c.repeat(11), published_at: '2026-12-20T00:00:00Z' });
  const videos = ['a', 'b'].map(row);
  w.fetch = (url) => (/oembed/.test(url) ? fetchImpl(url) : Promise.resolve({ ok: true, headers: { get: () => null }, json: () => Promise.resolve(/videos\?/.test(url) && /is_short=eq.false/.test(url) ? videos : []) }));
  return w;
}
const tap = (w, id) => w.document.querySelector('#cbVideoGrid .cb-vid[data-id="' + id.repeat(11) + '"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('hung verdict: the sheet is not left empty, the iframe mounts as unknown by 2 s, starting muted with a "Tap for sound" button that turns sound on', async () => {
  const w = harness(() => new Promise(() => {}));   /* oEmbed never answers */
  w.eval(fs.readFileSync(new URL('./pages/culture-browse.js', import.meta.url), 'utf8'));
  await wait(1700);   /* the 1.5 s cap on the pre-paint check */
  tap(w, 'a');
  await wait(100);
  assert.equal(w.document.querySelector('#cbPlayerBody iframe'), null, 'still waiting at 0.1 s');
  await wait(2100);
  const f = w.document.querySelector('#cbPlayerBody iframe');
  assert.ok(f, 'mounted by 2 s');
  assert.match(f.src, /embed\/aaaaaaaaaaa\?/); assert.match(f.src, /mute=1/);
  assert.equal(w.document.getElementById('cbMute').textContent, 'Tap for sound');
  const sent = []; Object.defineProperty(f, 'contentWindow', { value: { postMessage: (m) => sent.push(JSON.parse(m).func) } });
  f.dispatchEvent(new w.Event('load'));   /* the iframe load handler must keep a soft-muted mount muted */
  assert.ok(!sent.includes('unMute'), 'load did not unmute: ' + sent);
  sent.length = 0;
  w.document.getElementById('cbMute').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(sent, ['unMute', 'setVolume']); assert.equal(w.document.getElementById('cbMute').textContent, 'Sound on');
}, { timeout: 10000 });

test('verdict already cached ok: the iframe is created SYNCHRONOUSLY inside the tap (iOS gesture), unmuted', async () => {
  const w = harness(() => Promise.resolve({ status: 200 }));
  w.eval(fs.readFileSync(new URL('./pages/culture-browse.js', import.meta.url), 'utf8'));
  await wait(400);   /* pre-paint check answered 200 and cached it */
  tap(w, 'a');
  const f = w.document.querySelector('#cbPlayerBody iframe');   /* no await between the tap and this read */
  assert.ok(f, 'mounted in the same task as the tap');
  assert.match(f.src, /mute=0/);
  assert.equal(w.document.getElementById('cbMute').textContent, 'Sound on');
});

test('A -> B -> A: the FIRST open of A answers late and must not act on the latest watch of the same row (generation, not row identity)', async () => {
  const w = harness(() => new Promise(() => {}));   /* oEmbed never answers: only the 2 s cap speaks */
  w.eval(fs.readFileSync(new URL('./pages/culture-browse.js', import.meta.url), 'utf8'));
  await wait(1700);
  tap(w, 'a'); await wait(1500);                     /* first A: its 2 s cap is about to fire */
  tap(w, 'b'); await wait(100);
  tap(w, 'a');                                         /* same row object again: the latest watch */
  await wait(600);                                     /* first A's cap fires now (2.0 s after its tap); the latest A is still waiting */
  assert.equal(w.document.querySelector('#cbPlayerBody iframe'), null, 'a stale open of A must not mount or drop anything');
  assert.equal(w.document.getElementById('cbPlayer').hidden, false);
  await wait(1700);                                    /* the latest A reaches its own cap */
  assert.match(w.document.querySelector('#cbPlayerBody iframe').src, /embed\/aaaaaaaaaaa\?/, 'the latest open mounts on its own verdict');
}, { timeout: 15000 });
