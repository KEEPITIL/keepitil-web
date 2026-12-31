// KEEPITIL 2.0 T4 client: the box after the RSVP button (kil-rsvp.js waitlist()).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const Rsvp = require('./kil-rsvp.js');
const flush = () => new Promise((r) => setTimeout(r, 0));
function setup(state, saved) {
  const dom = new JSDOM('<div id="p"><div id="h">button</div></div>'); const host = dom.window.document.getElementById('h'); const calls = [];
  const store = { m: saved ? { ['kil_rsvp_v1:night']: JSON.stringify(saved) } : {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = v; } };
  const sb = { rpc(n, a) { calls.push([n, a]); return Promise.resolve(n === 'kil_rsvp_state' ? (state ? { data: state } : { error: { message: 'no function' } }) : { data: { ok: true } }); } };
  const run = () => Rsvp.waitlist(host, { sb, ev: { slug: 'night' }, device: 'dev-00000001', store });
  return { dom, host, calls, store, run, box: () => dom.window.document.querySelector('.rsvp-wait') };
}
test('flag not switched on: no kil_rsvp_state call at all', async () => {
  for (const flags of [undefined, {}, { rsvpWaitlist: false }]) { globalThis.KIL_FLAGS = flags; const t = setup({ full: true }); await t.run(); assert.equal(t.calls.length, 0); assert.equal(t.box(), null); }
  globalThis.KIL_FLAGS = { rsvpWaitlist: true };
});
test('before the migration (the call errors) nothing shows', async () => {
  const t = setup(null); await t.run(); assert.equal(t.box().style.display, 'none'); assert.equal(t.box().textContent, ''); assert.equal(t.host.style.display, '');
});
test('full and not going: the button gives way to the waitlist form; joining confirms it', async () => {
  const t = setup({ full: true, going: false, waitlisted: false, ask: false }); await t.run();
  assert.equal(t.host.style.display, 'none'); const f = t.box().querySelector('form'); assert.ok(f);
  f.querySelector('input[type=email]').value = 'a@x.test'; f.dispatchEvent(new t.dom.window.Event('submit', { cancelable: true })); await flush();
  assert.equal(t.calls.at(-1)[0], 'kil_waitlist_join'); assert.match(t.box().textContent, /You're on the waitlist/);
});
test('"still coming?" no: frees the spot and forgets the local RSVP', async () => {
  const t = setup({ full: false, going: true, waitlisted: false, ask: true }, { going: 1, sent: 1 }); await t.run();
  [...t.box().querySelectorAll('button')][1].click(); await flush();
  assert.deepEqual(t.calls.at(-1), ['kil_rsvp_still_coming', { p_slug: 'night', p_device: 'dev-00000001', p_coming: false }]);
  assert.equal(JSON.parse(t.store.m['kil_rsvp_v1:night']).going, 0); assert.match(t.box().textContent, /spot is free/);
});
test('running again replaces the box, never doubles it', async () => {
  const t = setup({ full: true, going: false }); await t.run(); await t.run(); assert.equal(t.dom.window.document.querySelectorAll('.rsvp-wait').length, 1);
});
test('host dashboard: the limit control stays hidden until the server answers, then saves a whole number or "no limit"', async () => {
  const C = require('./kil-creator.js');
  const mk = async (load) => { const dom = new JSDOM(''); const saved = []; const n = C.render(dom.window.document, [{ slug: 'night', title: 'Night' }], { loadCap: () => Promise.resolve(load), saveCap: (s, v) => { saved.push([s, v]); return Promise.resolve({ ok: true }); } }); await flush(); return { box: n.querySelector('.cr-cap'), saved }; };
  assert.equal((await mk(null)).box.hidden, true);
  const t = await mk({ ok: true, cap: 40, waiting: 3 }); assert.equal(t.box.hidden, false); assert.equal(t.box.querySelector('input').value, '40'); assert.match(t.box.textContent, /3 on the waitlist/);
  const b = t.box.querySelector('button'); t.box.querySelector('input').value = 'x'; b.click(); assert.equal(t.saved.length, 0);
  t.box.querySelector('input').value = ''; b.click(); await flush(); assert.deepEqual(t.saved, [['night', null]]);
});
