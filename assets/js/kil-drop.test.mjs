// KEEPITIL 2.0 T5 client (kil-drop.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const Drop = require('./kil-drop.js');
const flush = () => new Promise((r) => setTimeout(r, 0));
function setup(answers, session = null) {
  const dom = new JSDOM('<div id="drop"></div>'); const calls = [];
  const sb = { rpc: (n, a) => { calls.push([n, a]); return Promise.resolve({ data: answers[n] }); }, auth: { getSession: () => Promise.resolve({ data: { session } }) } };
  const host = dom.window.document.getElementById('drop');
  return { dom, host, calls, run: (search, opts) => Drop.mount(host, sb, search, opts) };
}
test('flag not switched on: no call is made', async () => {
  globalThis.KIL_FLAGS = {}; const t = setup({}); await t.run('?d=ep'); assert.equal(t.calls.length, 0); assert.match(t.host.textContent, /aren't open yet/);
});
test('a drop shows as text, never as markup, and "Notify me" joins the list', async () => {
  globalThis.KIL_FLAGS = { artistDrops: true };
  const t = setup({ kil_drop_get: { ok: true, title: '<img src=x>', artist: 'Ana', profile: 'ana', link_url: 'javascript:alert(1)' }, kil_drop_notify: { ok: true } });
  await t.run('?d=EP'); assert.equal(t.calls[0][1].p_slug, 'ep'); assert.equal(t.host.querySelector('img'), null); assert.equal(t.host.querySelector('a[href^="javascript"]'), null); assert.equal(t.host.querySelector('.dr-by a').getAttribute('href'), '/profile?slug=ana');
  const f = t.host.querySelector('form'), send = () => f.dispatchEvent(new t.dom.window.Event('submit', { cancelable: true }));
  send(); assert.equal(t.calls.length, 1, 'no email: nothing sent');
  f.querySelector('input[type=email]').value = 'fan@x.test'; send(); await flush();
  assert.deepEqual(t.calls[1], ['kil_drop_notify', { p_slug: 'ep', p_email: 'fan@x.test', p_name: null, p_hp: null }]); assert.match(f.textContent, /on the list/);
});
test('leaving: one tap where you joined; on another device, type the address', async () => {
  globalThis.KIL_FLAGS = { artistDrops: true };
  const mem = (m = {}) => ({ m, getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, removeItem: (k) => { delete m[k]; } });
  const answers = { kil_drop_get: { ok: true, title: 'EP' }, kil_drop_leave: { ok: true } };
  const btn = (t, label) => [...t.host.querySelectorAll('button')].find((b) => b.textContent === label);
  const here = setup(answers), store = mem({ 'kil_drop_v1:ep': 'fan@x.test' }); await here.run('?d=ep', { store });
  btn(here, 'Stop notifying me').click(); await flush();
  assert.deepEqual(here.calls.at(-1), ['kil_drop_leave', { p_slug: 'ep', p_email: 'fan@x.test' }]); assert.match(here.host.textContent, /off the list/); assert.deepEqual(store.m, {});
  const there = setup(answers); await there.run('?d=ep', { store: mem() }); btn(there, 'Stop notifying me').click();
  const f = there.host.querySelector('.dr-out form'); f.querySelector('input').value = 'me@x.test'; f.dispatchEvent(new there.dom.window.Event('submit', { cancelable: true })); await flush();
  assert.deepEqual(there.calls.at(-1), ['kil_drop_leave', { p_slug: 'ep', p_email: 'me@x.test' }]); assert.match(there.host.textContent, /off the list/);
});
test('signed out without a drop: sign in; signed in: the artist sees counts and downloads the list', async () => {
  globalThis.KIL_FLAGS = { artistDrops: true };
  const out = setup({}); await out.run(''); assert.ok(out.host.querySelector('a[href^="/apply"]'));
  const t = setup({ kil_drop_mine: [{ slug: 'ep', title: 'EP', count: 1 }], kil_drop_list: { ok: true, rows: [{ email: '=cmd@x.test', name: 'A, B', at: '2026-12-31' }] } }, { user: {} });
  const saved = []; await t.run('', { download: (n, x) => saved.push([n, x]) }); await flush();
  assert.match(t.host.textContent, /1 person on the list/);
  [...t.host.querySelectorAll('button')].find((b) => b.textContent === 'Download list').click(); await flush();
  assert.deepEqual(saved, [['ep-list.csv', 'email,name,signed_up_at\n\'=cmd@x.test,"A, B",2026-12-31']]);
});
test('drop.html: not indexed, loads the script, and does not switch the flag on', () => {
  const html = fs.readFileSync(new URL('../../drop.html', import.meta.url), 'utf8');
  assert.match(html, /content="noindex,follow"/); assert.match(html, /kil-drop\.js\?v=h[0-9a-f]{8}/); assert.doesNotMatch(html, /artistDrops/);
});
