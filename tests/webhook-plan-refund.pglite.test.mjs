// Refunds and lost disputes of a plan payment: the REAL handlePlanRefund + makePlanDb statements run against Postgres (PGlite) with the Dec-14 drafts and both Dec-25 drafts applied. Synthetic: no Stripe, no network.
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/webhook-plan-refund.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
const R = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { makePlanDb } = await imp('supabase/functions/stripe-webhook/plan-db.mjs');
const { handlePlanOrder, handleInvoicePaid, handlePlanRefund } = await imp('supabase/functions/stripe-webhook/plan-order.mjs');
const { handle: handleTicketsEtc } = await imp('supabase/functions/stripe-webhook/webhook.mjs');
const U1 = '00000000-0000-0000-0000-000000000001', U2 = '00000000-0000-0000-0000-000000000002', TOK = { t1: U1, t2: U2 };
const iso = (s) => new Date(s * 1000).toISOString();
const NOW = 1800000000;                         // fixed "now" (seconds); every period below is relative to it
// ── PostgREST-style shim: compiles the exact supabase-js chains both functions send to SQL ────────────────────────────────────────────────────────────
const lit = (v) => (v === null || v === undefined ? 'null' : typeof v === 'number' ? String(v) : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'` : `'${String(v).replace(/'/g, "''")}'`);
const ident = (c) => { if (!/^[a-z_]+$/.test(c)) throw new Error('bad column ' + c); return c; };
function orExpr(str) { return '(' + str.split(',').map((p) => { const [c, op, ...v] = p.split('.'), val = v.join('.'); if (op === 'is') return `${ident(c)} is ${val}`; if (op === 'lt') return `${ident(c)} < ${lit(val)}`; throw new Error('op ' + op); }).join(' or ') + ')'; }
function shim(db) {
  return { from(table) {
    ident(table); const q = { op: 'select', patch: null, row: null, where: [], returning: null, single: false };
    const run = async () => {
      try {
        const w = q.where.length ? ' where ' + q.where.join(' and ') : '';
        let r;
        if (q.op === 'insert') {
          const cols = Object.keys(q.row).map(ident); r = await db.query(`insert into public.${table} (${cols.join(',')}) values (${cols.map((c) => lit(q.row[c])).join(',')}) returning ${q.returning || 'id'}`);
        } else if (q.op === 'update') {
          r = await db.query(`update public.${table} set ${Object.entries(q.patch).map(([c, v]) => `${ident(c)} = ${lit(v)}`).join(', ')}${w}${q.returning ? ' returning ' + q.returning : ''}`);
        } else r = await db.query(`select ${q.returning.split(',').map(ident).join(', ')} from public.${table}${w}`);
        return { data: q.single ? (r.rows[0] || null) : r.rows, error: null };
      } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
    };
    const b = {
      insert(row) { q.op = 'insert'; q.row = row; return b; }, update(p) { q.op = 'update'; q.patch = p; return b; }, select(c) { q.returning = c; return b; },
      eq(c, v) { q.where.push(`${ident(c)} = ${lit(v)}`); return b; }, in(c, a) { q.where.push(`${ident(c)} in (${a.map(lit).join(',')})`); return b; },
      lte(c, v) { q.where.push(`${ident(c)} <= ${lit(v)}`); return b; }, gt(c, v) { q.where.push(`${ident(c)} > ${lit(v)}`); return b; }, neq(c, v) { q.where.push(`${ident(c)} <> ${lit(v)}`); return b; },
      not(c, op, v) { q.where.push(`${ident(c)} is not ${v === null ? 'null' : lit(v)}`); return b; }, is(c, v) { q.where.push(`${ident(c)} is ${v === null ? 'null' : lit(v)}`); return b; },
      or(s) { q.where.push(orExpr(s)); return b; }, maybeSingle() { q.single = true; return b; }, single() { q.single = true; return b; },
      then(res, rej) { return run().then(res, rej); },
    };
    return b;
  }, auth: { getUser: async (t) => ({ data: { user: TOK[t] ? { id: TOK[t] } : null } }) } };
}


const DRAFTS = ['2026-12-14-plan-orders.sql', '2026-12-14-plan-invoices.sql', '2026-12-25-plan-orders-request-id.sql', '2026-12-25-plan-orders-subscription-id.sql', '2026-12-27-plan-payment-holds.sql', '2026-12-28-plan-payment-holds-event.sql'];
async function fresh(drafts = DRAFTS) {
  const d = new PGlite();
  await d.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create table public.app_admins(user_id uuid);
    create function public.is_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
    create table public.profile_meta(slug text primary key, display_name text);
    create table public.profile_owners(profile_slug text, owner_id uuid);
    insert into public.profile_meta(slug) values ('a'), ('b');
    insert into public.profile_owners values ('a','${U1}'), ('b','${U2}');`);
  for (const f of drafts) await d.exec(R('db/drafts/' + f));
  return d;
}


const wh = (d, stripe = {}) => {
  const sb = shim(d), pd = makePlanDb(sb);
  // heldPayment with a forced-interleave hook: stripe.onHeldCheck(n) runs on the n-th call (1 = the check BEFORE the grant, 2 = the re-check AFTER it) and may return {absent:true} to report a stale read
  let heldCalls = 0; const heldHook = async (r) => { const n = ++heldCalls; const h = stripe.onHeldCheck ? await stripe.onHeldCheck(n) : undefined; if (h && h.absent) return []; return pd.heldPayment(r); };
  const rd = { getSubscription: async (id) => (stripe.subs && id in stripe.subs ? stripe.subs[id] : { id, status: 'active' }), cancelSubscription: async (id, key) => { if (stripe.cancelFails === true || stripe.cancelFails > 0) { if (typeof stripe.cancelFails === 'number') stripe.cancelFails--; throw new Error('stripe down'); } stripe.cancels.push([id, key]); stripe.subs = { ...(stripe.subs || {}), [id]: { status: 'canceled' } }; },
      getCharge: async (id) => (stripe.charges || {})[id] || null, getInvoice: async (id) => (stripe.invoices || {})[id] || null, findByInvoice: (i) => pd.findByInvoice(i), getOrder: (i) => pd.getOrder(i), holdPayment: async (r, o, why, ev) => { if (stripe.holdFails) throw new Error('hold blip'); if (stripe.beforeHold) await stripe.beforeHold(); const x = await pd.holdPayment(r, o, why, ev); if (stripe.afterHold) await stripe.afterHold(); return x; },
      cancelOrder: (i) => pd.cancelOrder(i), otherPaidGeneral: (s, x) => pd.otherPaidGeneral(s, x), endTier: async (s) => { if (stripe.endTierFails > 0) { stripe.endTierFails--; throw new Error('db blip'); } return pd.endTier(s); }, shortenTo: (s, a, b, n) => pd.shortenTo(s, a, b, n), now: () => NOW * 1000 };
  const insertInvoiceOrder = async (row) => { const { error } = await sb.from('plan_orders').insert(row); if (error) { if (error.code === '23505') return 0; throw new Error(error.message); } return 1; };
  return {
    pd,
    pay: (event, periodEnds = {}) => handleInvoicePaid(event, { findOrder: (id) => pd.findOrder(id), heldPayment: heldHook, reconcileRefund: (e) => handlePlanRefund(e, rd), insertInvoiceOrder: async (row) => { const x = await insertInvoiceOrder(row); if (stripe.afterInsert) await stripe.afterInsert(); return x; }, findByInvoice: (i) => pd.findByInvoice(i), getOrder: (i) => pd.getOrder(i), otherPaidGeneral: (s, x) => pd.otherPaidGeneral(s, x), endTier: (s) => pd.endTier(s), shortenTo: (s, a, b, n) => pd.shortenTo(s, a, b, n), now: () => NOW * 1000, setTier: async (s, u) => { if (stripe.beforeTier) await stripe.beforeTier(); const x = await pd.setTier(s, u); if (stripe.afterTier) await stripe.afterTier(); return x; } })
      .then((r) => r || handlePlanOrder(event, { heldPayment: heldHook, reconcileRefund: (e) => handlePlanRefund(e, rd), markPaid: async (...a) => { const x = await pd.markPaid(...a); if (stripe.afterMark) await stripe.afterMark(); return x; }, linkSubscription: (id, sub) => pd.linkSubscription(id, sub), periodEnd: async (s) => periodEnds[s.subscription] || null, findByInvoice: (i) => pd.findByInvoice(i), getOrder: (i) => pd.getOrder(i), otherPaidGeneral: (s, x) => pd.otherPaidGeneral(s, x), endTier: (s) => pd.endTier(s), shortenTo: (s, a, b, n) => pd.shortenTo(s, a, b, n), now: () => NOW * 1000, setTier: async (s, u) => { if (stripe.beforeTier) await stripe.beforeTier(); const x = await pd.setTier(s, u); if (stripe.afterTier) await stripe.afterTier(); return x; } })),
    cancels: stripe.cancels = stripe.cancels || [],
    refund: (event) => handlePlanRefund(event, rd),
  };
};
const add = (d, o) => d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id, stripe_subscription_id, stripe_invoice_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
  [o.slug || 'a', o.owner || U1, o.item, o.cents, o.mode || 'payment', o.status || 'paid', o.sid || null, o.sub || null, o.inv || null]).then((r) => r.rows[0].id);
