// KEEPITIL 2.0 T7 client (kil-recap.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const Recap = require('./kil-recap.js');
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
function setup(get, more = {}) {
  const dom = new JSDOM('<section id="h" hidden></section>'); const calls = [], uploads = [];
  const sb = {
    rpc: (n, a) => { calls.push([n, a]); return Promise.resolve({ data: n === 'kil_recap_get' ? get : more[n] || { ok: true } }); },
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1' } } } }) },
    storage: { from: () => ({ upload: (p) => { uploads.push(p); return Promise.resolve({}); }, getPublicUrl: (p) => ({ data: { publicUrl: 'https://s.test/' + p } }) }) },
  };
  const host = dom.window.document.getElementById('h'); const followed = [];
  return { dom, host, calls, uploads, followed, run: () => Recap.mount(host, sb, 'night', { shrink: (f) => f, follow: { init: (n) => followed.push(n.getAttribute('data-kil-follow-artist')) } }) };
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
test('the organizer uploads into their own recap folder and records it for review', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  const t = setup({ ok: true, can_edit: true, photos: [] }); await t.run();
  const file = t.host.querySelector('input[type=file]'); Object.defineProperty(file, 'files', { value: [{ name: 'a.jpg' }] });
  file.dispatchEvent(new t.dom.window.Event('change')); await flush();
  assert.match(t.uploads[0], /^u1\/event-recaps\/\d+-[a-z0-9]+\.jpg$/);
  assert.deepEqual(t.calls.find((c) => c[0] === 'kil_recap_add')[1], { p_slug: 'night', p_url: 'https://s.test/' + t.uploads[0] });
  assert.match(t.host.textContent, /Waiting for review/);
});
test('only an admin gets Approve', async () => {
  globalThis.KIL_FLAGS = { eventRecap: true };
  const photos = [{ id: 5, url: 'https://s.test/a.jpg', status: 'pending_upload' }];
  const t = setup({ ok: true, can_review: true, photos }); await t.run();
  [...t.host.querySelectorAll('button')].find((b) => b.textContent === 'Approve').click(); await flush();
  assert.deepEqual(t.calls.find((c) => c[0] === 'kil_recap_approve')[1], { p_id: 5 });
  const o = setup({ ok: true, can_edit: true, photos }); await o.run(); assert.doesNotMatch(o.host.textContent, /Approve/);
});
test('slug from either event URL; event.html loads the script and does not switch it on', () => {
  assert.equal(Recap.slugOf({ search: '?e=Night-1' }), 'night-1'); assert.equal(Recap.slugOf({ search: '', pathname: '/event/night/' }), 'night'); assert.equal(Recap.slugOf({ pathname: '/event' }), '');
  const html = fs.readFileSync(new URL('../../event.html', import.meta.url), 'utf8');
  assert.match(html, /kil-recap\.js\?v=h[0-9a-f]{8}/); assert.match(html, /id="ev-recap" hidden/); assert.doesNotMatch(html, /eventRecap/);
});
