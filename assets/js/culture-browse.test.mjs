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
test('blocked videos: player error 100/101/150 and oEmbed 401/403/404 hide; 200 ok; 5xx unknown (kept)', () => {
  [100, 101, 150, '150'].forEach((c) => assert.equal(B.isBlockedCode(c), true));
  [2, 5, 0, undefined].forEach((c) => assert.equal(B.isBlockedCode(c), false));
  assert.equal(B.oembedVerdict(401), 'bad'); assert.equal(B.oembedVerdict(404), 'bad'); assert.equal(B.oembedVerdict(200), 'ok'); assert.equal(B.oembedVerdict(503), 'unknown');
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
test('no customer-facing \"watch on YouTube\" fallback text anywhere in the module or page', () => {
  const src = fs.readFileSync(new URL('./pages/culture-browse.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /can.{0,8}t be played|Open on YouTube|Watch on YouTube/i);
  assert.doesNotMatch(HTML, /cb-blocked/);
});
test('page: Culture = Videos, Shorts, Articles only; no CREATE chip/stat; chips + skeleton + player exist; script loaded', () => {
  assert.doesNotMatch(HTML, /data-tp="create"/);
  assert.doesNotMatch(HTML, /class="stat photos"/);
  ['article', 'video', 'short'].forEach((k) => assert.match(HTML, new RegExp('class="stat \\w+" [^>]*data-ch="' + k + '"')));
  assert.deepEqual([...HTML.matchAll(/class="cb-chip[^"]*"[^>]*data-ch="(\w+)"/g)].map((m) => m[1]), ['all', 'video', 'short', 'article']);
  ['cbVideoGrid', 'cbShortRow', 'cbArtGrid', 'cbPlayer', 'cbMute'].forEach((id) => assert.match(HTML, new RegExp('id="' + id + '"')));
  assert.match(HTML, /<script src="\/assets\/js\/pages\/culture-browse\.js\?v=h[0-9a-f]{8}"><\/script>/);
  assert.match(HTML, /\.cb-vid \.cb-thumb,\.cb-sk\.cb-vid\{aspect-ratio:16\/9\}/);
  assert.match(HTML, /\.cb-short \.cb-thumb,\.cb-sk\.cb-short\{aspect-ratio:9\/16\}/);
});
