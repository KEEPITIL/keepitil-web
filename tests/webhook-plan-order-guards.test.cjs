'use strict';
// stripe-webhook money-path guards (Echo review): (1) an order is marked paid only for ITS linked session, or an unlinked orphan whose metadata matches exactly; a row linked to another
// session is never overwritten. (2) plan_paid_until only moves forward; a duplicate invoice changes nothing. Synthetic in-memory tables that mirror the conditional UPDATEs in index.ts.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const load = () => import(path.join(__dirname, '..', 'supabase/functions/stripe-webhook/plan-order.mjs'));

function world(orders, profiles) {
  const db = {
    orders, profiles, invoices: new Set(),
    markPaid: null, setTier: null,
  };
  const sameCents = (o, amt) => o.cents === (amt == null ? -1 : amt);
  const base = (m) => (id, amt, sid, meta) => m.guardedMarkPaid({
    updateLinked: async (oid, a, s) => { const r = orders.filter((o) => o.id === oid && ['pending', 'paid'].includes(o.status) && sameCents(o, a) && o.stripe_session_id === s); r.forEach((o) => { o.status = 'paid'; }); return r.length; },
    updateOrphan: async (oid, a, s, slug, item, owner) => { const r = orders.filter((o) => o.id === oid && o.status === 'pending' && o.stripe_session_id === null && sameCents(o, a) && o.profile_slug === slug && o.item === item && (!owner || o.owner_id === owner)); r.forEach((o) => { o.status = 'paid'; o.stripe_session_id = s; }); return r.length; },
  }, id, amt, sid, meta);
  db.wire = (m) => {
    db.markPaid = base(m);
    db.setTier = (slug, iso) => m.applyTier({
      extendUntil: async (s, until) => { const p = profiles.find((x) => x.slug === s); if (p && (p.plan_paid_until === null || p.plan_paid_until < until)) { p.plan_tier = 'general'; p.plan_paid_until = until; return 1; } return 0; },
    }, slug, iso);
    db.findOrder = async (id) => { const o = orders.find((x) => x.id === id); return o ? { ...o, superseded: orders.some((x) => x.profile_slug === o.profile_slug && x.mode === 'subscription' && x.status === 'paid' && x.id > o.id && x.stripe_subscription_id && x.stripe_subscription_id !== o.stripe_subscription_id) } : null; };
    db.insertInvoiceOrder = async (row) => { if (db.invoices.has(row.stripe_invoice_id)) return 0; db.invoices.add(row.stripe_invoice_id); orders.push({ id: 100 + orders.length, status: 'paid', ...row }); return 1; };
    db.periodEnd = async () => (db.noPeriod ? null : 2000000000);
    db.linkSubscription = async (id, sub) => { const o = orders.find((x) => x.id === id && x.stripe_subscription_id == null); if (o) o.stripe_subscription_id = sub; return o ? 1 : 0; };
  };
  return db;
}
const ses = (o) => ({ type: 'checkout.session.completed', data: { object: Object.assign({ id: 'cs_1', payment_status: 'paid', amount_total: 4900, metadata: { plan_order_id: '7', item: 'logo-design', profile_slug: 'a' } }, o) } });
const row = (o) => Object.assign({ id: 7, owner_id: 'u1', profile_slug: 'a', item: 'logo-design', cents: 4900, status: 'pending', stripe_session_id: null }, o);
const mk = async (orders, profiles) => { const m = await load(); const w = world(orders, profiles || []); w.wire(m); return { m, w }; };

