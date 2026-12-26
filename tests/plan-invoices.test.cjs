'use strict';
// Subscription renewals (invoice.paid) and the General tier: idempotent per invoice id, first invoice not double-counted, profile badge only while paid up.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const load = () => import(path.join(__dirname, '..', 'supabase/functions/stripe-webhook/plan-order.mjs'));
const ORDER = (o) => Object.assign({ owner_id: 'u1', profile_slug: 'a', item: 'general_monthly', mode: 'subscription', status: 'paid', stripe_subscription_id: 'sub_1', superseded: false }, o);
const inv = (o) => ({ type: 'invoice.paid', data: { object: Object.assign({ id: 'in_1', subscription: 'sub_1', amount_paid: 1000, billing_reason: 'subscription_cycle', subscription_details: { metadata: { plan_order_id: '7', item: 'general_monthly', profile_slug: 'a' } }, lines: { data: [{ period: { end: 2000000000 } }] } }, o) } });

test('invoice.paid renewal inserts one paid row from the invoice and extends the tier to the period end', async () => {
  const { handleInvoicePaid, invoiceOrderId } = await load();
  assert.equal(invoiceOrderId(inv({})), 7); assert.equal(invoiceOrderId({ type: 'invoice.paid', data: { object: { subscription_details: { metadata: {} } } } }), null); assert.equal(invoiceOrderId({ type: 'charge.refunded', data: { object: {} } }), null);
  const rows = [], tiers = [];
  const db = { findOrder: async () => ORDER(), insertInvoiceOrder: async (r) => { rows.push(r); return 1; }, setTier: async (s, u) => { tiers.push([s, u]); } };
  assert.equal((await handleInvoicePaid(inv({}), db)).outcome, 'plan_invoice_paid');
  assert.deepEqual(rows, [{ profile_slug: 'a', owner_id: 'u1', item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'paid', stripe_session_id: null, stripe_invoice_id: 'in_1' }]);
  assert.deepEqual(tiers, [['a', '2033-05-18T03:33:20.000Z']]);
});
test('the first invoice of a subscription adds no row (checkout recorded it) but still sets the tier; line-item metadata also works', async () => {
  const { handleInvoicePaid } = await load();
  const rows = [], tiers = []; const db = { findOrder: async () => ORDER(), insertInvoiceOrder: async (r) => { rows.push(r); return 1; }, setTier: async (s, u) => { tiers.push(s); } };
  await handleInvoicePaid(inv({ billing_reason: 'subscription_create' }), db); assert.equal(rows.length, 0); assert.equal(tiers.length, 1);
  const viaLine = inv({ subscription_details: null, lines: { data: [{ metadata: { plan_order_id: '7', item: 'general_yearly', profile_slug: 'a' }, period: { end: 2000000000 } }] } });
  await handleInvoicePaid(viaLine, { ...db, findOrder: async () => ORDER({ item: 'general_yearly' }) }); assert.equal(rows.length, 1); assert.equal(rows[0].item, 'general_yearly');
});
test('bad cases go to review and change nothing: zero amount, unknown order, other slug, a non-General item', async () => {
  const { handleInvoicePaid } = await load();
  let touched = 0; const db = { findOrder: async () => ORDER({ item: 'general_yearly' }), insertInvoiceOrder: async () => { touched++; return 1; }, setTier: async () => { touched++; } };
  assert.equal((await handleInvoicePaid(inv({ amount_paid: 0 }), db)).outcome, 'needs_review');
  assert.equal((await handleInvoicePaid(inv({}), { ...db, findOrder: async () => null })).outcome, 'needs_review');
  assert.equal((await handleInvoicePaid(inv({}), { ...db, findOrder: async () => ({ owner_id: 'u', profile_slug: 'zzz' }) })).outcome, 'needs_review');
  assert.equal((await handleInvoicePaid(inv({ subscription_details: { metadata: { plan_order_id: '7', item: 'logo-design', profile_slug: 'a' } } }), db)).outcome, 'needs_review');
  assert.equal(touched, 0);
});
test('index.ts routes invoice.paid before tickets, treats a unique violation as already recorded, and checkout sets the tier from the subscription period', () => {
  const idx = R('supabase/functions/stripe-webhook/index.ts');
  assert.match(idx, /invoiceOrderId\(event\) != null/); assert.ok(idx.indexOf('invoiceOrderId(event)') < idx.indexOf('if (kind === "remove_ads")'));
  assert.match(idx, /error\.code === "23505"\) return 0/); assert.match(idx, /stripe\.subscriptions\.retrieve\(session\.subscription\)\)\.current_period_end/);
  const pdb = R('supabase/functions/stripe-webhook/plan-db.mjs'); assert.match(pdb, /update\(\{ plan_tier: 'general', plan_paid_until: until \}\)\.eq\('slug', s\)/); assert.match(pdb, /plan_paid_until\.is\.null,plan_paid_until\.lt\.\$\{until\}/);
});
test('SQL draft: invoice id unique index, plan_tier free/general default free, plan_paid_until, owner-proof guard, rollback', () => {
  const s = R('db/drafts/2026-12-14-plan-invoices.sql'), rb = R('db/drafts/2026-12-14-plan-invoices.rollback.sql');
  assert.match(s, /add column if not exists stripe_invoice_id text/); assert.match(s, /create unique index if not exists plan_orders_invoice_uq[\s\S]*where stripe_invoice_id is not null/);
  assert.match(s, /plan_tier text not null default 'free'/); assert.match(s, /plan_tier in \('free','general'\)/); assert.match(s, /plan_paid_until timestamptz/);
  assert.match(s, /current_user in \('anon','authenticated'\) and not coalesce\(public\.is_admin\(\), false\)/);
  assert.match(rb, /drop column if exists plan_tier/); assert.match(rb, /drop column if exists stripe_invoice_id/);
});
test('/profile: the General badge shows only for tier general with plan_paid_until in the future, read in its own guarded query', () => {
  const js = R('assets/js/pages/profile-main.js');
  assert.match(js, /select\('plan_tier,plan_paid_until'\)/); assert.ok(!/PM_PUBLIC_COLS='[^']*plan_tier/.test(js), 'the main select is untouched so it cannot break before the SQL applies');
  assert.match(js, /d\.plan_tier==='general'&&d\.plan_paid_until&&new Date\(d\.plan_paid_until\)\.getTime\(\)>Date\.now\(\)/); assert.match(js, /pf-catbadge pf-general">General/);
});