const setMeta = (d, slug, tier, until) => d.query(`update public.profile_meta set plan_tier=$2, plan_paid_until=$3 where slug=$1`, [slug, tier, until ? iso(until) : null]);
const status = async (d, id) => (await d.query('select status from public.plan_orders where id=$1', [id])).rows[0].status;
const meta = async (d, slug = 'a') => { const r = (await d.query('select plan_tier, plan_paid_until from public.profile_meta where slug=$1', [slug])).rows[0]; return { tier: r.plan_tier, until: r.plan_paid_until ? r.plan_paid_until.toISOString() : null }; };
const snap = async (d) => JSON.stringify([(await d.query('select * from public.plan_orders order by id')).rows, (await d.query('select slug, plan_tier, plan_paid_until from public.profile_meta order by slug')).rows]);
const refunded = (o) => ({ id: 'evt_r', type: 'charge.refunded', data: { object: { id: 'ch_1', object: 'charge', refunded: true, amount_refunded: o.amount, ...o } } });
const invoiceDoc = (id, orderId, start, end, item = 'general_monthly', sub = 'sub_1', reason = 'subscription_create') => ({ id, subscription: sub, billing_reason: reason, subscription_details: { metadata: { plan_order_id: String(orderId), item, profile_slug: 'a', owner_id: U1 } }, lines: { data: [{ period: { start, end } }] } });
const MONTH = 30 * 86400;

test('a FULL refund of a one-time plan payment cancels that order; nothing else changes', { skip }, async () => {
  const d = await fresh(), w = wh(d), id = await add(d, { item: 'logo-design', cents: 4900, sid: 'cs_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const other = await add(d, { item: 'event-flyer', cents: 1500, sid: 'cs_2' });
  const r = await w.refund(refunded({ amount: 4900, metadata: { plan_order_id: String(id), item: 'logo-design', profile_slug: 'a', owner_id: U1 } }));
  assert.equal(r.outcome, 'plan_refunded'); assert.equal(await status(d, id), 'cancelled'); assert.equal(await status(d, other), 'paid');
  assert.deepEqual(await meta(d), { tier: 'general', until: iso(NOW + MONTH) }, 'a fixed-price service has no tier to end');
});

test('a FULL refund of the only General payment ends the plan (tier free, no period)', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const w = wh(d, { invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } });
  const r = await w.refund(refunded({ amount: 1000, invoice: 'in_0', metadata: {} }));
  assert.equal(r.outcome, 'plan_refunded'); assert.equal(r.detail.tier, 'ended'); assert.equal(await status(d, id), 'cancelled'); assert.deepEqual(await meta(d), { tier: 'free', until: null });
  assert.deepEqual(await meta(d, 'b'), { tier: 'free', until: null }, 'other profiles untouched');
});

test('a full refund with another paid General order keeps the plan: an older period changes nothing, the LATEST period is cut back to its start; the last one ends it', { skip }, async () => {
  const d = await fresh(), base = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' });
  const ren = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'paid', inv: 'in_1' }); await setMeta(d, 'a', 'general', NOW + 2 * MONTH);
  const w = wh(d, { invoices: { in_0: invoiceDoc('in_0', base, NOW, NOW + MONTH), in_1: invoiceDoc('in_1', base, NOW + MONTH, NOW + 2 * MONTH) } });
  let r = await w.refund(refunded({ id: 'ch_a', amount: 1000, invoice: 'in_0', metadata: {} }));                         // the OLD period: the renewal still covers the profile
  assert.equal(r.outcome, 'plan_refunded'); assert.equal(r.detail.tier, 'unchanged'); assert.equal(await status(d, base), 'cancelled'); assert.equal(await status(d, ren), 'paid');
  assert.deepEqual(await meta(d), { tier: 'general', until: iso(NOW + 2 * MONTH) });
  const d2 = await fresh(), b2 = await add(d2, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }), r2 = await add(d2, { item: 'general_monthly', cents: 1000, mode: 'subscription', inv: 'in_1' });
  await setMeta(d2, 'a', 'general', NOW + 2 * MONTH); const w2 = wh(d2, { invoices: { in_1: invoiceDoc('in_1', b2, NOW + MONTH, NOW + 2 * MONTH) } });
  r = await w2.refund(refunded({ id: 'ch_b', amount: 1000, invoice: 'in_1', metadata: {} }));                              // the LATEST period: cut back to where it started, base order still covers it
  assert.equal(r.detail.tier, 'shortened'); assert.equal(await status(d2, r2), 'cancelled'); assert.deepEqual(await meta(d2), { tier: 'general', until: iso(NOW + MONTH) });
  r = await wh(d2, { invoices: { in_0: invoiceDoc('in_0', b2, NOW, NOW + MONTH) } }).refund(refunded({ id: 'ch_c', amount: 1000, invoice: 'in_0', metadata: {} }));      // now the base one: nothing left
  assert.equal(r.detail.tier, 'ended'); assert.deepEqual(await meta(d2), { tier: 'free', until: null });
  // a cut-back period that is already in the past lapses the tier
  const d3 = await fresh(), b3 = await add(d3, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await add(d3, { item: 'general_monthly', cents: 1000, mode: 'subscription', inv: 'in_1' });
  await setMeta(d3, 'a', 'general', NOW + 10 * 86400); await wh(d3, { invoices: { in_1: invoiceDoc('in_1', b3, NOW - 20 * 86400, NOW + 10 * 86400) } }).refund(refunded({ id: 'ch_d', amount: 1000, invoice: 'in_1', metadata: {} }));
  assert.equal((await meta(d3)).tier, 'free', 'the remaining coverage ended before now');
});

test('a PARTIAL refund changes nothing and is needs_review; a charge that does not match its order is needs_review too', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const w = wh(d, { invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } }), before = await snap(d);
  const r = await w.refund({ ...refunded({ amount: 400, invoice: 'in_0', metadata: {} }), data: { object: { id: 'ch_p', refunded: false, amount_refunded: 400, amount: 1000, invoice: 'in_0', metadata: {} } } });
  assert.equal(r.outcome, 'needs_review'); assert.equal(r.detail.reason, 'partial_refund'); assert.equal(await snap(d), before);
  for (const [name, o] of [['amount', { amount: 999, invoice: 'in_0', metadata: {} }], ['slug', { metadata: { plan_order_id: String(id), profile_slug: 'b' } }], ['owner', { metadata: { plan_order_id: String(id), owner_id: U2 } }], ['order missing', { metadata: { plan_order_id: '99999' } }]]) {
    const x = await w.refund(refunded({ amount: 1000, ...o })); assert.equal(x.outcome, 'needs_review', name); assert.equal(await snap(d), before, name);
  }
});

