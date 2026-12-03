// stripe-webhook v54 (supabase/functions/stripe-webhook/webhook.mjs): every ticket / refund / dispute path, with fake Stripe and database.
// The live v53 is also replayed against the same events (from its snapshot) to show what changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle, classify, parseItems, sessionPaid } from '../../supabase/functions/stripe-webhook/webhook.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

function fakeDeps(o = {}) {
  const calls = [], led = [], logs = [];
  const answers = Object.assign({
    fulfill_ticket_order: { data: { ok: true, inserted: 1, skipped_duplicate: 0, event_status: 'published' } },
    refund_ticket_order: { data: { ok: true, refunded_rows: 2 } },
    vs_refund_entry_payment: { data: { ok: true, refunded_rows: 0 } },
    refund_ticket_order_row: { data: { ok: true, already: false } },
    revert_ticket_refund_row: { data: { ok: true, reverted_rows: 1 } },
    mark_ticket_dispute: { data: { ok: true, rows: 2 } },
    kil_release_ticket_hold: { data: { ok: true, released_rows: 1 } },
  }, o.answers || {});
  return {
    calls, led, logs,
    rpc: async (name, args) => { calls.push([name, args]); const a = answers[name]; return typeof a === 'function' ? a(args) : (a || { data: null, error: { message: 'no such function' } }); },
    paymentIntent: async () => (o.pi === undefined ? { application_fee_amount: 300, transfer_data: { destination: 'acct_host' } } : o.pi),
    listRefunds: async () => (o.refunds === undefined ? [] : o.refunds),
    tiers: async (ids) => (o.tiers || ids.map((id) => ({ id: id, qty_total: 100, qty_sold: 10 }))),
    ledger: async (ev, outcome, detail) => { led.push({ id: ev.id, outcome: outcome, detail: detail }); },
    log: (m) => logs.push(m),
  };
}
const ev = (type, object, id) => ({ id: id || 'evt_' + type.replace(/\W/g, ''), type: type, livemode: false, created: 1764720000, data: { object: object } });
const session = (extra) => Object.assign({ id: 'cs_1', payment_status: 'paid', payment_intent: 'pi_1', customer_details: { email: 'b@x.test' }, metadata: { event_id: '42', items: JSON.stringify([{ t: 7, q: 2, u: 2500 }]) } }, extra || {});
const names = (d) => d.calls.map((c) => c[0]);

test('classify: remove_ads and VS keep v53 routing; tickets need a paid session', () => {
  assert.equal(classify(ev('checkout.session.completed', session({ metadata: { product: 'remove_ads', event_id: '1' } }))), 'remove_ads');
  assert.equal(classify(ev('checkout.session.completed', session({ metadata: { vs_entry_id: '3', event_id: '1' } }))), 'vs_entry');
  assert.equal(classify(ev('checkout.session.async_payment_succeeded', session({ metadata: { product: 'remove_ads' } }))), 'ignore');
  assert.equal(classify(ev('checkout.session.completed', session())), 'tickets');
  assert.equal(classify(ev('checkout.session.completed', session({ payment_status: 'unpaid' }))), 'tickets_awaiting_payment');
  assert.equal(classify(ev('checkout.session.async_payment_succeeded', session())), 'tickets');
  assert.equal(classify(ev('checkout.session.async_payment_failed', session({ payment_status: 'unpaid' }))), 'tickets_payment_failed');
  assert.equal(classify(ev('checkout.session.expired', session({ payment_status: 'unpaid' }))), 'tickets_expired');
  assert.equal(classify(ev('checkout.session.expired', session({ metadata: { product: 'remove_ads' } }))), 'ignore');
  assert.equal(classify(ev('charge.refunded', {})), 'charge_refunded');
  for (const t of ['charge.refund.updated', 'refund.created', 'refund.updated', 'refund.failed']) assert.equal(classify(ev(t, {})), 'refund_object');
  assert.equal(classify(ev('charge.dispute.closed', {})), 'dispute');
  assert.equal(classify(ev('customer.created', {})), 'ignore');
  assert.equal(sessionPaid({ payment_status: 'no_payment_required' }), true);
  assert.equal(sessionPaid({ payment_status: 'unpaid' }), false);
});

