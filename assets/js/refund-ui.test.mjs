// Refund control on the attendee page: OFF by default, two-step confirm, one POST to organizer-refund, text only. Fake client + fake fetch, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require = createRequire(import.meta.url);
const G = require(path.join(root, 'assets/js/kil-guestlist.js'));
const html = fs.readFileSync(path.join(root, 'guests.html'), 'utf8');
const L = [{ kind: 'order', id: 7, name: 'Pat', email: 'p@x.test', tier: 'GA', qty: 1, checked_in_at: null }, { kind: 'order', id: 8, name: 'Sam', email: 's@x.test', tier: 'GA', qty: 1, checked_in_at: '2026-12-02T20:00:00Z' }, { kind: 'rsvp', id: null, name: 'Rae', email: 'r@x.test', tier: 'RSVP', qty: 1, checked_in_at: null }];
const tick = () => new Promise((r) => setTimeout(r, 15));
async function boot(extra, fetchImpl) {
  const dom = new JSDOM(html, { url: 'https://keepitil.com/guests.html?e=night', runScripts: 'outside-only' }); const calls = [];
  const client = { auth: { getSession: async () => ({ data: { session: { access_token: 'tok123', user: {} } } }) }, rpc: async (fn) => (fn === 'kil_event_guestlist' ? { data: { ok: true, guests: JSON.parse(JSON.stringify(L)) }, error: null } : { data: { ok: true }, error: null }) };
  const f = fetchImpl || (async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  await G.boot(Object.assign({ win: dom.window, client, url: 'https://x.supabase.co', fetch: async (u, i) => { calls.push([u, i]); return f(u, i); } }, extra)); return { doc: dom.window.document, calls };
}
test('OFF by default: with no refunds flag the module draws no Refund control', async () => {
  const { doc } = await boot({}); assert.equal(doc.querySelectorAll('.refund').length, 0);
});
test('LIVE (owner approved live refunds 2026-12-05): guests.html boots the guest list with refunds: true', () => {
  assert.match(html, /KilGuestList\.boot\(\{[^}]*\brefunds\s*:\s*true\b/);
});
test('ON: only unchecked PAID orders get Refund (not checked-in orders, not RSVPs); nothing is sent until Confirm', async () => {
  const { doc, calls } = await boot({ refunds: true }); assert.equal(doc.querySelectorAll('.refund').length, 1);
  doc.querySelector('.refund button').click(); assert.match(doc.querySelector('.refund').textContent, /service fee is not refunded/); assert.equal(calls.length, 0, 'first click only asks');
  [...doc.querySelectorAll('.refund button')].find((b) => b.textContent === 'Cancel').click(); assert.equal(doc.querySelector('.refund button').textContent, 'Refund'); assert.equal(calls.length, 0);
});
test('Confirm sends ONE POST to organizer-refund with the user token, the order id and confirm:true', async () => {
  const { doc, calls } = await boot({ refunds: true }); doc.querySelector('.refund button').click(); [...doc.querySelectorAll('.refund button')].find((b) => b.textContent === 'Confirm refund').click(); await tick();
  assert.equal(calls.length, 1); assert.equal(calls[0][0], 'https://x.supabase.co/functions/v1/organizer-refund'); assert.equal(calls[0][1].headers.Authorization, 'Bearer tok123'); assert.deepEqual(JSON.parse(calls[0][1].body), { order_id: 7, confirm: true });
  assert.match(doc.querySelector('.refund').textContent, /Refund sent/);
});
test('a refusal shows the server message and re-enables the buttons; a network error says nothing was sent', async () => {
  let r = await boot({ refunds: true }, async () => new Response(JSON.stringify({ error: 'refunds_disabled', message: 'Refunds from the dashboard are not switched on yet.' }), { status: 503 }));
  r.doc.querySelector('.refund button').click(); const yes = [...r.doc.querySelectorAll('.refund button')].find((b) => b.textContent === 'Confirm refund'); yes.click(); await tick();
  assert.match(r.doc.getElementById('status').textContent, /not switched on yet/); assert.equal(yes.disabled, false);
  r = await boot({ refunds: true }, async () => { throw new Error('down'); }); r.doc.querySelector('.refund button').click(); [...r.doc.querySelectorAll('.refund button')].find((b) => b.textContent === 'Confirm refund').click(); await tick();
  assert.match(r.doc.getElementById('status').textContent, /was not sent/);
});
test('only a real true enables it', async () => { for (const v of ['true', 1, 'yes', null]) { const { doc } = await boot({ refunds: v }); assert.equal(doc.querySelectorAll('.refund').length, 0, String(v)); } });