test('a repeated or out-of-order refund event is a no-op; a refund that beats the payment event cancels the pending order so the late payment grants nothing', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const w = wh(d, { invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } }), ev = refunded({ amount: 1000, invoice: 'in_0', metadata: {} });
  assert.equal((await w.refund(ev)).outcome, 'plan_refunded'); const after = await snap(d);
  assert.equal((await w.refund(ev)).outcome, 'plan_refund_duplicate'); assert.equal(await snap(d), after, 'duplicate: nothing changes');
  // a renewal invoice for the cancelled base order is refused afterwards (needs_review), the tier stays free
  const late = await w.pay({ type: 'invoice.paid', data: { object: { id: 'in_9', subscription: 'sub_1', amount_paid: 1000, billing_reason: 'subscription_cycle', subscription_details: { metadata: { plan_order_id: String(id), item: 'general_monthly', profile_slug: 'a', owner_id: U1 } }, lines: { data: [{ period: { end: NOW + 3 * MONTH } }] } } } });
  assert.equal(late.outcome, 'needs_review'); assert.equal((await meta(d)).tier, 'free');
  // refund first, payment later: a ONE-TIME order is cancelled so the late payment grants nothing (a subscription order is a person's decision, see the billing_not_confirmed test)
  const p = await add(d, { item: 'logo-design', cents: 4900, status: 'pending', sid: 'cs_2' }), before = await snap(d);
  const early = await w.refund(refunded({ id: 'ch_e', amount: 4900, metadata: { plan_order_id: String(p), profile_slug: 'a', owner_id: U1 } }));
  assert.equal(early.outcome, 'plan_refunded'); assert.equal(await status(d, p), 'cancelled'); assert.notEqual(await snap(d), before);
  const paid = await w.pay({ type: 'checkout.session.completed', data: { object: { id: 'cs_2', payment_status: 'paid', amount_total: 4900, metadata: { plan_order_id: String(p), item: 'logo-design', profile_slug: 'a' } } } });
  assert.equal(paid.outcome, 'needs_review'); assert.equal(await status(d, p), 'cancelled', 'the late payment event marks nothing paid');
});

test('a LOST dispute ends the plan like a full refund; a won or open dispute does nothing here', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const w = wh(d, { charges: { ch_9: { id: 'ch_9', amount: 1000, refunded: false, invoice: 'in_0', metadata: {} } }, invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } });
  const dsp = (status, type = 'charge.dispute.closed') => ({ id: 'evt_d', type, data: { object: { id: 'dp_1', charge: 'ch_9', status } } });
  assert.equal(await w.refund(dsp('won')), null); assert.equal(await w.refund(dsp('needs_response', 'charge.dispute.created')), null); assert.equal((await meta(d)).tier, 'general');
  const r = await w.refund(dsp('lost')); assert.equal(r.outcome, 'plan_refunded'); assert.equal(r.detail.via, 'dispute_lost'); assert.equal(await status(d, id), 'cancelled'); assert.deepEqual(await meta(d), { tier: 'free', until: null });
  assert.equal((await w.refund(dsp('lost'))).outcome, 'plan_refund_duplicate');
});

test('ticket and unknown payments are not touched: handlePlanRefund returns null, so the ticket / VS handlers run exactly as before', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'logo-design', cents: 4900, sid: 'cs_1' }), w = wh(d, { charges: { ch_t: { id: 'ch_t', amount: 2000, metadata: { event_id: '5' } } } }), before = await snap(d);
  const tix = refunded({ amount: 2000, payment_intent: 'pi_t', metadata: { event_id: '5' } });
  assert.equal(await w.refund(tix), null); assert.equal(await w.refund(refunded({ amount: 2000, payment_intent: 'pi_u', metadata: {} })), null, 'unknown payment ignored here'); assert.equal(await w.refund({ ...tix, type: 'charge.dispute.closed', data: { object: { id: 'dp', charge: 'ch_t', status: 'lost' } } }), null);
  assert.equal(await snap(d), before); assert.equal(await status(d, id), 'paid');
  const calls = []; const res = await handleTicketsEtc(tix, { rpc: async (n) => { calls.push(n); return { data: { refunded_rows: 1 }, error: null }; }, ledger: async () => {}, log: () => {}, listRefunds: async () => [] });
  assert.equal(res.status, 200); assert.ok(calls.includes('refund_ticket_order'), 'the ticket refund still runs its RPC');
  // wiring: the plan path runs first and only returns when it handled the event; everything else falls through to the unchanged ticket code
  const idx = R('supabase/functions/stripe-webhook/index.ts'), h = idx.indexOf('(H) a FULL refund'), a = idx.indexOf('(A) wifi-remote licence'), c = idx.indexOf('(C) tickets');
  assert.ok(h > 0 && h < a && a < c); assert.match(idx.slice(h, a), /if \(res\) \{ await ledger\(event, res\.outcome[^]*?return new Response\("ok", \{ status: 200 \}\); \}/);
  assert.match(R('supabase/functions/stripe-webhook/DEPLOY.md'), /plan_refund_duplicate[^]*charge\.refunded[^]*charge\.dispute\.closed/);
});

test('subscription: a full refund cancels the order\'s own Stripe subscription ONCE (no proration, key kilrefundcancel:<order id>); a duplicate refund does not cancel again', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const st = { invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } }, w = wh(d, st), ev = refunded({ amount: 1000, invoice: 'in_0', metadata: {} });
  const r = await w.refund(ev); assert.equal(r.outcome, 'plan_refunded'); assert.equal(r.detail.subscription, 'canceled'); assert.deepEqual(st.cancels, [['sub_1', 'kilrefundcancel:' + id]]);
  assert.equal((await w.refund(ev)).outcome, 'plan_refund_duplicate'); assert.equal(st.cancels.length, 1, 'a repeated event never cancels twice');
  // the renewal of a refunded plan is refused if Stripe still sent it (belt and braces), and a refund of a RENEWAL row cancels the BASE order's subscription
  const d2 = await fresh(), b2 = await add(d2, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); const ren = await add(d2, { item: 'general_monthly', cents: 1000, mode: 'subscription', inv: 'in_1' });
  await setMeta(d2, 'a', 'general', NOW + 2 * MONTH); const st2 = { invoices: { in_1: invoiceDoc('in_1', b2, NOW + MONTH, NOW + 2 * MONTH) } };
  assert.equal((await wh(d2, st2).refund(refunded({ id: 'ch_r', amount: 1000, invoice: 'in_1', metadata: {} }))).detail.subscription, 'canceled'); assert.deepEqual(st2.cancels, [['sub_1', 'kilrefundcancel:' + b2]]); assert.equal(await status(d2, ren), 'cancelled');
});