test('parseItems: accepts create-checkout metadata, refuses anything malformed', () => {
  assert.deepEqual(parseItems('[{"t":7,"q":2,"u":2500}]'), [{ t: 7, q: 2, u: 2500 }]);
  for (const bad of ['', 'x', '[]', '{}', '[{"t":0,"q":1,"u":1}]', '[{"t":7,"q":0,"u":1}]', '[{"t":7,"q":101,"u":1}]', '[{"t":7,"q":1,"u":-1}]', '[{"t":7,"q":1}]', '[null]', JSON.stringify(Array(21).fill({ t: 1, q: 1, u: 1 }))]) assert.equal(parseItems(bad), null, bad);
});

test('paid session: fulfils once with the fee and destination from the payment intent, ledger says fulfilled', async () => {
  const d = fakeDeps();
  const r = await handle(ev('checkout.session.completed', session()), d);
  assert.deepEqual(r, { status: 200, body: 'ok' });
  assert.deepEqual(d.calls, [['fulfill_ticket_order', { p_session_id: 'cs_1', p_payment_intent: 'pi_1', p_event_id: 42, p_items: [{ t: 7, q: 2, u: 2500 }], p_buyer_email: 'b@x.test', p_app_fee_cents: 300, p_organizer_acct: 'acct_host' }]]);
  assert.equal(d.led[0].outcome, 'fulfilled');
});

test('unpaid session (delayed payment method): NO ticket until async_payment_succeeded; a failed payment issues nothing', async () => {
  const d = fakeDeps();
  await handle(ev('checkout.session.completed', session({ payment_status: 'unpaid' })), d);
  assert.deepEqual(names(d), []); assert.equal(d.led[0].outcome, 'awaiting_payment');
  await handle(ev('checkout.session.async_payment_failed', session({ payment_status: 'unpaid' })), d);
  assert.deepEqual(names(d), []); assert.equal(d.led[1].outcome, 'payment_failed');
  await handle(ev('checkout.session.async_payment_succeeded', session()), d);
  assert.deepEqual(names(d), ['fulfill_ticket_order']);
});

test('fulfilment: database error -> 500 so Stripe retries, without the database message in the response', async () => {
  const d = fakeDeps({ answers: { fulfill_ticket_order: { data: null, error: { message: 'relation secret_table does not exist' } } } });
  const r = await handle(ev('checkout.session.completed', session()), d);
  assert.equal(r.status, 500); assert.doesNotMatch(r.body, /secret_table/); assert.match(d.logs.join(' '), /secret_table/);
});

test('fulfilment: bad metadata or an unknown event is recorded for review and answered 200 (a retry cannot fix it)', async () => {
  const d = fakeDeps({ answers: { fulfill_ticket_order: { data: { ok: false, error: 'event_not_found' } } } });
  assert.equal((await handle(ev('checkout.session.completed', session({ metadata: { event_id: '42', items: 'nope' } })), d)).status, 200);
  assert.deepEqual(names(d), []); assert.equal(d.led[0].detail.reason, 'bad_ticket_metadata');
  assert.equal((await handle(ev('checkout.session.completed', session()), d)).status, 200);
  assert.equal(d.led[1].outcome, 'needs_review'); assert.equal(d.led[1].detail.reason, 'event_not_found');
});

test('fulfilment: a payment-intent read failure still fulfils (fee unknown), as v53 did', async () => {
  const d = fakeDeps(); d.paymentIntent = async () => { throw new Error('stripe down'); };
  await handle(ev('checkout.session.completed', session()), d);
  assert.equal(d.calls[0][1].p_app_fee_cents, null); assert.equal(d.calls[0][1].p_organizer_acct, null);
});

test('oversold: the paid order stands, and the ledger flags the tier', async () => {
  const d = fakeDeps({ tiers: [{ id: 7, qty_total: 100, qty_sold: 101 }] });
  await handle(ev('checkout.session.completed', session()), d);
  assert.equal(d.led[0].outcome, 'oversold'); assert.deepEqual(d.led[0].detail.oversold, [{ tier: 7, sold: 101, total: 100 }]);
  const d2 = fakeDeps({ tiers: [{ id: 7, qty_total: null, qty_sold: 5000 }] });
  await handle(ev('checkout.session.completed', session()), d2);
  assert.equal(d2.led[0].outcome, 'fulfilled', 'unlimited tiers are never oversold');
  const d3 = fakeDeps({ answers: { fulfill_ticket_order: { data: { ok: true, inserted: 1, event_status: 'archived' } } } });
  await handle(ev('checkout.session.completed', session()), d3);
  assert.equal(d3.led[0].outcome, 'fulfilled_event_not_published');
});

