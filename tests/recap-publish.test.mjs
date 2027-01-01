// recap-publish: what may become public, against a fake fetch. No network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import jpegjs from 'jpeg-js';
import { handlePublish, checkJpeg, cleanJpeg, MAX_BYTES, MAX_SIDE } from '../supabase/functions/recap-publish/publish.mjs';

/* the smallest thing shaped like a JPEG: SOI, a frame header, a scan header, two data bytes, EOI */
const jpeg = (w = 800, h = 600, { sof = 0xc0, precision = 8, parts = 3 } = {}) => new Uint8Array([0xff, 0xd8,
  0xff, sof, 0, 17, precision, h >> 8, h & 255, w >> 8, w & 255, parts, 1, 34, 0, 2, 17, 1, 3, 17, 1,
  0xff, 0xda, 0, 12, 3, 1, 0, 2, 17, 3, 17, 0, 63, 0,
  0x12, 0x34, 0xff, 0xd9]);
/* a real photo */
function photo(w = 64, h = 48) { const data = Buffer.alloc(w * h * 4); for (let i = 0; i < data.length; i++) data[i] = (i * 7) % 251; return new Uint8Array(jpegjs.encode({ data, width: w, height: h }, 90).data); }
const scanStart = (b) => { const at = Buffer.from(b).indexOf(Buffer.from([0xff, 0xda])); return at + 2 + ((b[at + 2] << 8) | b[at + 3]); };
const cutScan = (b, keep) => { const s = scanStart(b); return new Uint8Array([...b.slice(0, s + Math.floor((b.length - 2 - s) * keep)), 0xff, 0xd9]); };
const ADM = '99999999-9999-9999-9999-999999999999';
const ENV = { SUPABASE_URL: 'https://x.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'srv' };
const TOKEN = '33333333-3333-3333-3333-333333333333';
const COPY = ADM + '/event-recaps/' + TOKEN + '.jpg';
const res = (body, status = 200) => new Response(body instanceof Uint8Array ? body : JSON.stringify(body), { status });
function world(o = {}) {
  const w = Object.assign({ user: ADM, claim: { ok: true, path: 'recap/o/night/a.jpg', token: TOKEN }, file: photo(), publish: { ok: true, copy: COPY }, upload: 200, published: { ok: true }, abort: { ok: true, published: false } }, o);
  const calls = [];
  const fetch = async (url, init = {}) => {
    const p = url.slice(ENV.SUPABASE_URL.length), method = init.method || 'GET';
    const step = p === '/auth/v1/user' ? 'user' : p.startsWith('/rest/v1/rpc/') ? p.slice('/rest/v1/rpc/kil_recap_'.length) : method + ' ' + p.slice('/storage/v1/object/'.length);
    calls.push({ step, init });
    if (step === 'user') return w.user ? res({ id: w.user }) : res({}, 401);
    if (step.startsWith('GET event-media/')) return w.file ? res(w.file) : res({}, 404);
    if (step.startsWith('POST chat-images/')) return res({}, w.upload);
    if (step.startsWith('DELETE ')) return res({});
    if (w[step] === 'lost') throw new Error('connection lost');
    return res(w[step]);
  };
  const run = async (body = { id: 5 }, auth = 'Bearer jwt') => {
    const r = await handlePublish(new Request('https://f.test', { method: 'POST', headers: auth ? { authorization: auth } : {}, body: JSON.stringify(body) }), ENV, fetch, jpegjs);
    return [r.status, await r.json()];
  };
  return { run, calls, steps: () => calls.map((c) => c.step), public: () => calls.filter((c) => c.step.startsWith('POST chat-images/')) };
}

test('only a whole, sanely sized JPEG passes, judged by its bytes', () => {
  assert.deepEqual(checkJpeg(jpeg()), { ok: true, width: 800, height: 600, clean: jpeg() });
  assert.equal(checkJpeg(jpeg(1200, 1200, { sof: 0xc2, parts: 1 })).ok, true);
  const why = (b) => checkJpeg(b).why;
  assert.equal(why(new TextEncoder().encode('<svg onload=alert(1)>')), 'not_jpeg');
  assert.equal(why(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])), 'not_jpeg');
  assert.equal(why(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), 'not_jpeg', 'markers only');
  assert.equal(why(new Uint8Array([...jpeg(), 0x3c, 0x68])), 'not_jpeg', 'something appended');
  assert.equal(why(jpeg().slice(0, -2)), 'not_jpeg', 'cut off');
  assert.equal(why(jpeg(800, 600, { precision: 12 })), 'not_jpeg');
  assert.equal(why(jpeg(800, 600, { sof: 0xc9 })), 'not_jpeg');
  assert.equal(why(jpeg(1201, 10)), 'dimensions'); assert.equal(why(jpeg(10, 30000)), 'dimensions'); assert.equal(why(jpeg(0, 10)), 'dimensions');
  assert.equal(why(new Uint8Array(MAX_BYTES + 1)), 'size'); assert.equal(why(new Uint8Array(0)), 'size');
});
test('the real decode refuses a shaped-like-a-JPEG fake, cut-off and broken data, and oversize pictures', () => {
  assert.equal(checkJpeg(jpeg()).ok, true, 'the structure check alone accepted this');
  assert.deepEqual(cleanJpeg(jpeg(), jpegjs), { ok: false, why: 'not_jpeg' });
  const good = photo(); const out = cleanJpeg(good, jpegjs); assert.deepEqual([out.ok, out.width, out.height], [true, 64, 48]);
  for (const keep of [0.99, 0.5, 0.05, 0]) assert.equal(cleanJpeg(cutScan(good, keep), jpegjs).ok, false, 'cut to ' + keep);
  assert.equal(cleanJpeg(good.slice(0, good.length - 20), jpegjs).ok, false, 'no end marker');
  const noTables = Buffer.from(good); noTables[noTables.indexOf(Buffer.from([0xff, 0xc4])) + 1] = 0xfe; assert.equal(cleanJpeg(new Uint8Array(noTables), jpegjs).ok, false, 'a table turned into a comment');
  assert.equal(cleanJpeg(photo(1201, 8), jpegjs).why, 'dimensions');
  assert.equal(cleanJpeg(photo(1200, 1200), jpegjs).ok, true, 'the largest allowed picture fits the memory cap');
});
test('data hidden after the last pixel does not survive', () => {
  const good = photo(); const stuffed = new Uint8Array([...good.slice(0, -2), ...Buffer.from('HIDDEN-PAYLOAD'.repeat(20)), 0xff, 0xd9]);
  const out = cleanJpeg(stuffed, jpegjs); assert.equal(out.ok, true); assert.ok(!Buffer.from(out.clean).includes('HIDDEN'));
});
test('a good photo: claimed as the admin, decoded, approved with the attempt token, then the re-encoded bytes go public and the private file is removed', async () => {
  const w = world(); assert.deepEqual(await w.run(), [200, { ok: true }]);
  assert.deepEqual(w.steps(), ['user', 'claim', 'GET event-media/recap/o/night/a.jpg', 'publish', 'POST chat-images/' + COPY, 'published', 'DELETE event-media/recap/o/night/a.jpg']);
  assert.equal(w.calls[1].init.headers.Authorization, 'Bearer jwt', 'the database decides who is an admin');
  for (const at of [3, 5]) { assert.equal(w.calls[at].init.headers.Authorization, 'Bearer srv'); assert.deepEqual(JSON.parse(w.calls[at].init.body), { p_id: 5, p_token: TOKEN, p_admin: ADM }); }
  assert.deepEqual(w.public()[0].init.body, cleanJpeg(photo(), jpegjs).clean);
});
test('nothing is written anywhere public unless the approval succeeded, and the claim is given up for a retry', async () => {
  for (const [o, body, auth] of [[{}, { id: 5 }, null], [{ user: null }], [{}, { id: '5' }], [{ claim: { error: 'claimed' } }], [{ claim: null }], [{ claim: 'lost' }],
    [{ file: null }], [{ file: new TextEncoder().encode('not a photo') }], [{ file: jpeg() }], [{ file: cutScan(photo(), 0.5) }], [{ file: photo(1201, 8) }],
    [{ publish: { error: 'forbidden' } }], [{ publish: { error: 'not_eligible' } }], [{ publish: 'lost' }]]) {
    const w = world(o); const [, j] = await w.run(body, auth === null ? '' : 'Bearer jwt');
    assert.ok(j.error, JSON.stringify(Object.keys(o))); assert.equal(w.public().length, 0);
    assert.ok(!w.steps().some((s) => s.startsWith('DELETE')), 'the private photo is kept');
    const claimed = w.steps().includes('claim') && !('claim' in o);
    assert.equal(w.steps().includes('abort'), claimed, 'released exactly when this run holds the claim');
  }
});
test('a failure after approval deletes the public copy; a lost answer is checked first', async () => {
  for (const o of [{ upload: 500 }, { published: { error: 'not_waiting' } }, { published: 'lost' }]) {
    const w = world(o); const [, j] = await w.run(); assert.ok(j.error);
    assert.deepEqual(w.steps().slice(-2), ['abort', 'DELETE chat-images/' + COPY], JSON.stringify(o));
  }
  const committed = world({ published: 'lost', abort: { ok: true, published: true } });
  assert.deepEqual(await committed.run(), [200, { ok: true }]); assert.ok(!committed.steps().includes('DELETE chat-images/' + COPY));
  const unsure = world({ published: 'lost', abort: 'lost' });
  assert.ok((await unsure.run())[1].error); assert.ok(!unsure.steps().some((s) => s.startsWith('DELETE')), 'left for the review list, which only deletes what nothing shows');
});