test('subscription: a lost dispute cancels it; partial refunds, already-canceled subscriptions, one-time orders and pending orders make no cancel call', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const st = { charges: { ch_9: { id: 'ch_9', amount: 1000, refunded: false, invoice: 'in_0', metadata: {} } }, invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } }, w = wh(d, st);
  const partial = { id: 'e', type: 'charge.refunded', data: { object: { id: 'ch_p', refunded: false, amount_refunded: 300, amount: 1000, invoice: 'in_0', metadata: {} } } };
  assert.equal((await w.refund(partial)).outcome, 'needs_review'); assert.equal(st.cancels.length, 0, 'partial: no cancel');
  assert.equal((await w.refund({ id: 'e', type: 'charge.dispute.closed', data: { object: { id: 'dp', charge: 'ch_9', status: 'lost' } } })).detail.subscription, 'canceled'); assert.deepEqual(st.cancels, [['sub_1', 'kilrefundcancel:' + id]]);
  // already canceled at Stripe: nothing to cancel, still plan_refunded
  const d2 = await fresh(), i2 = await add(d2, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }), st2 = { subs: { sub_1: { status: 'canceled' } }, invoices: { in_0: invoiceDoc('in_0', i2, NOW, NOW + MONTH) } };
  const r2 = await wh(d2, st2).refund(refunded({ amount: 1000, invoice: 'in_0', metadata: {} })); assert.equal(r2.outcome, 'plan_refunded'); assert.equal(r2.detail.subscription, 'already_canceled'); assert.equal(st2.cancels.length, 0);
  // one-time and pending orders
  const d3 = await fresh(), o3 = await add(d3, { item: 'logo-design', cents: 4900, sid: 'cs_1' }), st3 = {}; await wh(d3, st3).refund(refunded({ amount: 4900, metadata: { plan_order_id: String(o3), profile_slug: 'a' } })); assert.equal(st3.cancels.length, 0, 'one-time: no cancel call');
  const d4 = await fresh(), o4 = await add(d4, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'pending', sid: 'cs_1' }), st4 = {}; await wh(d4, st4).refund(refunded({ amount: 1000, metadata: { plan_order_id: String(o4), profile_slug: 'a' } })); assert.equal(st4.cancels.length, 0, 'pending: nothing was ever billed');
});

test('subscription: a failed cancel, or a subscription that is not the order\'s own, is needs_review (the order is still cancelled, the tier ended, no throw)', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const st = { cancelFails: true, invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } }, w = wh(d, st);
  const r = await w.refund(refunded({ amount: 1000, invoice: 'in_0', metadata: {} })); assert.equal(r.status, 200); assert.equal(r.outcome, 'needs_review'); assert.equal(r.detail.reason, 'subscription_cancel_failed');
  assert.equal(await status(d, id), 'cancelled'); assert.deepEqual(await meta(d), { tier: 'free', until: null });
  const d2 = await fresh(), i2 = await add(d2, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d2, 'a', 'general', NOW + MONTH);
  const st2 = { invoices: { in_0: invoiceDoc('in_0', i2, NOW, NOW + MONTH, 'general_monthly', 'sub_OTHER') } };
  const r2 = await wh(d2, st2).refund(refunded({ amount: 1000, invoice: 'in_0', metadata: {} })); assert.equal(r2.outcome, 'needs_review'); assert.match(r2.detail.reason, /unverified|not_matched/); assert.equal(st2.cancels.length, 0, 'never cancel a subscription that is not the order\'s own');
  const d3 = await fresh(), i3 = await add(d3, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1' }), st3 = { invoices: { in_0: invoiceDoc('in_0', i3, NOW, NOW + MONTH) } };       // no subscription id recorded on the order
  assert.equal((await wh(d3, st3).refund(refunded({ amount: 1000, invoice: 'in_0', metadata: {} }))).outcome, 'needs_review'); assert.equal(st3.cancels.length, 0);
  assert.match(R('supabase/functions/stripe-webhook/index.ts'), /subscriptions\.cancel\(id, \{ prorate: false, invoice_now: false \}, \{ idempotencyKey: key \}\)/);
});

test('retry: endTier throws once (500, Stripe retries) -> the retry finishes the job; the subscription cancel fails once (needs_review) -> a replay cancels exactly once; later replays are duplicates', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const st = { endTierFails: 1, invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } }, w = wh(d, st), ev = refunded({ amount: 1000, invoice: 'in_0', metadata: {} });
  await assert.rejects(() => w.refund(ev), /db blip/);                                             // index.ts answers 500 for a throw, so Stripe redelivers
  assert.equal(await status(d, id), 'cancelled'); assert.equal((await meta(d)).tier, 'general', 'the tier step did not run yet'); assert.equal(st.cancels.length, 0);
  const r = await w.refund(ev); assert.equal(r.outcome, 'plan_refunded', 'the retry sees the cancelled row and still finishes'); assert.equal(r.detail.tier, 'ended'); assert.deepEqual(await meta(d), { tier: 'free', until: null }); assert.deepEqual(st.cancels, [['sub_1', 'kilrefundcancel:' + id]]);
  assert.equal((await w.refund(ev)).outcome, 'plan_refund_duplicate'); assert.equal(st.cancels.length, 1);
  const d2 = await fresh(), i2 = await add(d2, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d2, 'a', 'general', NOW + MONTH);
  const st2 = { cancelFails: 1, invoices: { in_0: invoiceDoc('in_0', i2, NOW, NOW + MONTH) } }, w2 = wh(d2, st2);
  const f = await w2.refund(ev); assert.equal(f.outcome, 'needs_review'); assert.equal(st2.cancels.length, 0); assert.equal((await meta(d2)).tier, 'free', 'the tier already ended');
  const ok = await w2.refund(ev); assert.equal(ok.outcome, 'plan_refunded'); assert.equal(ok.detail.subscription, 'canceled'); assert.deepEqual(st2.cancels, [['sub_1', 'kilrefundcancel:' + i2]]);
  assert.equal((await w2.refund(ev)).outcome, 'plan_refund_duplicate'); assert.equal(st2.cancels.length, 1, 'exactly once overall');
  // a never-paid cancelled row (a refund that beat the payment) is a duplicate and never touches a tier
  const d3 = await fresh(), p3 = await add(d3, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'cancelled', sid: 'cs_9' }); await setMeta(d3, 'a', 'general', NOW + MONTH);
  const r3 = await wh(d3, {}).refund(refunded({ amount: 1000, metadata: { plan_order_id: String(p3), profile_slug: 'a' } })); assert.equal(r3.outcome, 'plan_refund_duplicate'); assert.equal((await meta(d3)).tier, 'general');
});

test('unreadable Stripe data never looks like "not a plan payment": a failed invoice read (no renewal row) or charge read throws so index.ts answers 500 and Stripe retries; a known renewal row still resolves', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH); const before = await snap(d);
  const w = wh(d, { invoices: {}, charges: {} });                                                   // invoices.retrieve / charges.retrieve fail
  await assert.rejects(() => w.refund(refunded({ amount: 1000, invoice: 'in_0', metadata: {} })), /invoice in_0 unavailable/);
  await assert.rejects(() => w.refund({ id: 'e', type: 'charge.dispute.closed', data: { object: { id: 'dp', charge: 'ch_gone', status: 'lost' } } }), /unavailable/);
  assert.equal(await snap(d), before, 'nothing changed');
  // a renewal row we already hold identifies the payment even if Stripe cannot be read (no period, so no trim; the order is cancelled)
  const ren = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', inv: 'in_7' });
  const r = await w.refund(refunded({ id: 'ch_7', amount: 1000, invoice: 'in_7', metadata: {} })); assert.equal(await status(d, ren), 'cancelled'); assert.ok(r);
  const idx = R('supabase/functions/stripe-webhook/index.ts'), h = idx.indexOf('(H) a FULL refund'), a = idx.indexOf('(A) wifi-remote licence');
  assert.match(idx.slice(h, a), /catch \(e\) \{[^]*?return new Response\("handler error", \{ status: 500 \}\)/);
});

