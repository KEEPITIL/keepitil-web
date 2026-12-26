// End-to-end wiring of the "settle your own order row after granting" logic (#737) through the REAL stripe-webhook index.ts and plan-db.mjs on PGlite (type-stripped, fake Stripe + PostgREST shim).
// A hook cancels the payment's order right before the tier write (a refund landing between the grant and setTier, with NO hold written): the handler must re-read its own row and take the entitlement back.
// Fails if the settle wiring in index.ts (getOrder / findByInvoice / otherPaidGeneral / endTier / shortenTo / now for the paid handlers) is removed. Originally written by Duet; adapted to the suite.
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/stripe-settle-wiring.pglite.test.mjs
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
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'whsettle-')); tmps.push(tmp);
  fs.writeFileSync(path.join(tmp, 'stripe.mjs'), 'export default class Stripe { constructor() { this.webhooks = { constructEventAsync: async (body) => JSON.parse(body) }; this.subscriptions = { retrieve: async () => ({ current_period_end: 1800000000 + 30 * 86400 }), cancel: async () => ({}) }; this.charges = { retrieve: async () => null }; this.invoices = { retrieve: async (id) => (globalThis.__invoices || {})[id] || null }; this.paymentIntents = { retrieve: async () => null }; this.refunds = { list: async () => ({ data: [] }) }; } }');
  fs.writeFileSync(path.join(tmp, 'supabase.mjs'), 'export const createClient = () => globalThis.__sb;');
  let src = strip(R('supabase/functions/stripe-webhook/index.ts'))
    .replace('"npm:stripe@16"', JSON.stringify(pathToFileURL(path.join(tmp, 'stripe.mjs')).href)).replace('"npm:@supabase/supabase-js@2"', JSON.stringify(pathToFileURL(path.join(tmp, 'supabase.mjs')).href))
    .replace(/from "\.\/([a-z-]+\.mjs)"/g, (m, f) => 'from ' + JSON.stringify(pathToFileURL(path.join(FN, f)).href));
  const file = path.join(tmp, 'index.mjs'); fs.writeFileSync(file, src); await import(pathToFileURL(file).href + '?' + Math.random());
  const post = async (event) => { const r = await globalThis.__handler(new Request('https://x/f', { method: 'POST', headers: { 'stripe-signature': 't' }, body: JSON.stringify(event) })); return { status: r.status, text: await r.text() }; };
  return { post, ledger, rpcs, tmp };
}
const NOW = 1800000000, iso = (t) => new Date(t * 1000).toISOString();
const hook = (d, sqlBefore) => { const sb = globalThis.__sb, from = sb.from.bind(sb); let fired = false; sb.from = (t) => { const b = from(t); if (t === 'profile_meta') { const u = b.update.bind(b); b.update = (p) => { if (p && p.plan_tier === 'general' && !fired) { fired = true; b.__pre = sqlBefore; } return u(p); }; const th = b.then.bind(b); b.then = (res, rej) => (b.__pre ? d.query(b.__pre).then(() => th(res, rej)) : th(res, rej)); } return b; }; };
test('WIRING checkout: the order is cancelled after markPaid and before setTier: the real index.ts ends the entitlement', { skip }, async () => {
  const d = await fresh(), w = await loadWebhook(d);
  const id = (await d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id) values ('a',$1,'general_monthly',1000,'subscription','pending','cs_1') returning id`, [U1])).rows[0].id;
  hook(d, `update public.plan_orders set status='cancelled' where id=${id}`);
  const r = await w.post({ id: 'evt_c', type: 'checkout.session.completed', livemode: true, created: NOW, data: { object: { id: 'cs_1', payment_status: 'paid', amount_total: 1000, subscription: 'sub_1', metadata: { plan_order_id: String(id), item: 'general_monthly', profile_slug: 'a', owner_id: U1 } } } });
  assert.equal(r.status, 200); assert.match(JSON.stringify(w.ledger.at(-1)), /refunded_during_grant/);
  assert.equal((await d.query(`select plan_tier t from public.profile_meta where slug='a'`)).rows[0].t, 'free'); assert.equal((await d.query(`select plan_paid_until u from public.profile_meta where slug='a'`)).rows[0].u, null);
  assert.equal((await d.query('select status from public.plan_orders where id=$1', [id])).rows[0].status, 'cancelled');
});
test('WIRING renewal: the renewal row is cancelled before setTier while the base order stays paid: the real index.ts cuts the plan back', { skip }, async () => {
  const d = await fresh(), w = await loadWebhook(d);
  const base = (await d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id, stripe_subscription_id) values ('a',$1,'general_monthly',1000,'subscription','paid','cs_1','sub_1') returning id`, [U1])).rows[0].id;
  await d.query(`update public.profile_meta set plan_tier='general', plan_paid_until=$1 where slug='a'`, [iso(NOW + 30 * 86400)]);
  hook(d, `update public.plan_orders set status='cancelled' where stripe_invoice_id='in_9'`);
  const meta = { plan_order_id: String(base), item: 'general_monthly', profile_slug: 'a', owner_id: U1 };
  const inv = { id: 'in_9', payment_intent: 'pi_9', subscription: 'sub_1', amount_paid: 1000, billing_reason: 'subscription_cycle', subscription_details: { metadata: meta }, lines: { data: [{ period: { start: NOW + 30 * 86400, end: NOW + 60 * 86400 } }] } };
  const r = await w.post({ id: 'evt_i', type: 'invoice.paid', livemode: true, created: NOW, data: { object: inv } });
  assert.equal(r.status, 200); assert.match(JSON.stringify(w.ledger.at(-1)), /refunded_during_grant/);
  const m = (await d.query(`select plan_tier t, plan_paid_until u from public.profile_meta where slug='a'`)).rows[0];
  assert.equal(m.t, 'general', 'the base order is still paid'); assert.equal(m.u.toISOString(), iso(NOW + 30 * 86400), 'cut back to the start of the cancelled period');
  assert.deepEqual((await d.query('select status from public.plan_orders order by id')).rows.map((x) => x.status), ['paid', 'cancelled']);
});

