// organizer-refund: gates, ownership, state checks and the exact Stripe call, all against a fake fetch. No network, no Stripe, no database.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { handleRefund } from '../supabase/functions/organizer-refund/refund.mjs';
const UID = '11111111-1111-1111-1111-111111111111', OTHER = '22222222-2222-2222-2222-222222222222';
const ENV = { STRIPE_SECRET_KEY: 'sk_live_abc', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv', ORGANIZER_REFUNDS_ENABLED: 'true' };
const ORDER = { id: 5, event_id: 9, status: 'paid', amount_cents: 3000, stripe_payment_intent: 'pi_1', checked_in_at: null };
function world(o) {
  o = Object.assign({ user: UID, order: ORDER, ev: { id: 9, submitted_by: UID, owner_handle: 'alice' }, handleOwner: false, stripeOk: true }, o || {}); const calls = [];
  const f = async (url, init) => { calls.push({ url, init });
    if (url.endsWith('/auth/v1/user')) return o.user ? new Response(JSON.stringify({ id: o.user }), { status: 200 }) : new Response('{}', { status: 401 });
    if (url.includes('stripe_payment_intent=eq.')) return new Response(JSON.stringify(o.siblings || [{ id: 5 }]), { status: 200 });
    if (url.includes('/event_orders?')) return new Response(JSON.stringify(o.order ? [o.order] : []), { status: 200 });
    if (url.includes('/events?')) return new Response(JSON.stringify(o.ev ? [o.ev] : []), { status: 200 });
    if (url.includes('/app_users?')) return new Response(JSON.stringify(o.handleOwner ? [{ id: UID }] : []), { status: 200 });
    if (url === 'https://api.stripe.com/v1/refunds') return o.stripeOk ? new Response(JSON.stringify({ id: 're_1', status: 'succeeded' }), { status: 200 }) : new Response(JSON.stringify({ error: { message: 'nope' } }), { status: 400 });
    throw new Error('unexpected ' + url); };
  return { calls, f };
}
const post = (body, auth = 'Bearer jwt', method = 'POST') => new Request('https://x/f', { method, headers: auth ? { authorization: auth } : {}, body: method === 'POST' ? JSON.stringify(body) : undefined });
const run = async (w, body, env, auth) => { const r = await handleRefund(post(body, auth), env || ENV, w.f); return [r.status, await r.json().catch(() => ({}))]; };
const stripeCalls = (w) => w.calls.filter((c) => c.url.includes('api.stripe.com'));
test('OFF by default: without ORGANIZER_REFUNDS_ENABLED=true nothing is read and nothing is sent to Stripe', async () => {
  for (const v of [undefined, '', 'false', 'TRUE', '1']) { const w = world(); const [s, j] = await run(w, { order_id: 5, confirm: true }, Object.assign({}, ENV, { ORGANIZER_REFUNDS_ENABLED: v })); assert.equal(s, 503, String(v)); assert.equal(j.error, 'refunds_disabled'); assert.equal(w.calls.length, 0); }
});
test('live only: sk_live_ and rk_live_ keys run when ORGANIZER_REFUNDS_ENABLED=true; any other key shape is refused (503 config_not_live) before anything is read; the OFF switch still wins', async () => {
  for (const k of ['sk_live_x', 'rk_live_x']) { const w = world(); const [s] = await run(w, { order_id: 5, confirm: true }, Object.assign({}, ENV, { STRIPE_SECRET_KEY: k })); assert.equal(s, 200, k); assert.equal(stripeCalls(w).length, 1); }
  for (const k of ['sk_test_x', 'rk_test_x', 'pk_live_x', 'whsec_x', 'live', ' sk_live_x']) { const w = world(); const [s, j] = await run(w, { order_id: 5, confirm: true }, Object.assign({}, ENV, { STRIPE_SECRET_KEY: k })); assert.equal(s, 503, k); assert.equal(j.error, 'config_not_live'); assert.equal(w.calls.length, 0, k + ': nothing read or sent'); }
  let w = world(); let [s, j] = await run(w, { order_id: 5, confirm: true }, Object.assign({}, ENV, { ORGANIZER_REFUNDS_ENABLED: 'false', STRIPE_SECRET_KEY: 'sk_test_x' })); assert.equal(j.error, 'refunds_disabled');
  const src = fs.readFileSync(new URL('../supabase/functions/organizer-refund/refund.mjs', import.meta.url), 'utf8') + fs.readFileSync(new URL('../supabase/functions/organizer-refund/index.ts', import.meta.url), 'utf8');
  assert.ok(!/LIVE_OK|live_key_not_allowed|Test mode/.test(src), 'no test-mode gate left in the function');
});
test('happy path: owner + paid + not checked in -> ONE Stripe refund of the ticket amount with reverse_transfer, no fee refund and a per-order idempotency key; no database write', async () => {
  const w = world(); const [s, j] = await run(w, { order_id: 5, confirm: true }); assert.equal(s, 200); assert.equal(j.refund_id, 're_1');
  const sc = stripeCalls(w); assert.equal(sc.length, 1); const p = new URLSearchParams(sc[0].init.body);
  assert.equal(p.get('payment_intent'), 'pi_1'); assert.equal(p.get('reverse_transfer'), 'true'); assert.equal(p.has('refund_application_fee'), false, 'the service fee stays with KEEPITIL'); assert.equal(p.get('amount'), '3000', 'ticket amount only'); assert.equal(sc[0].init.headers['Idempotency-Key'], 'organizer-refund-5');
  assert.equal(w.calls.filter((c) => c.init && /^(POST|PATCH|PUT|DELETE)$/.test(c.init.method || '') && !c.url.includes('stripe.com')).length, 0, 'never writes the database');
});
test('ownership: another user, an unknown order, or an event with no match all get the same 403 and nothing reaches Stripe; owner_handle match works', async () => {
  for (const o of [{ user: OTHER }, { order: null }, { ev: null }, { ev: { id: 9, submitted_by: OTHER, owner_handle: null } }]) { const w = world(o); const [s, j] = await run(w, { order_id: 5, confirm: true }); assert.equal(s, 403, JSON.stringify(o)); assert.equal(j.error, 'forbidden'); assert.equal(stripeCalls(w).length, 0); }
  const w = world({ ev: { id: 9, submitted_by: OTHER, owner_handle: 'alice' }, handleOwner: true }); assert.equal((await run(w, { order_id: 5, confirm: true }))[0], 200);
});
test('state checks: pending, already refunded, checked in and free orders are refused before Stripe', async () => {
  for (const [o, code, st] of [[{ status: 'pending' }, 'not_paid', 409], [{ status: 'refunded' }, 'already_refunded', 409], [{ checked_in_at: '2026-12-02T00:00:00Z' }, 'checked_in', 409], [{ stripe_payment_intent: null }, 'no_payment', 409]]) {
    const w = world({ order: Object.assign({}, ORDER, o) }); const [s, j] = await run(w, { order_id: 5, confirm: true }); assert.equal(s, st); assert.equal(j.error, code); assert.equal(stripeCalls(w).length, 0);
  }
});
test('input checks: no confirm, bad order id, no token, bad token, bad JSON, wrong method', async () => {
  let w = world(); assert.equal((await run(w, { order_id: 5 }))[1].error, 'confirm_required'); assert.equal((await run(w, { order_id: 5, confirm: 'true' }))[1].error, 'confirm_required');
  for (const id of [0, -1, 1.5, '5', null]) assert.equal((await run(w, { order_id: id, confirm: true }))[1].error, 'bad_order');
  assert.equal((await run(w, { order_id: 5, confirm: true }, ENV, ''))[0], 401); w = world({ user: null }); assert.equal((await run(w, { order_id: 5, confirm: true }))[0], 401);
  assert.equal((await handleRefund(new Request('https://x/f', { method: 'POST', headers: { authorization: 'Bearer j' }, body: '{no' }), ENV, w.f)).status, 400);
  assert.equal((await handleRefund(post(null, 'Bearer j', 'GET'), ENV, w.f)).status, 405); assert.equal(stripeCalls(w).length, 0);
});
test('a payment that covers several tiers refunds only this order row: the refund carries metadata.order_id for stripe-webhook v55 (refund_ticket_order_row)', async () => {
  const w = world({ siblings: [{ id: 5 }, { id: 6 }] }); const [s, j] = await run(w, { order_id: 5, confirm: true }); assert.equal(s, 200); assert.equal(j.ok, true);
  const st = stripeCalls(w); assert.equal(st.length, 1); const p = new URLSearchParams(st[0].init.body); assert.equal(p.get('metadata[order_id]'), '5'); assert.equal(p.get('amount'), '3000', 'only this row');
  assert.ok(!w.calls.some((c) => c.url.includes('stripe_payment_intent=eq.')), 'no sibling lookup any more');
});
test('stripe-webhook on main still maps a refund with metadata.order_id to that one row (the contract this function relies on)', async () => {
  const { readFileSync } = await import('node:fs'); const src = readFileSync(new URL('../supabase/functions/stripe-webhook/webhook.mjs', import.meta.url), 'utf8');
  assert.match(src, /posInt\(refund\.metadata && refund\.metadata\.order_id\)/); assert.match(src, /'refund_ticket_order_row', \{ p_order_id: orderId/);
});
test('Stripe refusal comes back as 502 with a short message', async () => {
  const w = world({ stripeOk: false }); const [s, j] = await run(w, { order_id: 5, confirm: true }); assert.equal(s, 502); assert.equal(j.error, 'stripe_refused'); assert.equal(j.message, 'nope');
});
