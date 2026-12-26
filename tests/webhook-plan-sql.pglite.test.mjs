// The REAL mark-paid and paid_until statements (supabase/functions/stripe-webhook/plan-db.mjs) run against Postgres (PGlite) on the Dec-14 schema (plan_orders + plan_invoices drafts).
// A small PostgREST-style shim compiles the exact supabase-js chains (update/eq/in/is/or/select) to SQL, so what runs here is what the webhook sends. Synthetic only.
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/webhook-plan-sql.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
const drafts = (f) => fs.readFileSync(path.join(root, 'db', 'drafts', f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const { makePlanDb } = await import(pathToFileURL(path.join(root, 'supabase/functions/stripe-webhook/plan-db.mjs')).href);
const { handlePlanOrder, handleInvoicePaid } = await import(pathToFileURL(path.join(root, 'supabase/functions/stripe-webhook/plan-order.mjs')).href);
const U1 = '00000000-0000-0000-0000-000000000001', U2 = '00000000-0000-0000-0000-000000000002';

const lit = (v) => (v === null ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const ident = (c) => { if (!/^[a-z_]+$/.test(c)) throw new Error('bad column ' + c); return c; };
function orExpr(str) {                                         // "plan_paid_until.is.null,plan_paid_until.lt.<iso>"
  return '(' + str.split(',').map((p) => { const [c, op, ...v] = p.split('.'), val = v.join('.'); if (op === 'is') return `${ident(c)} is ${val}`; if (op === 'lt') return `${ident(c)} < ${lit(val)}`; throw new Error('op ' + op); }).join(' or ') + ')';
}
function shim(db) {
  return { from(table) {
    ident(table); const q = { patch: null, where: [], returning: null };
    const b = {
      update(p) { q.patch = p; return b; }, select(c) { q.returning = c; return b; },
      eq(c, v) { q.where.push(`${ident(c)} = ${lit(v)}`); return b; }, in(c, a) { q.where.push(`${ident(c)} in (${a.map(lit).join(',')})`); return b; },
      gt(c, v) { q.where.push(`${ident(c)} > ${lit(v)}`); return b; }, neq(c, v) { q.where.push(`${ident(c)} <> ${lit(v)}`); return b; },
      not(c, op, v) { if (op !== 'is') throw new Error('op ' + op); q.where.push(`${ident(c)} is not ${v === null ? 'null' : lit(v)}`); return b; },
      maybeSingle() { q.single = true; return b; },
      is(c, v) { q.where.push(`${ident(c)} is ${v === null ? 'null' : lit(v)}`); return b; }, or(s) { q.where.push(orExpr(s)); return b; },
      then(res, rej) {
        if (!q.patch) {                                           // a plain select
          const cols = q.returning.split(',').map(ident).join(', ');
          return db.query(`select ${cols} from public.${table} where ${q.where.join(' and ')}`)
            .then((r) => ({ data: q.single ? (r.rows[0] || null) : r.rows, error: null }), (e) => ({ data: null, error: { message: e.message } })).then(res, rej);
        }
        const sets = Object.entries(q.patch).map(([c, v]) => `${ident(c)} = ${lit(v)}`).join(', ');
        return db.query(`update public.${table} set ${sets} where ${q.where.join(' and ')}${q.returning ? ' returning ' + ident(q.returning) : ''}`)
          .then((r) => ({ data: r.rows, error: null }), (e) => ({ data: null, error: { message: e.message } })).then(res, rej);
      },
    };
    return b;
  } };
}
async function fresh() {
  const d = new PGlite();
  await d.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create table public.app_admins(user_id uuid);
    create function public.is_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
    create table public.profile_meta(slug text primary key, display_name text);
    insert into public.profile_meta(slug) values ('a'), ('b');`);
  await d.exec(drafts('2026-12-14-plan-orders.sql')); await d.exec(drafts('2026-12-14-plan-invoices.sql')); await d.exec(drafts('2026-12-25-plan-orders-subscription-id.sql')); await d.exec(drafts('2026-12-27-plan-payment-holds.sql')); await d.exec(drafts('2026-12-28-plan-payment-holds-event.sql'));
  return d;
}
const addOrder = (d, o) => d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id, stripe_subscription_id) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
  [o.slug || 'a', o.owner || U1, o.item || 'logo-design', o.cents || 4900, o.mode || 'payment', o.status || 'pending', o.sid === undefined ? null : o.sid, o.sub === undefined ? null : o.sub]).then((r) => r.rows[0].id);
const order = async (d, id) => (await d.query('select status, stripe_session_id from public.plan_orders where id=$1', [id])).rows[0];
const until = async (d, slug) => (await d.query('select plan_tier, plan_paid_until from public.profile_meta where slug=$1', [slug])).rows[0];
const ev = (id, o) => ({ type: 'checkout.session.completed', data: { object: Object.assign({ id: 'cs_1', payment_status: 'paid', amount_total: 4900, metadata: { plan_order_id: String(id), item: 'logo-design', profile_slug: 'a' } }, o) } });

test('matching linked session: marked paid by the real UPDATE; a repeat is idempotent', { skip }, async () => {
  const d = await fresh(), pd = makePlanDb(shim(d)), id = await addOrder(d, { sid: 'cs_1' });
  assert.equal(await pd.markPaid(id, 4900, 'cs_1', { profile_slug: 'a', item: 'logo-design' }), 1); assert.deepEqual(await order(d, id), { status: 'paid', stripe_session_id: 'cs_1' });
  assert.equal(await pd.markPaid(id, 4900, 'cs_1', { profile_slug: 'a', item: 'logo-design' }), 1, 'retry re-matches the paid row');
  assert.equal(await pd.markPaid(id, 100, 'cs_1', {}), 0, 'wrong amount');
  assert.equal((await handlePlanOrder(ev(id), { ...pd, setTier: null })).outcome, 'plan_order_paid');
});
test('orphan: recovered with exact metadata (session gets linked); every mismatch is 0 rows and changes nothing', { skip }, async () => {
  const d = await fresh(), pd = makePlanDb(shim(d));
  const ok = await addOrder(d, {}); assert.equal(await pd.markPaid(ok, 4900, 'cs_9', { profile_slug: 'a', item: 'logo-design', owner_id: U1 }), 1); assert.deepEqual(await order(d, ok), { status: 'paid', stripe_session_id: 'cs_9' });
  for (const [name, meta, amt] of [['slug', { profile_slug: 'b', item: 'logo-design' }, 4900], ['item', { profile_slug: 'a', item: 'event-flyer' }, 4900], ['owner', { profile_slug: 'a', item: 'logo-design', owner_id: U2 }, 4900], ['amount', { profile_slug: 'a', item: 'logo-design' }, 1], ['no meta', {}, 4900]]) {
    const id = await addOrder(d, {}); assert.equal(await pd.markPaid(id, amt, 'cs_x', meta), 0, name); assert.deepEqual(await order(d, id), { status: 'pending', stripe_session_id: null }, name);
  }
  const cancelled = await addOrder(d, { status: 'cancelled' }); assert.equal(await pd.markPaid(cancelled, 4900, 'cs_x', { profile_slug: 'a', item: 'logo-design' }), 0);
});
test('mismatched session: 0 rows, never overwritten, outcome needs_review (pending and already-paid rows)', { skip }, async () => {
  const d = await fresh(), pd = makePlanDb(shim(d));
  for (const status of ['pending', 'paid']) {
    const old = 'cs_OLD_' + status, id = await addOrder(d, { sid: old, status }); assert.equal(await pd.markPaid(id, 4900, 'cs_NEW', { profile_slug: 'a', item: 'logo-design', owner_id: U1 }), 0);
    assert.deepEqual(await order(d, id), { status, stripe_session_id: old });
    assert.equal((await handlePlanOrder(ev(id, { id: 'cs_NEW' }), { ...pd })).outcome, 'needs_review');
  }
});
const inv = (id, end, o) => ({ type: 'invoice.paid', data: { object: Object.assign({ id, subscription: 'sub_1', amount_paid: 1000, billing_reason: 'subscription_cycle', subscription_details: { metadata: { plan_order_id: '7', item: 'general_monthly', profile_slug: 'a' } }, lines: { data: [{ period: { end } }] } }, o) } });
const iso = (s) => new Date(s * 1000).toISOString();
test('paid_until only moves forward in the real UPDATE, and a duplicate invoice changes nothing (unique stripe_invoice_id)', { skip }, async () => {
  const d = await fresh(), sb = shim(d), pd = makePlanDb(sb), id = await addOrder(d, { slug: 'a', item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'paid', sid: 'cs_1', sub: 'sub_1' });
  const handlerDb = { ...pd,
    insertInvoiceOrder: async (row) => { try { await d.query('insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id, stripe_invoice_id) values ($1,$2,$3,$4,$5,$6,$7,$8)', [row.profile_slug, row.owner_id, row.item, row.cents, row.mode, row.status, row.stripe_session_id, row.stripe_invoice_id]); return 1; } catch (e) { if (/duplicate key|unique/.test(e.message)) return 0; throw e; } } };
  const evt = (i, e) => { const x = inv(i, e); x.data.object.subscription_details.metadata.plan_order_id = String(id); return x; };
  assert.equal((await handleInvoicePaid(evt('in_2', 2000000000), handlerDb)).outcome, 'plan_invoice_paid'); assert.equal((await until(d, 'a')).plan_paid_until.toISOString(), iso(2000000000));
  await handleInvoicePaid(evt('in_1', 1990000000), handlerDb);                                          // delayed older renewal
  assert.equal((await until(d, 'a')).plan_paid_until.toISOString(), iso(2000000000), 'not shortened'); assert.equal((await until(d, 'a')).plan_tier, 'general');
  const rows = (await d.query(`select count(*)::int n from public.plan_orders`)).rows[0].n, snap = JSON.stringify([await until(d, 'a'), (await d.query('select * from public.plan_orders order by id')).rows]);
  assert.equal((await handleInvoicePaid(evt('in_2', 2000000000), handlerDb)).outcome, 'plan_invoice_duplicate');
  assert.equal(JSON.stringify([await until(d, 'a'), (await d.query('select * from public.plan_orders order by id')).rows]), snap, 'duplicate: no new row, same period'); assert.equal((await d.query(`select count(*)::int n from public.plan_orders`)).rows[0].n, rows);
  await handleInvoicePaid(evt('in_3', 2010000000), handlerDb); assert.equal((await until(d, 'a')).plan_paid_until.toISOString(), iso(2010000000), 'a newer one extends');
  await pd.setTier('b', iso(2000000000)); await pd.setTier('b', iso(1000000000)); assert.equal((await until(d, 'b')).plan_paid_until.toISOString(), iso(2000000000), 'null -> set, then older ignored');
  await pd.setTier('b', iso(2000000000)); assert.equal((await until(d, 'b')).plan_paid_until.toISOString(), iso(2000000000), 'equal: unchanged');
});

const snapAll = async (d) => JSON.stringify([(await d.query('select * from public.plan_orders order by id')).rows, (await d.query('select slug, plan_tier, plan_paid_until from public.profile_meta order by slug')).rows]);
const handlerFor = (d, pd) => ({ ...pd, insertInvoiceOrder: async (row) => { await d.query('insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id, stripe_invoice_id) values ($1,$2,$3,$4,$5,$6,$7,$8)', [row.profile_slug, row.owner_id, row.item, row.cents, row.mode, row.status, row.stripe_session_id, row.stripe_invoice_id]); return 1; } });
const evFor = (id, i, end, o) => { const x = inv(i, end, o); x.data.object.subscription_details = { metadata: { plan_order_id: String(id), item: 'general_monthly', profile_slug: 'a', ...(o && o.owner ? { owner_id: o.owner } : {}) } }; return x; };

test('renewals grant nothing, in real SQL, for a one-time item, a wrong or missing subscription, a cancelled order, a superseded order, another owner, or a payload with no period', { skip }, async () => {
  const cases = [
    ['one-time item', { item: 'logo-design', mode: 'payment', status: 'paid', sid: 'cs_a', sub: 'sub_1' }, {}],
    ['wrong subscription', { item: 'general_monthly', mode: 'subscription', status: 'paid', sid: 'cs_a', sub: 'sub_OTHER' }, {}],
    ['no subscription id yet', { item: 'general_monthly', mode: 'subscription', status: 'paid', sid: 'cs_a' }, {}],
    ['cancelled entitlement', { item: 'general_monthly', mode: 'subscription', status: 'cancelled', sid: 'cs_a', sub: 'sub_1' }, {}],
    ['other owner in the metadata', { item: 'general_monthly', mode: 'subscription', status: 'paid', sid: 'cs_a', sub: 'sub_1' }, { owner: U2 }],
    ['no period end', { item: 'general_monthly', mode: 'subscription', status: 'paid', sid: 'cs_a', sub: 'sub_1' }, { lines: { data: [] } }],
  ];
  for (const [name, o, extra] of cases) {
    const d = await fresh(), pd = makePlanDb(shim(d)), id = await addOrder(d, { cents: 1000, ...o }), snap = await snapAll(d);
    assert.equal((await handleInvoicePaid(evFor(id, 'in_x', 2000000000, extra), handlerFor(d, pd))).outcome, 'needs_review', name); assert.equal(await snapAll(d), snap, name + ': nothing changed');
    assert.equal((await until(d, 'a')).plan_tier, 'free', name);
  }
  const d = await fresh(), pd = makePlanDb(shim(d)), old = await addOrder(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'paid', sid: 'cs_1', sub: 'sub_1' });
  await addOrder(d, { item: 'general_yearly', cents: 10000, mode: 'subscription', status: 'paid', sid: 'cs_2', sub: 'sub_2' });
  assert.equal((await pd.findOrder(old)).superseded, true); const snap = await snapAll(d);
  assert.equal((await handleInvoicePaid(evFor(old, 'in_y', 2000000000), handlerFor(d, pd))).outcome, 'needs_review'); assert.equal(await snapAll(d), snap);
  const lone = await fresh(), lpd = makePlanDb(shim(lone)), ok = await addOrder(lone, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'paid', sid: 'cs_1', sub: 'sub_1' });
  await addOrder(lone, { item: 'general_yearly', cents: 10000, mode: 'subscription', status: 'pending', sid: 'cs_2', sub: 'sub_2' });        // a newer but unpaid order does not supersede
  assert.equal((await lpd.findOrder(ok)).superseded, false); assert.equal((await handleInvoicePaid(evFor(ok, 'in_z', 2000000000), handlerFor(lone, lpd))).outcome, 'plan_invoice_paid'); assert.equal((await until(lone, 'a')).plan_tier, 'general');
});
test('a late event never promotes a demoted profile: the tier is set General only together with a real extension', { skip }, async () => {
  const d = await fresh(), pd = makePlanDb(shim(d));
  await d.query(`update public.profile_meta set plan_tier='free', plan_paid_until=$1 where slug='a'`, [iso(2100000000)]);     // cancelled/refunded: demoted, old period still in the table
  await pd.setTier('a', iso(2000000000)); const r = await until(d, 'a'); assert.equal(r.plan_tier, 'free'); assert.equal(r.plan_paid_until.toISOString(), iso(2100000000));
  await pd.setTier('a', iso(2200000000)); assert.equal((await until(d, 'a')).plan_tier, 'general', 'a genuinely newer paid period (checked upstream against a paid order) does extend');
});
test('subscription id: recorded once, never overwritten, unique per subscription; the draft and its rollback return the Dec-14 shape', { skip }, async () => {
  const d = await fresh(), pd = makePlanDb(shim(d)), a = await addOrder(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_1' }), b = await addOrder(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', sid: 'cs_2' });
  assert.equal(await pd.linkSubscription(a, 'sub_1'), 1); assert.equal(await pd.linkSubscription(a, 'sub_EVIL'), 0); assert.equal((await d.query('select stripe_subscription_id s from public.plan_orders where id=$1', [a])).rows[0].s, 'sub_1');
  await assert.rejects(pd.linkSubscription(b, 'sub_1'), /unique|duplicate/, 'one order per subscription');
  const cols = async (x) => (await x.query(`select column_name c from information_schema.columns where table_name='plan_orders' order by 1`)).rows.map((r) => r.c);
  const base = new PGlite(); await base.exec(`create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql as $$ select null::uuid $$; create function public.is_admin() returns boolean language sql as $$ select false $$; create table public.profile_meta(slug text primary key); create table public.profile_owners(profile_slug text, owner_id uuid);`);
  await base.exec(drafts('2026-12-14-plan-orders.sql')); await base.exec(drafts('2026-12-14-plan-invoices.sql'));
  const before = await cols(base); const x = await fresh(); await x.exec(drafts('2026-12-25-plan-orders-subscription-id.rollback.sql')); assert.deepEqual(await cols(x), before);
  assert.equal((await x.query(`select count(*)::int n from pg_indexes where indexname='plan_orders_subscription_uq'`)).rows[0].n, 0); await x.exec(drafts('2026-12-25-plan-orders-subscription-id.rollback.sql'));
});

test('plan switch: old sub A paid, new sub B paid later: B is NOT superseded and its renewal grants; A is superseded and its renewal is needs_review (fails without .gt id)', { skip }, async () => {
  const d = await fresh(), pd = makePlanDb(shim(d));
  const a = await addOrder(d, { item: 'general_monthly', cents: 1000, mode: 'subscription', status: 'paid', sid: 'cs_A', sub: 'sub_A' });
  const b = await addOrder(d, { item: 'general_yearly', cents: 10000, mode: 'subscription', status: 'paid', sid: 'cs_B', sub: 'sub_B' });
  assert.equal((await pd.findOrder(a)).superseded, true, 'A was replaced by the later B');
  assert.equal((await pd.findOrder(b)).superseded, false, 'B is the newest: nothing replaces it');
  const evB = (i, end) => { const x = inv(i, end, { subscription: 'sub_B' }); x.data.object.subscription_details = { metadata: { plan_order_id: String(b), item: 'general_yearly', profile_slug: 'a' } }; return x; };
  const evA = (i, end) => { const x = inv(i, end, { subscription: 'sub_A' }); x.data.object.subscription_details = { metadata: { plan_order_id: String(a), item: 'general_monthly', profile_slug: 'a' } }; return x; };
  assert.equal((await handleInvoicePaid(evB('in_B1', 2000000000), handlerFor(d, pd))).outcome, 'plan_invoice_paid');
  const r = await until(d, 'a'); assert.equal(r.plan_tier, 'general'); assert.equal(r.plan_paid_until.toISOString(), iso(2000000000));
  const snap = await snapAll(d);
  assert.equal((await handleInvoicePaid(evA('in_A1', 2100000000), handlerFor(d, pd))).outcome, 'needs_review', 'the old subscription renewal is refused');
  assert.equal(await snapAll(d), snap, 'and changes nothing');
});