test('item 1: a refund whose invoice has no renewal row maps to the BASE order only for its FIRST invoice (subscription_create) of its OWN subscription; any other invoice is needs_review (no cancel, no tier change)', { skip }, async () => {
  const mk = async () => { const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH); return [d, id]; };
  // a RENEWAL refunded before its invoice.paid was recorded (no row yet): billing_reason subscription_cycle
  let [d, id] = await mk(); let st = { invoices: { in_9: invoiceDoc('in_9', id, NOW + MONTH, NOW + 2 * MONTH, 'general_monthly', 'sub_1', 'subscription_cycle') } }, before = await snap(d);
  let r = await wh(d, st).refund(refunded({ id: 'ch_9', amount: 1000, invoice: 'in_9', metadata: {} })); assert.equal(r.outcome, 'needs_review'); assert.match(r.detail.reason, /renewal_refund_not_matched/); assert.equal(await snap(d), before, 'base order untouched, tier untouched'); assert.equal(st.cancels.length, 0);
  // same shape, but no billing_reason at all / manual invoice: never the base order
  for (const reason of [null, 'manual', 'subscription_update']) { [d, id] = await mk(); st = { invoices: { in_9: invoiceDoc('in_9', id, NOW, NOW + MONTH, 'general_monthly', 'sub_1', reason) } }; before = await snap(d);
    r = await wh(d, st).refund(refunded({ amount: 1000, invoice: 'in_9', metadata: {} })); assert.equal(r.outcome, 'needs_review', String(reason)); assert.equal(await snap(d), before); assert.equal(st.cancels.length, 0); }
  // first invoice but of ANOTHER subscription, or a base order with no recorded subscription, or another profile / owner
  for (const [name, inv, order] of [['other subscription', invoiceDoc('in_9', 0, NOW, NOW + MONTH, 'general_monthly', 'sub_OTHER'), {}], ['no subscription recorded', null, { nosub: true }]]) {
    [d, id] = await mk(); if (order.nosub) await d.query('update public.plan_orders set stripe_subscription_id = null where id=$1', [id]); const doc = inv || invoiceDoc('in_9', id, NOW, NOW + MONTH); doc.subscription_details.metadata.plan_order_id = String(id);
    st = { invoices: { in_9: doc } }; before = await snap(d); r = await wh(d, st).refund(refunded({ amount: 1000, invoice: 'in_9', metadata: {} })); assert.equal(r.outcome, 'needs_review', name); assert.equal(await snap(d), before, name); assert.equal(st.cancels.length, 0, name);
  }
  // the genuine first invoice still maps and refunds (the existing flows above); and a renewal that HAS its row is found by the row, not by the fallback
  [d, id] = await mk(); st = { invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } }; assert.equal((await wh(d, st).refund(refunded({ amount: 1000, invoice: 'in_0', metadata: {} }))).outcome, 'plan_refunded');
});

test('item 3: a refund of a subscription order that was never confirmed paid is needs_review (billing not confirmed): the row, the tier and the subscription are left alone; a one-time unpaid order is still just cancelled', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'pending', sid: 'cs_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const st = { invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } }, w = wh(d, st), before = await snap(d);
  const r = await w.refund(refunded({ amount: 1000, invoice: 'in_0', metadata: {} })); assert.equal(r.outcome, 'needs_review'); assert.equal(r.detail.reason, 'billing_not_confirmed');
  assert.equal(await snap(d), before, 'nothing changed'); assert.equal(st.cancels.length, 0, 'no blind subscription cancel'); assert.equal(await status(d, id), 'pending');
  const r2 = await w.refund(refunded({ id: 'ch_m', amount: 1000, metadata: { plan_order_id: String(id), profile_slug: 'a' } })); assert.equal(r2.outcome, 'needs_review');
  const o = await add(d, { item: 'logo-design', cents: 4900, status: 'pending', sid: 'cs_7' }); assert.equal((await w.refund(refunded({ id: 'ch_o', amount: 4900, metadata: { plan_order_id: String(o), profile_slug: 'a' } }))).outcome, 'plan_refunded'); assert.equal(await status(d, o), 'cancelled');
});

test('item 2: shortenTo is idempotent: a failure of either statement throws (500, Stripe retries) and the retry cuts back and lapses the tier; the lapse never touches a profile that is not at the cut-back point', { skip }, async () => {
  const run = async (failOn) => {
    const d = await fresh(), base = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }), r1 = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', inv: 'in_1' });
    await setMeta(d, 'a', 'general', NOW + 10 * 86400); const st = { invoices: { in_1: invoiceDoc('in_1', base, NOW - 20 * 86400, NOW + 10 * 86400) } };
    const sb0 = shim(d); let armed = true;
    const sb = { from: (t) => { const b = sb0.from(t); const u = b.update.bind(b); b.update = (p) => { const bb = u(p); if (armed && failOn(p)) { armed = false; bb.then = (res) => Promise.resolve({ data: null, error: { message: 'blip' } }).then(res); } return bb; }; return b; } };
    const pd = makePlanDb(sb), w = { refund: (ev) => handlePlanRefund(ev, { getSubscription: async (id) => ({ status: (st.cancels || []).some((c) => c[0] === id) ? 'canceled' : 'active' }), cancelSubscription: async (id, key) => { (st.cancels = st.cancels || []).push([id, key]); }, getCharge: async () => null, getInvoice: async (i) => st.invoices[i] || null, findByInvoice: (i) => pd.findByInvoice(i), getOrder: (i) => pd.getOrder(i), cancelOrder: (i) => pd.cancelOrder(i), otherPaidGeneral: (a, b) => pd.otherPaidGeneral(a, b), endTier: (a) => pd.endTier(a), shortenTo: (a, b, c, e) => pd.shortenTo(a, b, c, e), now: () => NOW * 1000 }) };
    const ev = refunded({ id: 'ch_1', amount: 1000, invoice: 'in_1', metadata: {} });
    await assert.rejects(() => w.refund(ev), /blip/); assert.equal(await status(d, r1), 'cancelled');
    const r = await w.refund(ev); assert.equal(r.outcome, 'plan_refunded'); assert.equal((await meta(d)).tier, 'free', 'the retry lapsed the tier'); assert.equal((await meta(d)).until, iso(NOW - 20 * 86400));
    assert.equal((await w.refund(ev)).outcome, 'plan_refund_duplicate'); return d;
  };
  await run((p) => 'plan_paid_until' in p);                       // the cut-back statement fails: nothing changed, the retry does both
  await run((p) => p.plan_tier === 'free');                       // the lapse statement fails after the cut-back succeeded: the retry sees 0 rows on the cut-back and still lapses
  // scoped: a General profile NOT sitting at the cut-back point is left alone
  const d = await fresh(), pd = makePlanDb(shim(d)); await setMeta(d, 'a', 'general', NOW - 5 * 86400);
  assert.equal(await pd.shortenTo('a', iso(NOW - 20 * 86400), iso(NOW - 10 * 86400), iso(NOW)), 0); assert.deepEqual(await meta(d), { tier: 'general', until: iso(NOW - 5 * 86400) });
});

const holds = async (d) => (await d.query('select ref from public.plan_payment_holds order by ref')).rows.map((r) => r.ref);
const renewalPaid = (orderId, inv = 'in_9', pi = 'pi_9', end = NOW + 2 * MONTH) => ({ type: 'invoice.paid', data: { object: { id: inv, payment_intent: pi, subscription: 'sub_1', amount_paid: 1000, billing_reason: 'subscription_cycle', subscription_details: { metadata: { plan_order_id: String(orderId), item: 'general_monthly', profile_slug: 'a', owner_id: U1 } }, lines: { data: [{ period: { start: end - MONTH, end } }] } } } });
const sessionDone = (id, orderId, extra = {}) => ({ type: 'checkout.session.completed', data: { object: { id, payment_status: 'paid', amount_total: 1000, subscription: 'sub_1', payment_intent: null, metadata: { plan_order_id: String(orderId), item: 'general_monthly', profile_slug: 'a', owner_id: U1 }, ...extra } } });