test('a matching linked session marks the order paid; a repeat of the same event is idempotent', async () => {
  const { m, w } = await mk([row({ stripe_session_id: 'cs_1' })]);
  assert.equal((await m.handlePlanOrder(ses(), w)).outcome, 'plan_order_paid'); assert.equal(w.orders[0].status, 'paid'); assert.equal(w.orders[0].stripe_session_id, 'cs_1');
  assert.equal((await m.handlePlanOrder(ses(), w)).outcome, 'plan_order_paid'); assert.equal(w.orders[0].stripe_session_id, 'cs_1');
});
test('an orphan (no linked session, the link save failed) is recovered only when order id, profile, item and amount match exactly', async () => {
  const { m, w } = await mk([row()]);
  assert.equal((await m.handlePlanOrder(ses(), w)).outcome, 'plan_order_paid'); assert.equal(w.orders[0].status, 'paid'); assert.equal(w.orders[0].stripe_session_id, 'cs_1', 'the session is linked as it is recovered');
  for (const [name, o, e] of [['other profile', row(), { metadata: { plan_order_id: '7', item: 'logo-design', profile_slug: 'zzz' } }], ['other item', row(), { metadata: { plan_order_id: '7', item: 'event-flyer', profile_slug: 'a' } }],
    ['other amount', row(), { amount_total: 100 }], ['owner on the session differs', row(), { metadata: { plan_order_id: '7', item: 'logo-design', profile_slug: 'a', owner_id: 'u2' } }], ['already cancelled', row({ status: 'cancelled' }), {}], ['no metadata item', row(), { metadata: { plan_order_id: '7' } }]]) {
    const x = await mk([o]); assert.equal((await x.m.handlePlanOrder(ses(e), x.w)).outcome, 'needs_review', name); assert.equal(x.w.orders[0].stripe_session_id, null, name); assert.notEqual(x.w.orders[0].status, 'paid', name);
  }
  const owner = await mk([row()]); assert.equal((await owner.m.handlePlanOrder(ses({ metadata: { plan_order_id: '7', item: 'logo-design', profile_slug: 'a', owner_id: 'u1' } }), owner.w)).outcome, 'plan_order_paid');
});
test('a row linked to a DIFFERENT session is never overwritten or paid: needs_review, even with matching metadata and amount', async () => {
  const { m, w } = await mk([row({ stripe_session_id: 'cs_OLD' })]);
  assert.equal((await m.handlePlanOrder(ses({ id: 'cs_NEW' }), w)).outcome, 'needs_review');
  assert.equal(w.orders[0].stripe_session_id, 'cs_OLD'); assert.equal(w.orders[0].status, 'pending');
  const paid = await mk([row({ stripe_session_id: 'cs_OLD', status: 'paid' })]);
  assert.equal((await paid.m.handlePlanOrder(ses({ id: 'cs_NEW' }), paid.w)).outcome, 'needs_review'); assert.equal(paid.w.orders[0].stripe_session_id, 'cs_OLD');
});
const SUB = (o) => row(Object.assign({ item: 'general_monthly', mode: 'subscription', cents: 1000, status: 'paid', stripe_session_id: 'cs_1', stripe_subscription_id: 'sub_1' }, o));
const inv = (id, end, o) => ({ type: 'invoice.paid', data: { object: Object.assign({ id, subscription: 'sub_1', amount_paid: 1000, billing_reason: 'subscription_cycle', subscription_details: { metadata: { plan_order_id: '7', item: 'general_monthly', profile_slug: 'a' } }, lines: { data: [{ period: { end } }] } }, o) } });
const iso = (s) => new Date(s * 1000).toISOString();
test('a delayed OLDER invoice does not shorten a newer paid period; a newer one extends it', async () => {
  const { m, w } = await mk([SUB()], [{ slug: 'a', plan_tier: 'free', plan_paid_until: null }]);
  await m.handleInvoicePaid(inv('in_2', 2000000000), w); assert.equal(w.profiles[0].plan_paid_until, iso(2000000000)); assert.equal(w.profiles[0].plan_tier, 'general');
  await m.handleInvoicePaid(inv('in_1', 1990000000), w);                                   // the older renewal arrives late
  assert.equal(w.profiles[0].plan_paid_until, iso(2000000000), 'unchanged');
  await m.handleInvoicePaid(inv('in_3', 2010000000), w); assert.equal(w.profiles[0].plan_paid_until, iso(2010000000));
});
test('a duplicate invoice event changes nothing: one recorded row, same period, outcome says duplicate', async () => {
  const { m, w } = await mk([SUB()], [{ slug: 'a', plan_tier: 'free', plan_paid_until: null }]);
  assert.equal((await m.handleInvoicePaid(inv('in_5', 2000000000), w)).outcome, 'plan_invoice_paid');
  const snap = JSON.stringify([w.orders, w.profiles]);
  assert.equal((await m.handleInvoicePaid(inv('in_5', 2000000000), w)).outcome, 'plan_invoice_duplicate'); assert.equal(JSON.stringify([w.orders, w.profiles]), snap);
  const later = await mk([SUB()], [{ slug: 'a', plan_tier: 'general', plan_paid_until: iso(2100000000) }]);     // a duplicate of an old invoice after a newer period exists
  await later.m.handleInvoicePaid(inv('in_5', 2000000000), later.w); await later.m.handleInvoicePaid(inv('in_5', 2000000000), later.w); assert.equal(later.w.profiles[0].plan_paid_until, iso(2100000000));
});
test('checkout.session.completed for General also only extends (a late checkout event after a renewal keeps the longer period)', async () => {
  const { m, w } = await mk([row({ item: 'general_monthly', cents: 1000, stripe_session_id: 'cs_1' })], [{ slug: 'a', plan_tier: 'general', plan_paid_until: iso(2100000000) }]);
  await m.handlePlanOrder(ses({ amount_total: 1000, metadata: { plan_order_id: '7', item: 'general_monthly', profile_slug: 'a' } }), w);   // periodEnd fake = 2000000000
  assert.equal(w.profiles[0].plan_paid_until, iso(2100000000));
});
const frozen = (w) => JSON.stringify([w.orders, w.profiles]);
test('renewal grants nothing for a one-time item, a wrong subscription, a cancelled/pending order, a superseded order or another owner: needs_review, nothing changes', async () => {
  const prof = () => [{ slug: 'a', plan_tier: 'free', plan_paid_until: null }];
  const cases = [
    ['one-time item', [row({ item: 'logo-design', mode: 'payment', status: 'paid', stripe_session_id: 'cs_1', stripe_subscription_id: 'sub_1' })], inv('in_1', 2000000000, { subscription_details: { metadata: { plan_order_id: '7', item: 'general_monthly', profile_slug: 'a' } } })],
    ['one-time order that only claims a General item', [SUB({ mode: 'payment' })], inv('in_1', 2000000000)],
    ['wrong subscription id', [SUB({ stripe_subscription_id: 'sub_OTHER' })], inv('in_1', 2000000000)],
    ['order with no subscription id yet', [SUB({ stripe_subscription_id: null })], inv('in_1', 2000000000)],
    ['invoice without a subscription', [SUB()], inv('in_1', 2000000000, { subscription: null })],
    ['cancelled entitlement', [SUB({ status: 'cancelled' })], inv('in_1', 2000000000)],
    ['pending order', [SUB({ status: 'pending' })], inv('in_1', 2000000000)],
    ['other plan than the order', [SUB({ item: 'general_yearly' })], inv('in_1', 2000000000)],
    ['superseded by a newer paid subscription', [SUB(), SUB({ id: 8, stripe_session_id: 'cs_2', stripe_subscription_id: 'sub_2' })], inv('in_1', 2000000000)],
    ['metadata owner differs', [SUB()], inv('in_1', 2000000000, { subscription_details: { metadata: { plan_order_id: '7', item: 'general_monthly', profile_slug: 'a', owner_id: 'u2' } } })],
  ];
  for (const [name, orders, event] of cases) { const { m, w } = await mk(orders, prof()), snap = frozen(w); assert.equal((await m.handleInvoicePaid(event, w)).outcome, 'needs_review', name); assert.equal(frozen(w), snap, name + ': nothing changed'); assert.equal(w.profiles[0].plan_tier, 'free', name); }
  const ok = await mk([SUB()], prof()); assert.equal((await ok.m.handleInvoicePaid(inv('in_1', 2000000000), ok.w)).outcome, 'plan_invoice_paid'); assert.equal(ok.w.profiles[0].plan_tier, 'general');
});
test('a replay with no period in the payload never uses the clock: needs_review, no row, no tier, no change (invoice and checkout)', async () => {
  const noPeriod = [inv('in_1', undefined), inv('in_1', undefined, { lines: { data: [] } }), inv('in_1', undefined, { lines: null })];
  for (const e of noPeriod) { const { m, w } = await mk([SUB()], [{ slug: 'a', plan_tier: 'free', plan_paid_until: null }]), snap = frozen(w); assert.equal((await m.handleInvoicePaid(e, w)).outcome, 'needs_review'); assert.equal(frozen(w), snap); }
  const co = await mk([SUB({ status: 'pending' })], [{ slug: 'a', plan_tier: 'free', plan_paid_until: null }]); co.w.noPeriod = true;
  assert.equal((await co.m.handlePlanOrder(ses({ amount_total: 1000, subscription: 'sub_1', metadata: { plan_order_id: '7', item: 'general_monthly', profile_slug: 'a' } }), co.w)).outcome, 'needs_review');
  assert.equal(co.w.profiles[0].plan_tier, 'free'); assert.equal(co.w.profiles[0].plan_paid_until, null);
  assert.ok(!/Date\.now|new Date\(\)/.test(R('supabase/functions/stripe-webhook/plan-order.mjs')), 'no clock anywhere in the entitlement logic');
});
test('checkout records the subscription id once (never overwritten) so renewals can match it', async () => {
  const { m, w } = await mk([SUB({ status: 'pending', stripe_subscription_id: null })], [{ slug: 'a', plan_tier: 'free', plan_paid_until: null }]);
  const e = ses({ amount_total: 1000, subscription: 'sub_1', metadata: { plan_order_id: '7', item: 'general_monthly', profile_slug: 'a' } });
  await m.handlePlanOrder(e, w); assert.equal(w.orders[0].stripe_subscription_id, 'sub_1');
  await m.handlePlanOrder(ses({ amount_total: 1000, subscription: 'sub_EVIL', metadata: { plan_order_id: '7', item: 'general_monthly', profile_slug: 'a' } }), w); assert.equal(w.orders[0].stripe_subscription_id, 'sub_1');
});
test('index.ts delegates to plan-db.mjs, whose statements are the guarded ones (linked-session update, unlinked-only orphan update, forward-only period) and no unconditional write remains', () => {
  const idx = R('supabase/functions/stripe-webhook/index.ts'), db = R('supabase/functions/stripe-webhook/plan-db.mjs');
  assert.match(idx, /import \{ makePlanDb \} from "\.\/plan-db\.mjs"/); assert.match(idx, /planDb\(\)\.markPaid\(id, amount, sessionId, meta\)/); assert.match(idx, /planDb\(\)\.setTier\(slug, untilIso\)/);
  assert.ok(!/update\(\{ plan_tier: "general", plan_paid_until/.test(idx) && !/stripe_session_id: sessionId/.test(idx), 'the old unconditional writes are gone');
  assert.match(db, /\.in\('status', \['pending', 'paid'\]\)\.eq\('cents', amt \?\? -1\)\.eq\('stripe_session_id', sid\)/);
  assert.match(db, /\.eq\('status', 'pending'\)\.is\('stripe_session_id', null\)[\s\S]*\.eq\('profile_slug', slug\)\.eq\('item', item\)/); assert.match(db, /plan_paid_until\.is\.null,plan_paid_until\.lt\.\$\{until\}/);
});

test('subscription-id draft: logical rollback is primary, the destructive SQL rollback is last resort with caveats, prod had 0 rows (no backfill today)', () => {
  const sql = R('db/drafts/2026-12-25-plan-orders-subscription-id.sql'), head = sql.slice(0, sql.indexOf('-- DRAFT, NOT APPLIED.'));
  const at = (re) => { const m = re.exec(head); assert.ok(m, String(re)); return m.index; };
  const order = [at(/ROLLBACK RUNBOOK/), at(/PRIMARY ROLLBACK IS LOGICAL/), at(/redeploy the PREVIOUS stripe-webhook/), at(/LAST RESORT ONLY[^\n]*rollback\.sql[^\n]*DESTRUCTIVE/)];
  assert.deepEqual(order, [...order].sort((a, b) => a - b)); assert.match(head, /plan_orders had 0 rows when read \(KODE, 12-25 14:50 PT\)[^\n]*nothing to backfill/);
  assert.match(head, /keep the column and its unique index/); assert.match(head, /export them first/); assert.match(head, /deploy the PREVIOUS webhook first/); assert.match(head, /re-linked by hand from Stripe/);
  assert.ok(sql.indexOf('-- DRAFT, NOT APPLIED.') > 0 && /add column if not exists stripe_subscription_id/.test(sql));
});