/* a real, decodable photo carrying everything a phone or an editor might leave in it */
const segment = (marker, text) => { const t = Buffer.from(text, 'latin1'); return Buffer.concat([Buffer.from([0xff, marker, (t.length + 2) >> 8, (t.length + 2) & 255]), t]); };
function photoWithMetadata() {
  const data = Buffer.alloc(32 * 24 * 4); for (let i = 0; i < data.length; i++) data[i] = (i * 7) % 251;
  const real = jpegjs.encode({ data, width: 32, height: 24 }, 90).data;
  const extra = [segment(0xe1, 'Exif\0\0MM\0*GPSLatitude=37.7749;GPSLongitude=-122.4194'), segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>GPS</x:xmpmeta>'),
    segment(0xe2, 'ICC_PROFILE\0secret-serial'), segment(0xed, 'Photoshop 3.0\0city'), segment(0xe0, 'JFXX\0thumbnail-GPS'), segment(0xfe, 'taken at home')];
  return new Uint8Array(Buffer.concat([real.subarray(0, 2), ...extra, real.subarray(2)]));
}
const has = (b, word) => Buffer.from(b).includes(word);
test('GPS EXIF in, none out, and the published picture decodes to the same pixels', async () => {
  const original = photoWithMetadata();
  for (const word of ['Exif', 'GPSLatitude', '-122.4194']) assert.ok(has(original, word), 'the input really carries ' + word);
  const w = world({ file: original }); assert.deepEqual(await w.run(), [200, { ok: true }]);
  const out = w.public()[0].init.body;
  for (const word of ['Exif', 'GPS', '-122.4194', 'xmpmeta', 'ICC_PROFILE', 'Photoshop', 'thumbnail', 'taken at home']) assert.ok(!has(out, word), word + ' was published');
  for (let i = 0; i + 1 < out.length; i++) if (out[i] === 0xff) assert.ok(!((out[i + 1] >= 0xe1 && out[i + 1] <= 0xef) || out[i + 1] === 0xfe), 'an APPn or comment marker is left');
  const a = jpegjs.decode(cleanJpeg(original, jpegjs).clean), b = jpegjs.decode(out);
  assert.deepEqual([b.width, b.height], [32, 24]); assert.deepEqual(Buffer.from(b.data), Buffer.from(a.data));
  const o = jpegjs.decode(original); let off = 0; for (let i = 0; i < o.data.length; i++) off = Math.max(off, Math.abs(o.data[i] - b.data[i])); assert.ok(off < 120, 'recognisably the same picture: ' + off);
});
test('the JFIF header loses its thumbnail, and metadata between scans is dropped too', () => {
  const thumb = segment(0xe0, 'JFIF\0\x01\x02\x01\x00\x48\x00\x48\x01\x01GPS');
  const base = jpeg(); const withThumb = new Uint8Array(Buffer.concat([base.slice(0, 2), thumb, base.slice(2)]));
  const t = checkJpeg(withThumb).clean; assert.ok(has(t, 'JFIF')); assert.ok(!has(t, 'GPS')); assert.equal(t.length, base.length + 18);
  const scan = base.slice(21, -2);   // a second scan, with a comment and EXIF in front of it
  const two = new Uint8Array(Buffer.concat([base.slice(0, -2), segment(0xfe, 'GPS'), segment(0xe1, 'Exif\0\0GPS'), scan, base.slice(-2)]));
  assert.deepEqual(checkJpeg(two).clean, new Uint8Array(Buffer.concat([base.slice(0, -2), scan, base.slice(-2)])));
  assert.equal(checkJpeg(new Uint8Array(Buffer.concat([base, segment(0xe1, 'Exif\0\0GPS'), base.slice(-2)]))).ok, false, 'nothing may follow the end of the picture');
});
test('the page shrinks to the same size the server accepts', () => {
  const page = fs.readFileSync(new URL('../assets/js/kil-recap.js', import.meta.url), 'utf8');
  assert.equal(MAX_SIDE, 1200);
  assert.match(page, new RegExp(`Math\\.min\\(1, ${MAX_SIDE} / Math\\.max\\(img\\.width, img\\.height\\)\\)`));
});
