// Live only (Joe: no test mode): the REAL stripe-webhook index.ts (type-stripped, fake Stripe + PostgREST shim on PGlite) ignores every event that is not livemode:true:
// one ledger row 'ignored_non_live', answered 200, no other effect. Live events still work. No network, no real Stripe.
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/stripe-live-only.pglite.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mod from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
const R = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const strip = mod.stripTypeScriptTypes;
const skip = PGlite ? (strip ? false : 'node lacks stripTypeScriptTypes') : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const U1 = '00000000-0000-0000-0000-000000000001', U2 = '00000000-0000-0000-0000-000000000002', TOK = { t1: U1, t2: U2 };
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



const DRAFTS = ['2026-12-14-plan-orders.sql', '2026-12-14-plan-invoices.sql', '2026-12-25-plan-orders-request-id.sql', '2026-12-25-plan-orders-subscription-id.sql', '2026-12-27-plan-payment-holds.sql', '2026-12-28-plan-payment-holds-event.sql'];
const FN = path.join(root, 'supabase/functions/stripe-webhook');
const tmps = [];
after(() => { for (const t of tmps) fs.rmSync(t, { recursive: true, force: true }); });
async function loadWebhook(d) {
  const ledger = [], rpcs = [], sb = shim(d); sb.rpc = async (name, args) => { rpcs.push(name); if (name === 'kil_stripe_ledger') ledger.push(args); return { data: { ok: true }, error: null }; };
  globalThis.__sb = sb;
  globalThis.Deno = { env: { get: () => 'x' }, serve: (h) => { globalThis.__handler = h; } };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'whlive-')); tmps.push(tmp);
  fs.writeFileSync(path.join(tmp, 'stripe.mjs'), 'export default class Stripe { constructor() { this.webhooks = { constructEventAsync: async (body) => JSON.parse(body) }; this.subscriptions = { retrieve: async () => null, cancel: async () => ({}) }; this.charges = { retrieve: async () => null }; this.invoices = { retrieve: async (id) => (globalThis.__invoices || {})[id] || null }; this.paymentIntents = { retrieve: async () => null }; this.refunds = { list: async () => ({ data: [] }) }; } }');
  fs.writeFileSync(path.join(tmp, 'supabase.mjs'), 'export const createClient = () => globalThis.__sb;');
  let src = strip(R('supabase/functions/stripe-webhook/index.ts'))
    .replace('"npm:stripe@16"', JSON.stringify(pathToFileURL(path.join(tmp, 'stripe.mjs')).href)).replace('"npm:@supabase/supabase-js@2"', JSON.stringify(pathToFileURL(path.join(tmp, 'supabase.mjs')).href))
    .replace(/from "\.\/([a-z-]+\.mjs)"/g, (m, f) => 'from ' + JSON.stringify(pathToFileURL(path.join(FN, f)).href));
  const file = path.join(tmp, 'index.mjs'); fs.writeFileSync(file, src); await import(pathToFileURL(file).href + '?' + Math.random());
  const post = async (event) => { const r = await globalThis.__handler(new Request('https://x/f', { method: 'POST', headers: { 'stripe-signature': 't' }, body: JSON.stringify(event) })); return { status: r.status, text: await r.text() }; };
  return { post, ledger, rpcs, tmp };
}
const completed = (id, orderId, lm) => ({ id: 'evt_' + id, type: 'checkout.session.completed', ...(lm === undefined ? {} : { livemode: lm }), created: 1800000000, data: { object: { id, payment_status: 'paid', amount_total: 4900, metadata: { plan_order_id: String(orderId), item: 'logo-design', profile_slug: 'a' } } } });
const state = async (d) => JSON.stringify((await d.query('select id, status, stripe_session_id from public.plan_orders order by id')).rows);