test('full refund (charge.refunded, refunded=true): every row of the payment and the VS entry, as v53', async () => {
  const d = fakeDeps();
  await handle(ev('charge.refunded', { id: 'ch_1', payment_intent: 'pi_1', refunded: true, amount: 5300, amount_refunded: 5300 }), d);
  assert.deepEqual(d.calls, [['refund_ticket_order', { p_session_id: null, p_payment_intent: 'pi_1' }], ['vs_refund_entry_payment', { p_session_id: null, p_payment_intent: 'pi_1' }]]);
  assert.equal(d.led[0].outcome, 'refunded_full');
});

test('partial refund: ONLY the row named in a succeeded refund\'s metadata; pending refunds and unnamed refunds change nothing', async () => {
  const d = fakeDeps({ refunds: [
    { id: 're_a', status: 'succeeded', amount: 2500, metadata: { order_id: '11' } },
    { id: 're_b', status: 'pending', amount: 2500, metadata: { order_id: '12' } },
    { id: 're_c', status: 'succeeded', amount: 300, metadata: {} },
  ] });
  const r = await handle(ev('charge.refunded', { id: 'ch_1', payment_intent: 'pi_1', refunded: false, amount: 5300, amount_refunded: 2800 }), d);
  assert.equal(r.status, 200);
  assert.deepEqual(d.calls.filter((c) => c[0].startsWith('refund_ticket')), [['refund_ticket_order_row', { p_order_id: 11, p_payment_intent: 'pi_1', p_refund_id: 're_a', p_amount_cents: 2500 }]]);
  assert.ok(!names(d).includes('refund_ticket_order'), 'never the whole payment');
  assert.equal(d.led[0].outcome, 'needs_review'); assert.deepEqual(d.led[0].detail.unmapped, [{ refund: 're_c', amount: 300, order_id: null }]);
});

test('partial refund: a refund whose order is not on this payment is not applied; could not list refunds -> 500 retry', async () => {
  const d = fakeDeps({ refunds: [{ id: 're_x', status: 'succeeded', amount: 100, metadata: { order_id: '99' } }], answers: { refund_ticket_order_row: { data: { ok: false, error: 'order_not_on_payment' } } } });
  await handle(ev('charge.refunded', { id: 'ch_1', payment_intent: 'pi_1', refunded: false }), d);
  assert.equal(d.led[0].outcome, 'needs_review');
  const d2 = fakeDeps({ refunds: null });
  assert.equal((await handle(ev('charge.refunded', { id: 'ch_1', payment_intent: 'pi_1', refunded: false }), d2)).status, 500);
});

test('refund objects: succeeded -> that row; failed or canceled -> row put back; pending -> nothing', async () => {
  const d = fakeDeps();
  await handle(ev('refund.created', { id: 're_a', status: 'succeeded', amount: 2500, payment_intent: 'pi_1', metadata: { order_id: '11' } }), d);
  assert.deepEqual(d.calls[0], ['refund_ticket_order_row', { p_order_id: 11, p_payment_intent: 'pi_1', p_refund_id: 're_a', p_amount_cents: 2500 }]);
  await handle(ev('charge.refund.updated', { id: 're_a', status: 'failed', failure_reason: 'lost_or_stolen_card', payment_intent: 'pi_1', metadata: { order_id: '11' } }), d);
  assert.deepEqual(d.calls[1], ['revert_ticket_refund_row', { p_refund_id: 're_a' }]);
  await handle(ev('refund.updated', { id: 're_b', status: 'canceled', payment_intent: 'pi_1', metadata: {} }), d);
  assert.deepEqual(d.calls[2], ['revert_ticket_refund_row', { p_refund_id: 're_b' }]);
  await handle(ev('charge.refund.updated', { id: 're_c', status: 'pending', payment_intent: 'pi_1', metadata: { order_id: '12' } }), d);
  assert.equal(d.calls.length, 3); assert.equal(d.led[3].outcome, 'refund_pending');
  await handle(ev('refund.created', { id: 're_d', status: 'succeeded', payment_intent: 'pi_1', metadata: { order_id: 'drop table' } }), d);
  assert.equal(d.calls.length, 3, 'a non-numeric order id is never sent'); assert.equal(d.led[4].outcome, 'refund_not_mapped');
});

