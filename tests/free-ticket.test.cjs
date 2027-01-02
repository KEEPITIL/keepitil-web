'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const F = require('../assets/js/kil-free-ticket.js');
const src = fs.readFileSync(path.join(__dirname, '..', 'assets/js/event-page.js'), 'utf8');
const ok = (id) => ({ data: { ok: true, already: false, order_id: id, qty: 1, qr_token: 'a'.repeat(32) }, error: null });
test('claim: one call per tier with the clicking account; success only with an order and a ticket code', async () => {
  const calls = []; const sb = { rpc: (n, a) => { calls.push([n, a]); return Promise.resolve(ok(calls.length)); } };
  const r = await F.claim(sb, { slug: 's', uid: 'u1', items: [{ tier_id: '5', quantity: 2 }] });
  assert.equal(r.ok, true); assert.deepEqual(calls, [['kil_claim_free_ticket', { p_slug: 's', p_tier_id: 5, p_qty: 2, p_uid: 'u1' }]]);
  for (const bad of [{ data: null, error: { message: 'x' } }, { data: { error: 'sold_out', message: 'Not enough tickets left.' } }, { data: { ok: true } }]) {
    const x = await F.claim({ rpc: () => Promise.resolve(bad) }, { slug: 's', items: [{ tier_id: 1, quantity: 1 }] });
    assert.equal(x.ok, false); assert.ok(x.error);
  }
  assert.equal((await F.claim({ rpc: () => Promise.reject(new Error('net')) }, { slug: 's', items: [{ tier_id: 1, quantity: 1 }] })).error, F.FAIL);
});
test('confirmation names the order and links to the QR', () => {
  const d = new JSDOM('<body></body>').window.document;
  const el = F.confirmation(d, 'night', [{ order_id: 7, qty: 2 }]);
  assert.match(el.textContent, /confirmed.*Order #7 · 2 × free/); assert.equal(el.querySelector('a').getAttribute('href'), '/tickets?e=night');
});
test('flag: off on the live host, on with ?freeTickets=1, KIL_FLAGS wins', () => {
  const load = (url, flags) => { const w = new JSDOM('', { url, runScripts: 'outside-only' }).window; w.KIL_FLAGS = flags; w.eval(fs.readFileSync(path.join(__dirname, '..', 'assets/js/kil-free-ticket.js'), 'utf8')); return w.KilFreeTicket.enabled(); };
  assert.equal(load('https://keepitil.com/event/x'), false); assert.equal(load('https://keepitil.com/event/x?freeTickets=1'), true);
  assert.equal(load('https://keepitil.com/event/x?freeTickets=1', { freeTickets: false }), false);
});
test('page wiring: the free path needs the flag, asks no form when there are no questions, and paid follows a successful claim', () => {
  assert.match(src, /real=!!\(ft && free\.length && ft\.enabled\(\)\)/);
  assert.match(src, /if\(!res\.ok\)\{ buy\.disabled=false; buy\.textContent=label; alert\(res\.error\); return; \}/);
  assert.match(src, /if\(paid\.length\) return pay\(\);/);
  for (const f of ['event.html']) assert.match(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), /kil-rsvp\.js\?v=h[0-9a-f]{8}"><\/script>\s*<script src="\/assets\/js\/kil-free-ticket\.js/);
});