// ── A REJECTED checkout event (wrong session / amount / owner: markPaid writes 0 rows) must never run the settle: it did not grant, so it must not end ANOTHER profile's plan named in its metadata.
async function rejected(label, mkRow, mkEvent) {
  test(`REJECTED checkout (${label}): nothing is written; the unrelated profile named in the event metadata keeps its paid plan; the real order row is untouched`, { skip }, async () => {
    const d = await fresh(), w = await loadWebhook(d);
    const id = (await d.query(...mkRow())).rows[0].id;
    const other = (await d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id) values ('b',$1,'general_monthly',1000,'subscription','paid','cs_b') returning id`, [U2])).rows[0].id;
    await d.query(`update public.profile_meta set plan_tier='general', plan_paid_until=$1 where slug='b'`, [iso(NOW + 90 * 86400)]);
    const before = JSON.stringify([(await d.query('select id,status,stripe_session_id from public.plan_orders order by id')).rows, (await d.query(`select slug,plan_tier,plan_paid_until from public.profile_meta order by slug`)).rows]);
    const r = await w.post(mkEvent(id));
    assert.equal(r.status, 200);
    assert.ok(!/refunded_during_grant|refunded_after_grant|ended/.test(JSON.stringify(w.ledger)), 'a rejected event reports no settle: ' + JSON.stringify(w.ledger));
    assert.equal(JSON.stringify([(await d.query('select id,status,stripe_session_id from public.plan_orders order by id')).rows, (await d.query(`select slug,plan_tier,plan_paid_until from public.profile_meta order by slug`)).rows]), before, 'no row and no entitlement moved');
    assert.ok(other > 0);
  });
}
const ins = (status, sid) => () => [`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id) values ('a',$1,'general_monthly',1000,'subscription',$2,$3) returning id`, [U1, status, sid]];
const evt = (sid, amount, slug, owner) => (id) => ({ id: 'evt_x', type: 'checkout.session.completed', livemode: true, created: NOW, data: { object: { id: sid, payment_status: 'paid', amount_total: amount, subscription: 'sub_x', metadata: { plan_order_id: String(id), item: 'general_monthly', profile_slug: slug, owner_id: owner } } } });
await rejected('wrong session on a cancelled row', ins('cancelled', 'cs_1'), evt('cs_wrong', 999, 'b', U2));
await rejected('wrong amount on a cancelled row', ins('cancelled', 'cs_1'), evt('cs_1', 999, 'b', U2));
await rejected('wrong owner/profile on an unlinked pending row (orphan recovery refuses)', ins('pending', null), evt('cs_new', 1000, 'b', U2));
await rejected('right session but the row is cancelled: nothing granted, nothing settled', ins('cancelled', 'cs_1'), evt('cs_1', 1000, 'b', U2));