test('Echo (a): a renewal refunded before its invoice.paid is held; the SAME invoice.paid then grants nothing (no row, no extension, still 200 needs_review refunded_before_paid); a DIFFERENT invoice still renews', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const st = { invoices: { in_9: invoiceDoc('in_9', id, NOW + MONTH, NOW + 2 * MONTH, 'general_monthly', 'sub_1', 'subscription_cycle') } }, w = wh(d, st);
  const r = await w.refund(refunded({ id: 'ch_9', amount: 1000, invoice: 'in_9', payment_intent: 'pi_9', metadata: {} })); assert.equal(r.outcome, 'needs_review');
  assert.deepEqual(await holds(d), ['ch_9', 'in_9', 'pi_9'], 'the exact payment is recorded before the event is acknowledged');
  const before = await snap(d), late = await w.pay(renewalPaid(id));
  assert.equal(late.outcome, 'needs_review'); assert.equal(late.detail.reason, 'refunded_before_paid'); assert.equal(await snap(d), before, 'no renewal row, tier and period untouched');
  assert.equal((await w.pay(renewalPaid(id))).outcome, 'needs_review', 'every replay stays held');
  // the same pi under a different invoice id is the same payment; an unrelated invoice of the same subscription renews normally
  const other = await w.pay(renewalPaid(id, 'in_10', 'pi_10', NOW + 4 * MONTH)); assert.equal(other.outcome, 'plan_invoice_paid'); assert.equal((await meta(d)).until, iso(NOW + 4 * MONTH));
});

test('Echo (b): a refund of a PENDING initial subscription order is held; the SAME checkout.session.completed then marks nothing paid, links nothing, extends nothing; another session still pays', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'pending', sid: 'cs_1' });
  const st = { invoices: { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) } }, w = wh(d, st);
  const r = await w.refund(refunded({ id: 'ch_0', amount: 1000, invoice: 'in_0', payment_intent: 'pi_0', metadata: {} })); assert.equal(r.outcome, 'needs_review'); assert.equal(r.detail.reason, 'billing_not_confirmed');
  assert.deepEqual(await holds(d), ['ch_0', 'cs_1', 'in_0', 'pi_0'], 'invoice, payment intent, charge and the order\'s checkout session');
  const before = await snap(d), late = await w.pay(sessionDone('cs_1', id, { invoice: 'in_0' }), { sub_1: NOW + MONTH });
  assert.equal(late.outcome, 'needs_review'); assert.equal(late.detail.reason, 'refunded_before_paid'); assert.equal(await snap(d), before, 'still pending, no subscription link, no tier'); assert.equal(await status(d, id), 'pending');
  // held by session id alone, and by invoice id alone (a session object that carries only one of them)
  assert.equal((await w.pay(sessionDone('cs_1', id), { sub_1: NOW + MONTH })).outcome, 'needs_review');
  assert.equal((await w.pay(sessionDone('cs_x', id, { invoice: 'in_0' }), { sub_1: NOW + MONTH })).outcome, 'needs_review');
  assert.equal(await snap(d), before);
  // an unrelated good checkout (another order, another session) still pays and extends
  const good = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'pending', sid: 'cs_good', slug: 'b', owner: U2 });
  const ok = await w.pay({ type: 'checkout.session.completed', data: { object: { id: 'cs_good', payment_status: 'paid', amount_total: 1000, subscription: 'sub_g', invoice: 'in_g', payment_intent: null, metadata: { plan_order_id: String(good), item: 'general_monthly', profile_slug: 'b', owner_id: U2 } } } }, { sub_g: NOW + MONTH });
  assert.equal(ok.outcome, 'plan_order_paid'); assert.equal(await status(d, good), 'paid'); assert.equal((await meta(d, 'b')).tier, 'general');
});

test('hold is durable and idempotent: a failed hold write throws (500, nothing acknowledged) and the retry holds; a replayed refund does not fail on the existing hold', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' });
  const st = { holdFails: true, invoices: { in_9: invoiceDoc('in_9', id, NOW + MONTH, NOW + 2 * MONTH, 'general_monthly', 'sub_1', 'subscription_cycle') } }, w = wh(d, st), ev = refunded({ id: 'ch_9', amount: 1000, invoice: 'in_9', metadata: {} });
  await assert.rejects(() => w.refund(ev), /hold blip/); assert.deepEqual(await holds(d), []);
  st.holdFails = false; assert.equal((await w.refund(ev)).outcome, 'needs_review'); assert.deepEqual(await holds(d), ['ch_9', 'in_9']);
  assert.equal((await w.refund(ev)).outcome, 'needs_review', 'replay: the duplicate key is fine'); assert.deepEqual(await holds(d), ['ch_9', 'in_9']);
});

test('every VERIFIED full refund holds its payment ids (paid, one-time, pending); a PARTIAL refund and a ticket refund hold nothing; the stored event is the minimal replay JSON, never the full Stripe event', { skip }, async () => {
  const d = await fresh(), w = wh(d), id = await add(d, { item: 'logo-design', cents: 4900, sid: 'cs_1' });
  const full = refunded({ id: 'ch_1', amount: 4900, payment_intent: 'pi_1', livemode: true, secret_extra: 'x', metadata: { plan_order_id: String(id), profile_slug: 'a', owner_id: U1, note: 'drop me' } });
  assert.equal((await w.refund(full)).outcome, 'plan_refunded'); assert.deepEqual(await holds(d), ['ch_1', 'cs_1', 'pi_1']);
  const ev = (await d.query(`select event from public.plan_payment_holds where ref='ch_1'`)).rows[0].event;
  assert.deepEqual(ev, { id: 'evt_r', type: 'charge.refunded', data: { object: { id: 'ch_1', object: 'charge', refunded: true, amount: 4900, amount_refunded: 4900, payment_intent: 'pi_1', metadata: { plan_order_id: String(id), profile_slug: 'a', owner_id: U1 } } } });
  assert.ok(!JSON.stringify(ev).includes('secret_extra') && !JSON.stringify(ev).includes('drop me'));
  const p = await add(d, { item: 'logo-design', cents: 4900, status: 'pending', sid: 'cs_2' });
  assert.equal((await w.refund(refunded({ id: 'ch_2', amount: 4900, metadata: { plan_order_id: String(p), profile_slug: 'a' } }))).outcome, 'plan_refunded'); assert.deepEqual(await holds(d), ['ch_1', 'ch_2', 'cs_1', 'cs_2', 'pi_1']);
  const q = await add(d, { item: 'logo-design', cents: 4900, sid: 'cs_3' });
  assert.equal((await w.refund({ ...refunded({ id: 'ch_3', amount: 4900, metadata: { plan_order_id: String(q), profile_slug: 'a' } }), data: { object: { id: 'ch_3', object: 'charge', refunded: false, amount: 4900, amount_refunded: 1000, metadata: { plan_order_id: String(q), profile_slug: 'a' } } } })).outcome, 'needs_review');
  assert.ok(!(await holds(d)).includes('ch_3') && !(await holds(d)).includes('cs_3'), 'a partial refund holds nothing');
  assert.equal(await w.refund(refunded({ id: 'ch_t', amount: 2000, invoice: null, metadata: { event_id: '5' } })), null); assert.ok(!(await holds(d)).includes('ch_t'));
  // a lost dispute stores only the dispute ids
  const dd = await add(d, { item: 'logo-design', cents: 4900, sid: 'cs_4' }), wd = wh(d, { charges: { ch_4: { id: 'ch_4', amount: 4900, payment_intent: 'pi_4', metadata: { plan_order_id: String(dd), profile_slug: 'a' } } } });
  assert.equal((await wd.refund({ id: 'evt_d', type: 'charge.dispute.closed', data: { object: { id: 'dp_1', status: 'lost', charge: 'ch_4', amount: 4900, evidence: { x: 'big' } } } })).outcome, 'plan_refunded');
  assert.deepEqual((await d.query(`select event from public.plan_payment_holds where ref='ch_4'`)).rows[0].event, { id: 'evt_d', type: 'charge.dispute.closed', data: { object: { id: 'dp_1', status: 'lost', amount: 4900, charge: 'ch_4' } } });
});