test('refund RPC error -> 500 (v53 logged it and answered 200, so it was never retried)', async () => {
  const d = fakeDeps({ answers: { refund_ticket_order: { data: null, error: { message: 'deadlock' } } } });
  assert.equal((await handle(ev('charge.refunded', { id: 'ch_1', payment_intent: 'pi_1', refunded: true }), d)).status, 500);
});

test('disputes: recorded on the payment\'s rows; only a LOST dispute releases the seats', async () => {
  const d = fakeDeps();
  await handle(ev('charge.dispute.created', { id: 'dp_1', payment_intent: 'pi_1', status: 'needs_response', reason: 'fraudulent', amount: 5300 }), d);
  assert.deepEqual(d.calls, [['mark_ticket_dispute', { p_payment_intent: 'pi_1', p_dispute_id: 'dp_1', p_status: 'needs_response' }]]);
  await handle(ev('charge.dispute.closed', { id: 'dp_1', payment_intent: 'pi_1', status: 'won' }), d);
  assert.deepEqual(names(d), ['mark_ticket_dispute', 'mark_ticket_dispute']);
  await handle(ev('charge.dispute.closed', { id: 'dp_2', payment_intent: 'pi_2', status: 'lost' }), d);
  assert.deepEqual(names(d).slice(2), ['mark_ticket_dispute', 'refund_ticket_order', 'vs_refund_entry_payment']);
  assert.equal(d.led[2].outcome, 'dispute_lost');
  const d2 = fakeDeps();
  await handle(ev('charge.dispute.created', { id: 'dp_3', payment_intent: null, charge: 'ch_9', status: 'needs_response' }), d2);
  assert.deepEqual(names(d2), []); assert.equal(d2.led[0].outcome, 'needs_review');
});

test('every event lands in the ledger, ignored ones included', async () => {
  const d = fakeDeps();
  await handle(ev('customer.created', { id: 'cus_1' }), d);
  assert.deepEqual(d.led, [{ id: 'evt_customercreated', outcome: 'ignored', detail: {} }]);
});

