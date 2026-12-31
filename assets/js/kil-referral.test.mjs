// KEEPITIL 2.0 T6 client: invite box (kil-rsvp.js referral()) and the host's reward control (kil-creator.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const Rsvp = require('./kil-rsvp.js');
const Creator = require('./kil-creator.js');
const flush = () => new Promise((r) => setTimeout(r, 0));
function setup(m = {}, answers = {}) {
  const dom = new JSDOM('<div><div id="h"></div></div>'); const calls = [];
  const store = { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } };
  const sb = { rpc: (n, a) => { calls.push([n, a]); return Promise.resolve({ data: answers[n] }); } };
  return { dom, m, calls, run: (search = '') => Rsvp.referral(dom.window.document.getElementById('h'), { sb, ev: { slug: 'night' }, device: 'dev-00000001', store, search }), box: () => dom.window.document.querySelector('.rsvp-ref') };
}
const going = () => ({ 'kil_rsvp_v1:night': JSON.stringify({ going: 1 }) });
test('flag not switched on: no call', async () => {
  globalThis.KIL_FLAGS = {}; const t = setup(going()); await t.run('?r=abcdefabcdef'); assert.equal(t.calls.length, 0);
});
test('a friend keeps the code until they RSVP, then claims it', async () => {
  globalThis.KIL_FLAGS = { referrals: true };
  const t = setup(); await t.run('?e=night&r=abcdefabcdef'); assert.equal(t.calls.length, 0);
  Object.assign(t.m, going()); await t.run(); assert.deepEqual(t.calls[0], ['kil_ref_claim', { p_slug: 'night', p_device: 'dev-00000001', p_code: 'abcdefabcdef' }]);
});
test('a guest sees their link and progress, once', async () => {
  globalThis.KIL_FLAGS = { referrals: true };
  const t = setup(going(), { kil_ref_mine: { ok: true, code: 'abcdefabcdef', kind: 'comp', need: 3, count: 1 } });
  await t.run(); await t.run();
  assert.equal(t.dom.window.document.querySelectorAll('.rsvp-ref').length, 1);
  assert.match(t.box().textContent, /Bring 3 friends, get a comp ticket\..*1 of 3/); assert.equal(t.box().querySelector('a').href, 'https://keepitil.com/event?e=night&r=abcdefabcdef');
});
test('host: hidden until the server answers; saves a reward or clears it; no money option', async () => {
  const dom = new JSDOM(''); const saved = [];
  const n = Creator.render(dom.window.document, [{ slug: 'night' }], { referrals: (s, a) => { saved.push(a); return Promise.resolve({ ok: true, reward: { kind: 'comp', need: 2 }, guests: [{ name: 'Maya', count: 2 }] }); } });
  await flush(); const box = n.querySelector('.cr-ref'); assert.equal(box.hidden, false); assert.match(box.textContent, /Maya · 2 brought · earned/);
  assert.deepEqual([...box.querySelectorAll('option')].map((o) => o.value), ['', 'guest_list', 'comp']);
  box.querySelector('select').value = ''; box.querySelector('button').click(); await flush(); assert.deepEqual(saved.at(-1), { p_save: true, p_kind: null, p_need: null });
});