test('stripe-webhook is live only: livemode false or missing is ledgered as ignored_non_live and changes nothing; livemode true still records the payment', { skip }, async () => {
  const d = await fresh(), w = await loadWebhook(d);
  const id = (await d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id) values ('a',$1,'logo-design',4900,'payment','pending','cs_1') returning id`, [U1])).rows[0].id; const before = await state(d);
  for (const lm of [false, undefined, null, 'true', 1]) {
    const r = await w.post(completed('cs_1', id, lm)); assert.equal(r.status, 200, String(lm)); assert.equal(await state(d), before, 'no effect: ' + String(lm));
  }
  assert.deepEqual(w.rpcs, Array(5).fill('kil_stripe_ledger'), 'the ledger row is the ONLY database call');
  assert.ok(w.ledger.every((l) => l.p_outcome === 'ignored_non_live'));
  assert.equal(w.ledger[0].p_livemode, false);
  // other paths are cut off too: a ticket checkout, a refund, a renewal, a dispute
  const others = [{ id: 'evt_t', type: 'checkout.session.completed', livemode: false, data: { object: { id: 'cs_t', payment_status: 'paid', metadata: { event_id: '5', items: '[{"t":9,"q":1,"u":2000}]' } } } },
    { id: 'evt_r', type: 'charge.refunded', livemode: false, data: { object: { id: 'ch_1', refunded: true, payment_intent: 'pi_1', metadata: { plan_order_id: String(id) } } } },
    { id: 'evt_i', type: 'invoice.paid', livemode: false, data: { object: { id: 'in_1', amount_paid: 1000, subscription: 'sub_1', subscription_details: { metadata: { plan_order_id: String(id), item: 'general_monthly', profile_slug: 'a' } } } } },
    { id: 'evt_d', type: 'charge.dispute.closed', livemode: false, data: { object: { id: 'dp_1', charge: 'ch_1', status: 'lost' } } }];
  w.rpcs.length = 0; for (const e of others) assert.equal((await w.post(e)).status, 200, e.type);
  assert.deepEqual(w.rpcs, Array(4).fill('kil_stripe_ledger')); assert.equal(await state(d), before);
  // live: the same payment event is recorded
  w.rpcs.length = 0; w.ledger.length = 0; const live = await w.post(completed('cs_1', id, true)); assert.equal(live.status, 200);
  assert.equal(JSON.parse(await state(d))[0].status, 'paid'); assert.equal(w.ledger[0].p_outcome, 'plan_order_paid'); assert.equal(w.ledger[0].p_livemode, true);
  fs.rmSync(w.tmp, { recursive: true, force: true });
  // source pin: the gate sits right after signature verification, before any routing
  const idx = R('supabase/functions/stripe-webhook/index.ts'), g = idx.indexOf('event.livemode !== true'), k = idx.indexOf('const kind = classify(event)'), v = idx.indexOf('Webhook signature verification failed');
  assert.ok(v > 0 && v < g && g < k);
});

test('every function that uses the Stripe key refuses a non-live one (503 config_not_live) before any outbound call: connect-onboard, connect-status', async () => {
  const { handleOnboard } = await import(pathToFileURL(path.join(root, 'supabase/functions/connect-onboard/connect.mjs')).href);
  const { handleStatus } = await import(pathToFileURL(path.join(root, 'supabase/functions/connect-status/status.mjs')).href);
  const req = () => new Request('https://x/f', { method: 'POST', headers: { authorization: 'Bearer jwt' }, body: '{}' });
  const base = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's', SITE_URL: 'https://keepitil.com' };
  for (const [name, h] of [['connect-onboard', handleOnboard], ['connect-status', handleStatus]]) {
    for (const k of ['sk_test_x', 'rk_test_x', 'pk_live_x', 'x']) { let calls = 0; const r = await h(req(), { ...base, STRIPE_SECRET_KEY: k }, async () => { calls++; throw new Error('no fetch'); }); assert.equal(r.status, 503, name + ' ' + k); assert.equal((await r.json()).error, 'config_not_live'); assert.equal(calls, 0, name + ': nothing sent'); }
    const r = await h(req(), { ...base, STRIPE_SECRET_KEY: '' }, async () => { throw new Error('no fetch'); }); assert.equal((await r.json()).error, 'stripe_not_configured', 'missing key keeps its own message');
    const r2 = await h(req(), { ...base, STRIPE_SECRET_KEY: 'sk_live_x' }, async () => { throw new Error('no fetch'); }); assert.notEqual((await r2.clone().json().catch(() => ({}))).error, 'config_not_live', name + ': a live key passes this gate');
  }
  assert.match(R('supabase/functions/connect-onboard/connect.mjs') + R('supabase/functions/connect-status/status.mjs'), /(\^\(sk\|rk\)_live_[^]*){2}/);
});

test('through the real index.ts: refund of a renewal, then the SAME invoice.paid (and checkout) are held; ledger says needs_review; HTTP 200; a different invoice still renews', async () => {
  const d = await fresh(), w = await loadWebhook(d), NOW = 1800000000;
  const id = (await d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id, stripe_subscription_id) values ('a',$1,'general_monthly',1000,'subscription','paid','cs_1','sub_1') returning id`, [U1])).rows[0].id;
  await d.query(`update public.profile_meta set plan_tier='general', plan_paid_until=$1 where slug='a'`, [new Date((NOW + 30 * 86400) * 1000).toISOString()]);
  const meta = { plan_order_id: String(id), item: 'general_monthly', profile_slug: 'a', owner_id: U1 };
  const inv = (iid, end, reason) => ({ id: iid, payment_intent: 'pi_' + iid, subscription: 'sub_1', amount_paid: 1000, billing_reason: reason, subscription_details: { metadata: meta }, lines: { data: [{ period: { start: end - 30 * 86400, end } }] } });
  globalThis.__invoices = { in_9: inv('in_9', NOW + 60 * 86400, 'subscription_cycle') };
  const ev = (type, o) => ({ id: 'evt_' + type + (o.id || ''), type, livemode: true, created: NOW, data: { object: o } });
  const state = async () => JSON.stringify([(await d.query('select id,status,stripe_invoice_id from public.plan_orders order by id')).rows, (await d.query(`select plan_tier, plan_paid_until from public.profile_meta where slug='a'`)).rows]);
  w.ledger.length = 0; w.rpcs.length = 0;
  assert.equal((await w.post(ev('charge.refunded', { id: 'ch_9', object: 'charge', refunded: true, amount: 1000, amount_refunded: 1000, invoice: 'in_9', payment_intent: 'pi_in_9', metadata: {} }))).status, 200);
  assert.equal(w.ledger.at(-1).p_outcome, 'needs_review');
  assert.deepEqual((await d.query('select ref from public.plan_payment_holds order by ref')).rows.map((r) => r.ref), ['ch_9', 'in_9', 'pi_in_9']);
  const before = await state();
  const late = await w.post(ev('invoice.paid', inv('in_9', NOW + 60 * 86400, 'subscription_cycle'))); assert.equal(late.status, 200);
  assert.equal(w.ledger.at(-1).p_outcome, 'needs_review'); assert.match(JSON.stringify(w.ledger.at(-1)), /refunded_before_paid/); assert.equal(await state(), before, 'no renewal row, no extension');
  const good = await w.post(ev('invoice.paid', inv('in_10', NOW + 90 * 86400, 'subscription_cycle'))); assert.equal(good.status, 200);
  assert.equal(w.ledger.at(-1).p_outcome, 'plan_invoice_paid'); assert.notEqual(await state(), before);
  fs.rmSync(w.tmp, { recursive: true, force: true });
});

