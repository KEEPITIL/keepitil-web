// KEEPITIL 2.0 T7 client (kil-recap.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const Recap = require('./kil-recap.js');
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
function setup(get, more = {}, { uploadError, hold } = {}) {
  const dom = new JSDOM('<section id="h" hidden></section>'); const calls = [], uploads = [], revoked = [];
  const who = { id: 'u1', listeners: [] };
  const session = () => ({ data: { session: who.id ? { user: { id: who.id } } : null } });
  const become = (id) => { who.id = id; who.listeners.forEach((f) => f(id ? 'SIGNED_IN' : 'SIGNED_OUT', session().data.session)); };
  const sb = {
    rpc: (n, a) => {
      calls.push([n, a]); uploads.push('rpc ' + n);
      const answer = n in more ? more[n] : n === 'kil_recap_get' ? get : { ok: true };
      return Promise.resolve(hold ? hold(n, answer) : answer).then((data) => ({ data: typeof data === 'function' ? data(who.id) : data }));
    },
    functions: { invoke: (n, o) => { calls.push(['fn ' + n, o.body]); uploads.push('fn ' + n); return Promise.resolve('fn' in more ? more.fn : { data: { ok: true } }); } },
    auth: { getSession: () => Promise.resolve(session()), onAuthStateChange: (f) => who.listeners.push(f) },
    storage: { from: (bucket) => ({
      upload: (p) => { uploads.push(bucket + ':' + p); return Promise.resolve(uploadError === bucket ? { error: {} } : {}); }, getPublicUrl: (p) => ({ data: { publicUrl: 'https://s.test/' + p } }),
      download: (p) => { uploads.push(bucket + ' get ' + p); return Promise.resolve({ data: p }); }, remove: (p) => { uploads.push(bucket + ' rm ' + p[0]); return Promise.resolve({}); } }) },
  };
  const URL = { createObjectURL: (d) => 'blob:' + d, revokeObjectURL: (u) => revoked.push(u) };
  const host = dom.window.document.getElementById('h'); const followed = [];
  const click = async (text) => { [...host.querySelectorAll('button')].find((x) => x.textContent === text).click(); await flush(); };
  const pick = async () => { const f = host.querySelector('input[type=file]'); Object.defineProperty(f, 'files', { value: [{ name: 'a.jpg' }] }); f.dispatchEvent(new dom.window.Event('change')); await flush(); };
  const steps = () => uploads.filter((x) => !/^rpc kil_recap_(get|queue)$/.test(x) && !/ get recap\//.test(x));
  return { dom, host, who, calls, uploads, followed, revoked, become, click, pick, steps,
    review: async () => { await Recap.queue(host, sb, { URL }); await flush(); },
    run: async () => { await Recap.mount(host, sb, 'night', { URL, shrink: (f) => f, follow: { init: (n) => followed.push(n.getAttribute('data-kil-follow-artist')) } }); await flush(); } };
}
test('flag not switched on: no call', async () => {
  globalThis.KIL_FLAGS = {}; const t = setup({ ok: true }); await t.run(); assert.equal(t.calls.length, 0);
});
test('a visitor sees nothing without a playlist; with one, the link and a follow button', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  const none = setup({ ok: true, follow: 'ana' }); await none.run(); assert.equal(none.host.hidden, true);
  const t = setup({ ok: true, follow: 'ana', playlist_url: 'https://x.test/p' }); await t.run();
  assert.equal(t.host.hidden, false); assert.equal(t.host.querySelector('a').rel, 'noopener noreferrer'); assert.deepEqual(t.followed, ['ana']); assert.equal(t.host.querySelector('input'), null);
});
test('the organizer uploads into their own PRIVATE recap folder and records it for review', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  const t = setup({ ok: true, can_edit: true, photos: [] }); await t.run(); t.uploads.length = 0; await t.pick();
  assert.match(t.uploads[0], /^event-media:recap\/u1\/night\/\d+-[a-z0-9]+\.jpg$/); assert.equal(t.uploads.filter((x) => x.includes(':')).length, 1, 'nothing goes to the public bucket');
  assert.deepEqual(t.calls.find((c) => c[0] === 'kil_recap_add')[1], { p_slug: 'night', p_path: t.uploads[0].slice('event-media:'.length) });
  assert.match(t.host.textContent, /Waiting for review/);
});
const waiting = [{ id: 5, url: 'recap/o/a.jpg', status: 'pending_upload' }];
const COPY = 'u1/event-recaps/';
test('only an admin gets Approve; it asks the server to publish and the browser writes nothing', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  const t = setup({ ok: true, can_review: true, photos: waiting }); await t.run();
  assert.equal(t.host.querySelector('img').src, 'blob:recap/o/a.jpg');
  t.uploads.length = 0; await t.click('Approve');
  assert.deepEqual(t.calls.find((c) => c[0] === 'fn recap-publish')[1], { id: 5 });
  assert.deepEqual(t.steps(), ['fn recap-publish']);
  const o = setup({ ok: true, can_edit: true, photos: waiting }); await o.run(); assert.doesNotMatch(o.host.textContent, /Approve/);
});
test('a refused or failed publish is said plainly and nothing is uploaded from the browser', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  for (const [fn, words] of [[{ data: { error: 'bad_image' } }, /not a usable photo/], [{ data: { error: 'claimed' } }, /already being published/], [{ error: { message: 'x' } }, /did not go through/]]) {
    const t = setup({ ok: true, can_review: true, photos: waiting }, { fn }); await t.run(); t.uploads.length = 0; await t.click('Approve');
    assert.match(t.host.textContent, words); assert.deepEqual(t.steps(), ['fn recap-publish']);
  }
});
test('a photo the server will not record is deleted from the private bucket', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  for (const answer of [{ error: 'too_many' }, null]) {
    const t = setup({ ok: true, can_edit: true, photos: [] }, { kil_recap_add: answer }); await t.run(); await t.pick();
    const path = t.calls.find((c) => c[0] === 'kil_recap_add')[1].p_path;
    assert.ok(t.uploads.includes('event-media rm ' + path), JSON.stringify(answer));
  }
  const ok = setup({ ok: true, can_edit: true, photos: [] }); await ok.run(); await ok.pick(); assert.ok(!ok.uploads.some((x) => x.includes(' rm ')));
});
test('account switch or sign-out: previews are revoked, the old list goes, a late answer for the old account is dropped', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  const rows = [{ id: 7, url: 'recap/o/b.jpg', status: 'pending_upload', slug: 'night', title: 'Night' }];
  const t = setup(null, { kil_recap_queue: (u) => u === 'u1' ? { ok: true, rows } : { error: 'forbidden' } }); await t.review();
  assert.equal(t.host.querySelector('img').src, 'blob:recap/o/b.jpg');
  t.become('u2'); assert.equal(t.host.querySelector('img'), null, 'gone at once'); assert.deepEqual(t.revoked, ['blob:recap/o/b.jpg']); await flush();
  assert.match(t.host.textContent, /team account/); assert.equal(t.host.querySelector('button'), null);
  t.become('u1'); await flush(); assert.ok(t.host.querySelector('img'));
  t.become(''); assert.equal(t.host.querySelector('img'), null); await flush(); assert.equal(t.revoked.length, 2);
  let release; let first = true;
  const slow = setup(null, { kil_recap_queue: (u) => u === 'u1' ? { ok: true, rows } : { error: 'forbidden' } }, { hold: (n, a) => { if (!first) return a; first = false; return new Promise((r) => { release = () => r({ ok: true, rows }); }); } });
  const done = slow.review(); await flush(); slow.become('u2'); await flush(); release(); await done; await flush();
  assert.equal(slow.host.querySelector('button'), null, 'the first account’s list never appears'); assert.match(slow.host.textContent, /team account/);
});
test('a session cleared without telling this client (site menu in another tab) still empties the queue and revokes previews', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  const rows = [{ id: 7, url: 'recap/o/b.jpg', status: 'pending_upload', slug: 'night', title: 'Night' }];
  const t = setup(null, { kil_recap_queue: (u) => u === 'u1' ? { ok: true, rows } : { error: 'forbidden' } }); await t.review();
  const win = t.dom.window; assert.ok(t.host.querySelector('img'));
  win.dispatchEvent(new win.StorageEvent('storage', { key: 'kil-theme', newValue: null })); assert.ok(t.host.querySelector('img'), 'other keys are ignored');
  t.who.id = ''; win.dispatchEvent(new win.StorageEvent('storage', { key: 'sb-ovmqtzjfpzrbzrlkxwgw-auth-token', newValue: null }));
  assert.equal(t.host.querySelector('img'), null, 'gone at once'); assert.deepEqual(t.revoked, ['blob:recap/o/b.jpg']); await flush();
  assert.equal(t.host.querySelector('button'), null); assert.match(t.host.textContent, /team account/);
  const s = setup(null, { kil_recap_queue: (u) => u === 'u1' ? { ok: true, rows } : { error: 'forbidden' } }); await s.review();
  s.who.id = ''; s.dom.window.dispatchEvent(new s.dom.window.Event('pageshow')); await flush();
  assert.equal(s.host.querySelector('button'), null); assert.equal(s.revoked.length, 1);
});
test('Remove on an approved photo deletes the public copy; the review list retries unfinished deletions', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  const t = setup({ ok: true, can_edit: true, photos: [{ id: 6, url: 'https://s.test/a.jpg', status: 'published' }] }, { kil_recap_remove: { ok: true, path: null, public_path: COPY + 'p.jpg' } });
  await t.run(); await t.click('Remove'); assert.deepEqual(t.steps(), ['rpc kil_recap_remove', 'chat-images rm ' + COPY + 'p.jpg']);
  const q = setup(null, { kil_recap_queue: { ok: true, rows: [], stale: [COPY + 'old.jpg'] } }); await q.review(); assert.deepEqual(q.steps(), ['chat-images rm ' + COPY + 'old.jpg']);
});
test('the review list: admins see every waiting photo with its event; others are told to sign in', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  const t = setup(null, { kil_recap_queue: { ok: true, rows: [{ id: 7, url: 'recap/o/b.jpg', status: 'pending_upload', slug: 'night', title: 'Night' }] }, kil_recap_remove: { ok: true, path: 'recap/o/b.jpg' } });
  await t.review(); assert.equal(t.host.querySelector('a').getAttribute('href'), '/event?e=night');
  [...t.host.querySelectorAll('button')].find((b) => b.textContent === 'Remove').click(); await flush();
  assert.ok(t.uploads.includes('event-media rm recap/o/b.jpg'));
  const no = setup(null, { kil_recap_queue: { error: 'forbidden' } }); await no.review(); assert.match(no.host.textContent, /team account/);
  const html = fs.readFileSync(new URL('../../recap-review.html', import.meta.url), 'utf8');
  assert.match(html, /noindex,nofollow/); assert.match(html, /id="recap-queue"/); assert.match(html, /kil-recap\.js\?v=h[0-9a-f]{8}/); assert.doesNotMatch(html, /eventRecap/);
});
test('slug from either event URL; event.html loads the script and does not switch it on', () => {
  assert.equal(Recap.slugOf({ search: '?e=Night-1' }), 'night-1'); assert.equal(Recap.slugOf({ search: '', pathname: '/event/night/' }), 'night'); assert.equal(Recap.slugOf({ pathname: '/event' }), '');
  const html = fs.readFileSync(new URL('../../event.html', import.meta.url), 'utf8');
  assert.match(html, /kil-recap\.js\?v=h[0-9a-f]{8}/); assert.match(html, /id="ev-recap" hidden/); assert.doesNotMatch(html, /eventRecap/);
});