test('a hold write error that is NOT a duplicate (e.g. the table is missing) throws, so nothing is acknowledged; the draft is additive, service-role only, and its rollback drops it cleanly', { skip }, async () => {
  const d = await fresh(DRAFTS.filter((f) => !/payment-holds/.test(f))), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' });
  const st = { invoices: { in_9: invoiceDoc('in_9', id, NOW + MONTH, NOW + 2 * MONTH, 'general_monthly', 'sub_1', 'subscription_cycle') } };
  await assert.rejects(() => wh(d, st).refund(refunded({ id: 'ch_9', amount: 1000, invoice: 'in_9', metadata: {} })), /plan_payment_holds|relation/);
  const sql = R('db/drafts/2026-12-27-plan-payment-holds.sql'); assert.match(sql, /enable row level security/); assert.match(sql, /revoke all on public\.plan_payment_holds from anon, authenticated/); assert.ok(!/create policy|grant /i.test(sql.replace(/--.*$/gm, '')));
  const e = await fresh(); await e.exec(R('db/drafts/2026-12-27-plan-payment-holds.rollback.sql')); assert.equal((await e.query(`select to_regclass('public.plan_payment_holds') as t`)).rows[0].t, null);
});

// ── Echo's interleaving: check absent / refund writes the hold / grant still commits. Forced with hooks (the DB statements are the real ones).
const orderRows = async (d) => (await d.query('select id, status, stripe_invoice_id from public.plan_orders order by id')).rows.map((r) => r.id + ':' + r.status + ':' + (r.stripe_invoice_id || '-')).join(',');
const renewalSetup = async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1', sub: 'sub_1' }); await setMeta(d, 'a', 'general', NOW + MONTH);
  const invs = { in_9: invoiceDoc('in_9', id, NOW + MONTH, NOW + 2 * MONTH, 'general_monthly', 'sub_1', 'subscription_cycle') };
  const evt = refunded({ id: 'ch_9', amount: 1000, invoice: 'in_9', payment_intent: 'pi_9', metadata: {} });
  return { d, id, invs, evt };
};

test('interleave 1 (Echo): the paid handler read the hold as ABSENT, the refund wrote the hold and returned review, then the paid handler grants: its re-check finds the hold and takes the full refund path', { skip }, async () => {
  const { d, id, invs, evt } = await renewalSetup(), stR = { invoices: invs }, wR = wh(d, stR);
  const stP = { invoices: invs, onHeldCheck: async (n) => { if (n === 1) { const r = await wR.refund(evt); assert.equal(r.outcome, 'needs_review'); return { absent: true }; } } }, wP = wh(d, stP);
  const res = await wP.pay(renewalPaid(id));
  assert.equal(res.outcome, 'needs_review'); assert.equal(res.detail.reason, 'refunded_before_paid'); assert.equal(res.detail.after_grant, true);
  assert.equal(await orderRows(d), `${id}:paid:-,${id + 1}:cancelled:in_9`, 'the renewal row was inserted by the grant and then cancelled by the full refund path; the base order stays paid');
  assert.equal((await meta(d)).until, iso(NOW + MONTH), 'the extension is cut back to the start of the refunded period (another paid General order remains)');
  assert.equal(stR.cancels.length + (stP.cancels || []).length, 1, 'the order\'s own subscription is cancelled once');
  assert.deepEqual(await holds(d), ['ch_9', 'in_9', 'pi_9']);
});

test('interleave 2: the grant commits AFTER the refund\'s first look but BEFORE its hold: the refund\'s second look sees it and takes the full refund path (cancel only that order, tier handled); the paid handler\'s re-check is then an idempotent no-op', { skip }, async () => {
  const { d, id, invs, evt } = await renewalSetup(), stP = { invoices: invs }, wP = wh(d, stP);
  let paid; const stR = { invoices: invs, beforeHold: async () => { stR.beforeHold = null; paid = await wP.pay(renewalPaid(id)); } }, wR = wh(d, stR);
  const r = await wR.refund(evt);
  assert.equal(paid.outcome, 'plan_invoice_paid', 'the grant ran in full before the hold existed');
  assert.equal(r.outcome, 'plan_refunded', 'the second look found the granted renewal row');
  assert.equal(await orderRows(d), `${id}:paid:-,${id + 1}:cancelled:in_9`); assert.equal((await meta(d)).until, iso(NOW + MONTH));
  // the paid event is retried by Stripe: held now, replays the stored refund, nothing changes
  const before = await snap(d), again = await wP.pay(renewalPaid(id)); assert.equal(again.detail.reason, 'refunded_before_paid'); assert.equal(await snap(d), before);
});

test('interleave 3 (checkout): the pending initial order is refunded (hold written) while checkout.session.completed already passed its check: the grant marks it paid, and the re-check cancels it, ends the tier and cancels the subscription', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'pending', sid: 'cs_1' });
  const invs = { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) }, evt = refunded({ id: 'ch_0', amount: 1000, invoice: 'in_0', payment_intent: 'pi_0', metadata: {} });
  const stR = { invoices: invs }, wR = wh(d, stR);
  const stP = { invoices: invs, onHeldCheck: async (n) => { if (n === 1) { assert.equal((await wR.refund(evt)).outcome, 'needs_review'); return { absent: true }; } } }, wP = wh(d, stP);
  const res = await wP.pay(sessionDone('cs_1', id, { invoice: 'in_0' }), { sub_1: NOW + MONTH });
  assert.equal(res.detail.reason, 'refunded_before_paid'); assert.equal(res.detail.after_grant, true);
  assert.equal(await status(d, id), 'cancelled'); assert.equal((await meta(d)).tier, 'free', 'the only General order is refunded: the tier ends');
  assert.equal(stR.cancels.length + stP.cancels.length, 1, 'the subscription is cancelled');
});

test('interleave 4: a SEPARATE payment is unaffected in every interleaving (another invoice of the same subscription, another checkout), and an unrelated refund never touches it', { skip }, async () => {
  const { d, id, invs, evt } = await renewalSetup(), stR = { invoices: invs }, wR = wh(d, stR);
  const stP = { invoices: invs, onHeldCheck: async (n) => { if (n === 1) { await wR.refund(evt); return { absent: true }; } } }, wP = wh(d, stP);
  await wP.pay(renewalPaid(id));                                                     // in_9: refunded interleave (as test 1)
  const other = await wh(d, { invoices: invs }).pay(renewalPaid(id, 'in_10', 'pi_10', NOW + 4 * MONTH));
  assert.equal(other.outcome, 'plan_invoice_paid'); assert.equal((await meta(d)).until, iso(NOW + 4 * MONTH));
  assert.match(await orderRows(d), /:paid:in_10/);
});