test('through the real index.ts: a held renewal whose grant already committed is reconciled by the replayed invoice.paid (stored refund event -> full refund path), HTTP 200', async () => {
  const d = await fresh(), w = await loadWebhook(d), NOW = 1800000000, iso = (t) => new Date(t * 1000).toISOString();
  const base = (await d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id, stripe_subscription_id) values ('a',$1,'general_monthly',1000,'subscription','paid','cs_1','sub_1') returning id`, [U1])).rows[0].id;
  await d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_invoice_id) values ('a',$1,'general_monthly',1000,'subscription','paid','in_9')`, [U1]);
  await d.query(`update public.profile_meta set plan_tier='general', plan_paid_until=$1 where slug='a'`, [iso(NOW + 60 * 86400)]);
  const meta = { plan_order_id: String(base), item: 'general_monthly', profile_slug: 'a', owner_id: U1 };
  const invDoc = { id: 'in_9', payment_intent: 'pi_9', subscription: 'sub_1', amount_paid: 1000, billing_reason: 'subscription_cycle', subscription_details: { metadata: meta }, lines: { data: [{ period: { start: NOW + 30 * 86400, end: NOW + 60 * 86400 } }] } };
  globalThis.__invoices = { in_9: invDoc };
  const refundEvt = { id: 'evt_r', type: 'charge.refunded', livemode: true, created: NOW, data: { object: { id: 'ch_9', object: 'charge', refunded: true, amount: 1000, amount_refunded: 1000, invoice: 'in_9', payment_intent: 'pi_9', metadata: {} } } };
  await d.query(`insert into public.plan_payment_holds(ref, reason, event) values ('in_9','x',$1), ('pi_9','x',$1)`, [JSON.stringify(refundEvt)]);
  w.ledger.length = 0;
  const r = await w.post({ id: 'evt_i', type: 'invoice.paid', livemode: true, created: NOW, data: { object: invDoc } }); assert.equal(r.status, 200);
  assert.match(JSON.stringify(w.ledger.at(-1)), /refunded_before_paid/);
  assert.deepEqual((await d.query(`select status from public.plan_orders order by id`)).rows.map((x) => x.status), ['paid', 'cancelled'], 'the granted renewal was cancelled by the replayed refund');
  assert.equal((await d.query(`select plan_paid_until p from public.profile_meta where slug='a'`)).rows[0].p.toISOString(), iso(NOW + 30 * 86400));
  fs.rmSync(w.tmp, { recursive: true, force: true });
});
