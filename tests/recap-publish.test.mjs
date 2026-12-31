// recap-publish: what may become public, against a fake fetch. No network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePublish, checkJpeg, MAX_BYTES } from '../supabase/functions/recap-publish/publish.mjs';

/* the smallest thing shaped like a JPEG: SOI, a frame header, a scan header, two data bytes, EOI */
const jpeg = (w = 800, h = 600, { sof = 0xc0, precision = 8, parts = 3 } = {}) => new Uint8Array([0xff, 0xd8,
  0xff, sof, 0, 17, precision, h >> 8, h & 255, w >> 8, w & 255, parts, 1, 34, 0, 2, 17, 1, 3, 17, 1,
  0xff, 0xda, 0, 12, 3, 1, 0, 2, 17, 3, 17, 0, 63, 0,
  0x12, 0x34, 0xff, 0xd9]);
const ADM = '99999999-9999-9999-9999-999999999999';
const ENV = { SUPABASE_URL: 'https://x.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'srv' };
const COPY = ADM + '/event-recaps/c.jpg';
const res = (body, status = 200) => new Response(body instanceof Uint8Array ? body : JSON.stringify(body), { status });
function world(o = {}) {
  const w = Object.assign({ user: ADM, claim: { ok: true, path: 'recap/o/night/a.jpg' }, file: jpeg(), publish: { ok: true, copy: COPY }, upload: 200, published: { ok: true }, abort: { ok: true, published: false } }, o);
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
    const r = await handlePublish(new Request('https://f.test', { method: 'POST', headers: auth ? { authorization: auth } : {}, body: JSON.stringify(body) }), ENV, fetch);
    return [r.status, await r.json()];
  };
  return { run, calls, steps: () => calls.map((c) => c.step), public: () => calls.filter((c) => c.step.startsWith('POST chat-images/')) };
}

test('only a whole, sanely sized JPEG passes, judged by its bytes', () => {
  assert.deepEqual(checkJpeg(jpeg()), { ok: true, width: 800, height: 600 });
  assert.equal(checkJpeg(jpeg(1600, 1600, { sof: 0xc2, parts: 1 })).ok, true);
  const why = (b) => checkJpeg(b).why;
  assert.equal(why(new TextEncoder().encode('<svg onload=alert(1)>')), 'not_jpeg');
  assert.equal(why(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])), 'not_jpeg');
  assert.equal(why(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), 'not_jpeg', 'markers only');
  assert.equal(why(new Uint8Array([...jpeg(), 0x3c, 0x68])), 'not_jpeg', 'something appended');
  assert.equal(why(jpeg().slice(0, -2)), 'not_jpeg', 'cut off');
  assert.equal(why(jpeg(800, 600, { precision: 12 })), 'not_jpeg');
  assert.equal(why(jpeg(800, 600, { sof: 0xc9 })), 'not_jpeg');
  assert.equal(why(jpeg(1601, 10)), 'dimensions'); assert.equal(why(jpeg(10, 30000)), 'dimensions'); assert.equal(why(jpeg(0, 10)), 'dimensions');
  assert.equal(why(new Uint8Array(MAX_BYTES + 1)), 'size'); assert.equal(why(new Uint8Array(0)), 'size');
});
test('a good photo: claimed as the admin, checked, approved, then the checked bytes go public and the private file is removed', async () => {
  const w = world(); assert.deepEqual(await w.run(), [200, { ok: true }]);
  assert.deepEqual(w.steps(), ['user', 'claim', 'GET event-media/recap/o/night/a.jpg', 'publish', 'POST chat-images/' + COPY, 'published', 'DELETE event-media/recap/o/night/a.jpg']);
  assert.equal(w.calls[1].init.headers.Authorization, 'Bearer jwt', 'the database decides who is an admin');
  assert.equal(w.calls[3].init.headers.Authorization, 'Bearer srv');
  assert.deepEqual(w.public()[0].init.body, jpeg());
});
test('nothing is written anywhere public unless the approval succeeded', async () => {
  for (const [o, body, auth] of [[{}, { id: 5 }, null], [{ user: null }], [{}, { id: '5' }], [{ claim: { error: 'forbidden' } }], [{ claim: null }], [{ claim: 'lost' }],
    [{ file: null }], [{ file: new TextEncoder().encode('not a photo') }], [{ file: jpeg(4000, 10) }], [{ publish: { error: 'claimed' } }], [{ publish: 'lost' }]]) {
    const w = world(o); const [, j] = await w.run(body, auth === null ? '' : 'Bearer jwt');
    assert.ok(j.error, JSON.stringify(o)); assert.equal(w.public().length, 0, JSON.stringify(o));
    assert.ok(!w.steps().some((s) => s.startsWith('DELETE')), 'the private photo is kept');
  }
  const bad = world({ file: jpeg(4000, 10) }); assert.deepEqual((await bad.run())[1], { error: 'bad_image', why: 'dimensions' }); assert.ok(!bad.steps().includes('publish'));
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