test('the holds table is service-role only: anon and authenticated can neither read nor write it, the service role can', { skip }, async () => {
  const d = await fresh();
  for (const role of ['anon', 'authenticated']) {
    await d.exec(`set role ${role}`);
    await assert.rejects(() => d.query(`select * from public.plan_payment_holds`), /permission denied/, role + ' select');
    await assert.rejects(() => d.query(`insert into public.plan_payment_holds(ref, reason) values ('in_x','x')`), /permission denied/, role + ' insert');
    await assert.rejects(() => d.query(`update public.plan_payment_holds set reason='y'`), /permission denied/, role + ' update');
    await assert.rejects(() => d.query(`delete from public.plan_payment_holds`), /permission denied/, role + ' delete');
    await d.exec('reset role');
  }
  await d.exec('set role service_role');
  await d.query(`insert into public.plan_payment_holds(ref, reason, event) values ('in_s','x','{"a":1}')`);
  assert.deepEqual((await d.query(`select ref, event from public.plan_payment_holds`)).rows, [{ ref: 'in_s', event: { a: 1 } }]);
  await d.exec('reset role');
  const e = await fresh(DRAFTS.filter((f) => !/holds-event/.test(f))); await e.exec(R('db/drafts/2026-12-28-plan-payment-holds-event.sql')); await e.exec(R('db/drafts/2026-12-28-plan-payment-holds-event.rollback.sql'));
  assert.equal((await e.query(`select count(*)::int c from information_schema.columns where table_name='plan_payment_holds' and column_name='event'`)).rows[0].c, 0, 'rollback drops only the column');
});

// ── Echo's third interleave, paused after EACH committed step of the paid handler with the competing refund injected (real DB statements, forced order).
const entitlement = async (d, slug = 'a') => { const m = await meta(d, slug); return m.tier + '@' + (m.until || '-'); };
const STEPS = [['afterInsert', 'after the renewal row insert'], ['beforeTier', 'right before setTier'], ['afterTier', 'right after setTier']];

for (const [hook, label] of STEPS) {
  test(`renewal: refund injected ${label}: final rows AND entitlement are right, Stripe retries of both events change nothing, an unrelated paid profile is untouched`, { skip }, async () => {
    const { d, id, invs, evt } = await renewalSetup(), b = await add(d, { slug: 'b', owner: U2, item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_b', sub: 'sub_b' }); await setMeta(d, 'b', 'general', NOW + 9 * MONTH);
    const other = await add(d, { item: 'general_monthly', cents: 1000, mode: 'payment', status: 'paid', sid: 'cs_o' });   // a second paid General order on profile a (one-time, so it does not supersede the subscription): the tier must NOT end
    let injected = 0; const stP = { invoices: invs, [hook]: async () => { if (!injected++) { stP[hook] = null; const r = await wR.refund(evt); assert.ok(['plan_refunded', 'needs_review'].includes(r.outcome)); } } }, stR = stP, wR = wh(d, stR), wP = wh(d, stP);
    const res = await wP.pay(renewalPaid(id));
    assert.equal(res.outcome, 'needs_review', 'the paid handler reports that the payment was refunded');
    assert.match(await orderRows(d), new RegExp(`${id}:paid:-,${b}:paid:-,${other}:paid:-,\\d+:cancelled:in_9`), 'the renewal row ends cancelled; the other orders stay paid');
    assert.equal(await entitlement(d), 'general@' + iso(NOW + MONTH), 'the plan is back to the start of the refunded period (other paid General orders remain), never the refunded extension');
    assert.equal(await entitlement(d, 'b'), 'general@' + iso(NOW + 9 * MONTH), 'an unrelated paid entitlement is untouched');
    assert.equal(stP.cancels.length, 1, 'the subscription is cancelled exactly once');
    assert.ok((await holds(d)).includes('in_9'), 'the durable hold exists');
    // Stripe retries each event: nothing moves
    const before = await snap(d), c0 = stP.cancels.length;
    assert.equal((await wh(d, stP).pay(renewalPaid(id))).detail.reason, 'refunded_before_paid'); assert.equal(await snap(d), before, 'invoice.paid retried');
    assert.equal((await wh(d, stR).refund(evt)).outcome, 'plan_refund_duplicate'); assert.equal(await snap(d), before, 'charge.refunded retried');
    assert.equal(stP.cancels.length, c0);
  });
}

test('renewal with NO other paid General order: the refund injected between insert and setTier ends the plan to the base period or free, never leaves the refunded extension', { skip }, async () => {
  const { d, id, invs, evt } = await renewalSetup(), wR = wh(d, { invoices: invs });
  const stP = { invoices: invs, beforeTier: async () => { stP.beforeTier = null; await wR.refund(evt); } }, wP = wh(d, stP);
  await wP.pay(renewalPaid(id));
  assert.equal(await entitlement(d), 'general@' + iso(NOW + MONTH), 'the base order is still paid, so only the refunded period is cut');
});

for (const [hook, label] of [['afterMark', 'after the order is marked paid'], ['beforeTier', 'right before setTier'], ['afterTier', 'right after setTier']]) {
  test(`checkout (first payment of a subscription): refund injected ${label}: the order ends cancelled, the plan ends, the subscription is cancelled once, retries change nothing`, { skip }, async () => {
    const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'pending', sid: 'cs_1' }), b = await add(d, { slug: 'b', owner: U2, item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_b', sub: 'sub_b' }); await setMeta(d, 'b', 'general', NOW + 9 * MONTH);
    const invs = { in_0: invoiceDoc('in_0', id, NOW, NOW + MONTH) }, evt = refunded({ id: 'ch_0', amount: 1000, invoice: 'in_0', payment_intent: 'pi_0', metadata: {} });
    let injected = 0; const stP = { invoices: invs, [hook]: async () => { if (!injected++) { stP[hook] = null; await wR.refund(evt); } } }, stR = stP, wR = wh(d, stR), wP = wh(d, stP);
    const res = await wP.pay(sessionDone('cs_1', id, { invoice: 'in_0' }), { sub_1: NOW + MONTH });
    assert.equal(res.outcome, 'needs_review');
    assert.equal(await status(d, id), 'cancelled'); assert.equal((await meta(d)).tier, 'free', 'the only General order of profile a is refunded: no plan');
    assert.equal(await entitlement(d, 'b'), 'general@' + iso(NOW + 9 * MONTH), 'an unrelated paid entitlement is untouched');
    assert.equal(stP.cancels.length, 1, 'the subscription is cancelled once');
    const before = await snap(d);
    assert.equal((await wh(d, stP).pay(sessionDone('cs_1', id, { invoice: 'in_0' }), { sub_1: NOW + MONTH })).detail.reason, 'refunded_before_paid'); assert.equal(await snap(d), before, 'checkout.session.completed retried');
    await wh(d, stR).refund(evt); assert.equal(await snap(d), before, 'charge.refunded retried');
  });
}

test('the paid handlers re-read their OWN order row even with NO hold (e.g. an admin cancelled it): a cancelled row is never left with the extension', { skip }, async () => {
  const { d, id, invs } = await renewalSetup(), st = { invoices: invs, beforeTier: async () => { st.beforeTier = null; await d.query(`update public.plan_orders set status='cancelled' where stripe_invoice_id='in_9'`); } };
  const res = await wh(d, st).pay(renewalPaid(id));
  assert.equal(res.detail.reason, 'refunded_during_grant'); assert.equal(await entitlement(d), 'general@' + iso(NOW + MONTH), 'cut back to the start of the cancelled period');
  assert.deepEqual(await holds(d), []);
});

test('checkout re-reads its OWN order with NO hold (cancelled by hand between markPaid and setTier): the plan is ended again, never left on the extension', { skip }, async () => {
  const d = await fresh(), id = await add(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'pending', sid: 'cs_1' });
  const st = { beforeTier: async () => { st.beforeTier = null; await d.query(`update public.plan_orders set status='cancelled' where id=$1`, [id]); } };
  const res = await wh(d, st).pay(sessionDone('cs_1', id, { invoice: 'in_0' }), { sub_1: NOW + MONTH });
  assert.equal(res.detail.reason, 'refunded_during_grant'); assert.equal(res.detail.tier, 'ended'); assert.equal((await meta(d)).tier, 'free'); assert.deepEqual(await holds(d), []);
});