test('index.ts keeps v53\'s signature check and the remove_ads / VS branches word for word', () => {
  const v53 = read('docs/money-build/stripe-webhook-v53/index.ts.txt');
  const v54 = read('supabase/functions/stripe-webhook/index.ts');
  assert.match(v53, /version 53/); // the snapshot is labelled
  for (const snippet of [
    'event = await stripe.webhooks.constructEventAsync(',
    'await supabase.from("wifi_remote_licenses").insert({',
    'email: session.customer_details?.email ?? session.customer_email ?? "unknown",',
    'const { data, error } = await supabase.rpc("vs_fulfill_entry_payment", {',
    'p_amount_cents: session.amount_total ?? 0,',
  ]) { assert.ok(v53.includes(snippet), 'v53 has: ' + snippet); assert.ok(v54.includes(snippet), 'v54 keeps: ' + snippet); }
  assert.match(v54, /from "\.\/webhook\.mjs"/);
  // nothing secret or raw goes back to Stripe's caller
  assert.doesNotMatch(v54, /new Response\(`[^`]*\$\{/);
});

// Replay: what the LIVE v53 does with the same events, reduced to its routing rules (read from the snapshot above).
function v53Calls(event) {
  const o = event.data.object; const out = [];
  if (event.type === 'checkout.session.completed' && o.metadata && o.metadata.event_id && !o.metadata.product && !o.metadata.vs_entry_id) out.push('fulfill_ticket_order');
  if ((event.type === 'charge.refunded' || event.type === 'charge.refund.updated') && typeof o.payment_intent === 'string') out.push('refund_ticket_order(all rows)', 'vs_refund_entry_payment');
  return out;
}
test('BEFORE vs AFTER on the same four events (the v53 rules are checked against its source)', async () => {
  const v53 = read('docs/money-build/stripe-webhook-v53/index.ts.txt');
  assert.match(v53, /if \(event\.type === "charge\.refunded" \|\| event\.type === "charge\.refund\.updated"\)/);
  assert.doesNotMatch(v53, /payment_status/);
  const cases = [
    ev('checkout.session.completed', session({ payment_status: 'unpaid' })),
    ev('charge.refunded', { id: 'ch_1', payment_intent: 'pi_1', refunded: false, amount: 5300, amount_refunded: 2500 }),
    ev('charge.refund.updated', { id: 're_a', status: 'failed', payment_intent: 'pi_1', metadata: { order_id: '11' } }),
    ev('charge.dispute.closed', { id: 'dp_1', payment_intent: 'pi_1', status: 'lost' }),
  ];
  const before = cases.map(v53Calls);
  assert.deepEqual(before, [['fulfill_ticket_order'], ['refund_ticket_order(all rows)', 'vs_refund_entry_payment'], ['refund_ticket_order(all rows)', 'vs_refund_entry_payment'], []]);
  const after = [];
  for (const c of cases) { const d = fakeDeps({ refunds: [{ id: 're_a', status: 'succeeded', amount: 2500, metadata: { order_id: '11' } }] }); await handle(c, d); after.push(names(d)); }
  assert.deepEqual(after, [[], ['refund_ticket_order_row', 'vs_refund_entry_payment'], ['revert_ticket_refund_row'], ['mark_ticket_dispute', 'refund_ticket_order', 'vs_refund_entry_payment']]);
});

const HOLD = '0b6f3c2e-9a41-4d7e-8f52-3c1d2e4f5a6b';
test('seat holds: released after fulfilment, on session expiry and on a failed delayed payment; never on an unpaid completion', async () => {
  const withHold = (extra) => session(Object.assign({ metadata: { event_id: '42', items: JSON.stringify([{ t: 7, q: 2, u: 2500 }]), hold_id: HOLD } }, extra || {}));
  const d = fakeDeps();
  await handle(ev('checkout.session.completed', withHold()), d);
  assert.deepEqual(names(d), ['fulfill_ticket_order', 'kil_release_ticket_hold']); assert.deepEqual(d.calls[1][1], { p_hold: HOLD });
  assert.equal(d.led[0].detail.hold, 'released');
  const d2 = fakeDeps();
  await handle(ev('checkout.session.completed', withHold({ payment_status: 'unpaid' })), d2);
  assert.deepEqual(names(d2), [], 'the seats stay held while a delayed payment is pending');
  await handle(ev('checkout.session.expired', withHold({ payment_status: 'unpaid' })), d2);
  assert.deepEqual(names(d2), ['kil_release_ticket_hold']); assert.equal(d2.led[1].outcome, 'session_expired');
  await handle(ev('checkout.session.async_payment_failed', withHold({ payment_status: 'unpaid' })), d2);
  assert.deepEqual(names(d2), ['kil_release_ticket_hold', 'kil_release_ticket_hold']);
});

test('seat holds: a failed release never fails the event (the hold lapses); a malformed hold id is never sent', async () => {
  const d = fakeDeps({ answers: { kil_release_ticket_hold: { data: null, error: { message: 'function does not exist' } } } });
  const r = await handle(ev('checkout.session.completed', session({ metadata: { event_id: '42', items: JSON.stringify([{ t: 7, q: 1, u: 2500 }]), hold_id: HOLD } })), d);
  assert.equal(r.status, 200); assert.equal(d.led[0].detail.hold, 'release_failed'); assert.equal(d.led[0].outcome, 'fulfilled');
  const d2 = fakeDeps();
  await handle(ev('checkout.session.expired', session({ metadata: { event_id: '42', hold_id: "x'; drop table" } })), d2);
  assert.deepEqual(names(d2), []);
  const d3 = fakeDeps();
  await handle(ev('checkout.session.completed', session()), d3);
  assert.deepEqual(names(d3), ['fulfill_ticket_order'], 'sessions created before v61 carry no hold');
});
