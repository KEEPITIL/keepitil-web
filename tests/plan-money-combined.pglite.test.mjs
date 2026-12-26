// Synthetic evidence for #729 + #730 together (no Stripe, no prod, no network): the REAL kil-plan-checkout edge function (type-stripped, fake Stripe) and the REAL stripe-webhook
// plan handlers (plan-order.mjs + plan-db.mjs) run against ONE Postgres (PGlite) with the Dec-14 drafts and BOTH Dec-25 drafts applied.
//   1. a combined flow: fixed order, retry, subscription, renewal, duplicate event, out-of-order event, refund, cross-owner deny
//   2. KIL_CHECKOUT_PAUSED=1: kil-plan-checkout answers 503, but the webhook still records paid orders and renewals, and the ticket path never reads the flag
//   3. logical rollback rehearsal: queued events kept; the PREVIOUS (origin/main) webhook code still works with the new columns present; the destructive rollback is last resort
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/plan-money-combined.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mod from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
const R = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const strip = mod.stripTypeScriptTypes;
const skipStrip = skip || (strip ? false : 'node lacks stripTypeScriptTypes');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { makePlanDb } = await imp('supabase/functions/stripe-webhook/plan-db.mjs');
const { handlePlanOrder, handleInvoicePaid } = await imp('supabase/functions/stripe-webhook/plan-order.mjs');
const { handle: handleTicketsEtc, classify } = await imp('supabase/functions/stripe-webhook/webhook.mjs');
const { pick } = await imp('supabase/functions/kil-plan-checkout/items.mjs');
const U1 = '00000000-0000-0000-0000-000000000001', U2 = '00000000-0000-0000-0000-000000000002';
const TOK = { t1: U1, t2: U2 };
const RID = (n) => 'req_combined_' + String(n).padStart(8, '0');
const iso = (s) => new Date(s * 1000).toISOString();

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
      gt(c, v) { q.where.push(`${ident(c)} > ${lit(v)}`); return b; }, neq(c, v) { q.where.push(`${ident(c)} <> ${lit(v)}`); return b; },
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

// ── the real edge function, fake Stripe (records every call; same idempotency key -> same session) ───────────────────────────────────────────────────
async function checkoutFn(d) {
  const state = { creates: [], sessions: new Map(), byKey: new Map(), paused: false, n: 0 };
  class Stripe { constructor() { this.checkout = { sessions: {
    create: async (params, o) => {
      const k = o && o.idempotencyKey; if (!k) throw new Error('no idempotency key');
      if (state.byKey.has(k)) return state.byKey.get(k);
      const s = { id: 'cs_syn_' + (++state.n), url: 'https://checkout.stripe.test/' + state.n, status: 'open', params }; state.creates.push(params); state.sessions.set(s.id, s); state.byKey.set(k, s); return s;
    },
    retrieve: async (id) => state.sessions.get(id),
  } }; } }
  const src = strip(R('supabase/functions/kil-plan-checkout/index.ts')).replace(/^import Stripe .*$/m, '').replace(/^import \{ createClient \}.*$/m, '').replace(/^import \{ pick \}.*$/m, '');
  let handler; const Deno = { env: { get: (k) => (k === 'KIL_CHECKOUT_PAUSED' ? (state.paused ? '1' : undefined) : k === 'STRIPE_SECRET_KEY' ? ('sk_' + 'live_unittest') : 'x') }, serve: (h) => { handler = h; } };
  new Function('Deno', 'Stripe', 'createClient', 'pick', src)(Deno, Stripe, () => shim(d), pick);
  const post = async (body, tok = 't1') => { const r = await handler(new Request('https://x/f', { method: 'POST', headers: { authorization: 'Bearer ' + tok }, body: JSON.stringify(body) })); return { status: r.status, j: await r.json() }; };
  return { state, post };
}

// ── the real webhook plan handlers, wired the way index.ts wires them ────────────────────────────────────────────────────────────────────────────────
function webhook(d, periodEnds = {}) {
  const sb = shim(d), pd = makePlanDb(sb);
  const insertInvoiceOrder = async (row) => { const { error } = await sb.from('plan_orders').insert(row); if (error) { if (error.code === '23505') return 0; throw new Error(error.message); } return 1; };
  const send = async (event) => {
    const hit = (await handleInvoicePaid(event, { findOrder: (id) => pd.findOrder(id), insertInvoiceOrder, setTier: (s, u) => pd.setTier(s, u) }))
      || (await handlePlanOrder(event, { markPaid: (...a) => pd.markPaid(...a), linkSubscription: (id, sub) => pd.linkSubscription(id, sub), periodEnd: async (s) => periodEnds[s.subscription] || null, setTier: (s, u) => pd.setTier(s, u) }));
    return hit ? hit.outcome : 'not_a_plan_event';
  };
  return { send, pd, sb };
}
const completed = (session, o) => ({ type: 'checkout.session.completed', data: { object: { id: session.id, payment_status: 'paid', amount_total: session.params.line_items[0].price_data.unit_amount, metadata: session.params.metadata, subscription: session.params.mode === 'subscription' ? 'sub_' + session.id : undefined, ...o } } });
const invoice = (id, order, end, o) => ({ type: 'invoice.paid', data: { object: { id, subscription: 'sub_' + order.sid, amount_paid: 1000, billing_reason: 'subscription_cycle', subscription_details: { metadata: { plan_order_id: String(order.id), item: 'general_monthly', profile_slug: 'a', owner_id: U1 } }, lines: { data: [{ period: { end } }] }, ...o } } });
const rows = async (d) => (await d.query('select id, owner_id, profile_slug, item, status, stripe_session_id, stripe_subscription_id, stripe_invoice_id, client_request_id from public.plan_orders order by id')).rows;
const meta = async (d, slug = 'a') => (await d.query('select plan_tier, plan_paid_until from public.profile_meta where slug=$1', [slug])).rows[0];
const snap = async (d) => JSON.stringify([await rows(d), (await d.query('select slug, plan_tier, plan_paid_until from public.profile_meta order by slug')).rows]);

test('combined flow: fixed order, retry, subscription, renewal, duplicate, out-of-order, refund and cross-owner deny, through both functions on one schema', { skip: skipStrip }, async () => {
  const d = await fresh(), fn = await checkoutFn(d), wh = webhook(d, { sub_cs_syn_2: 1900000000 });

  // fixed-price order: ONE pending row, ONE Stripe session; the lost-reply retry gets the same url
  const a1 = await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(1) }), a2 = await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(1) });
  assert.equal(a1.status, 200); assert.equal(a2.status, 200); assert.equal(a1.j.url, a2.j.url); assert.equal(fn.state.creates.length, 1); assert.equal((await rows(d)).length, 1);
  const fixed = fn.state.sessions.get('cs_syn_1'); assert.equal(fixed.params.metadata.owner_id, U1);
  // the webhook records it paid from the metadata the function really put on the session; a duplicate event changes nothing
  assert.equal(await wh.send(completed(fixed)), 'plan_order_paid'); const afterPaid = await snap(d);
  assert.equal(await wh.send(completed(fixed)), 'plan_order_paid', 'a re-delivery re-matches the paid row'); assert.equal(await snap(d), afterPaid, 'duplicate checkout event: no change');
  // a retry AFTER payment is refused, not a second charge
  const late = await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(1) }); assert.equal(late.status, 409); assert.equal(fn.state.creates.length, 1);

  // General monthly: checkout, then the subscription id and the first period are recorded; a renewal extends; a duplicate invoice changes nothing
  const g = await fn.post({ profile_slug: 'a', item: 'general_monthly', client_request_id: RID(2) }); assert.equal(g.status, 200);
  const gs = fn.state.sessions.get('cs_syn_2'); assert.equal(gs.params.subscription_data.metadata.plan_order_id, gs.params.metadata.plan_order_id);
  assert.equal(await wh.send(completed(gs)), 'plan_order_paid'); const gorder = { id: Number(gs.params.metadata.plan_order_id), sid: gs.id };
  assert.equal((await meta(d)).plan_tier, 'general'); assert.equal((await meta(d)).plan_paid_until.toISOString(), iso(1900000000));
  assert.equal((await rows(d)).find((r) => r.id === gorder.id).stripe_subscription_id, 'sub_cs_syn_2');
  assert.equal(await wh.send(invoice('in_2', gorder, 1950000000)), 'plan_invoice_paid'); assert.equal((await meta(d)).plan_paid_until.toISOString(), iso(1950000000));
  const afterRenewal = await snap(d);
  assert.equal(await wh.send(invoice('in_2', gorder, 1950000000)), 'plan_invoice_duplicate'); assert.equal(await snap(d), afterRenewal, 'duplicate invoice: nothing changes');
  // out of order: an OLDER renewal arriving late never shortens the paid period (its payment is still recorded once)
  assert.equal(await wh.send(invoice('in_1', gorder, 1920000000)), 'plan_invoice_paid'); assert.equal((await meta(d)).plan_paid_until.toISOString(), iso(1950000000), 'not shortened');
  // a late checkout event after a renewal also keeps the longer period
  assert.equal(await wh.send(completed(gs)), 'plan_order_paid'); assert.equal((await meta(d)).plan_paid_until.toISOString(), iso(1950000000));
  const inv = (await rows(d)).filter((r) => r.stripe_invoice_id); assert.deepEqual(inv.map((r) => r.stripe_invoice_id).sort(), ['in_1', 'in_2']);

  // refund of a plan payment: the plan webhook has no refund handler (documented gap, see the evidence packet): the event is accepted (200), rows and tier are untouched
  const beforeRefund = await snap(d), calls = [];
  const res = await handleTicketsEtc({ id: 'evt_r1', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_plan', refunded: true } } }, { rpc: async (n) => { calls.push(n); return { data: { refunded_rows: 0 }, error: null }; }, ledger: async () => {}, log: () => {}, listRefunds: async () => [] });
  assert.equal(res.status, 200); assert.equal(await snap(d), beforeRefund, 'a refund event never touches plan_orders or the tier');
  assert.ok(calls.every((n) => /ticket|vs_/.test(n)), 'only ticket / VS rpcs are called: ' + calls.join(','));
  // the manual path: the entitlement order is cancelled by hand -> a later renewal grants nothing (needs_review, tier and rows unchanged)
  await d.query(`update public.plan_orders set status='cancelled' where id=$1`, [gorder.id]); const beforeLate = await snap(d);
  assert.equal(await wh.send(invoice('in_3', gorder, 2100000000)), 'needs_review'); assert.equal(await snap(d), beforeLate);

  // cross-owner: another signed-in owner cannot start an order for this profile (403, nothing written, no session); nor an unsigned caller
  const n = (await rows(d)).length, c = fn.state.creates.length;
  assert.equal((await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(9) }, 't2')).status, 403);
  assert.equal((await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(9) }, 'nobody')).status, 401);
  assert.equal((await rows(d)).length, n); assert.equal(fn.state.creates.length, c);
  // and an event naming the wrong owner cannot pay an unlinked pending order of someone else
  const orphan = (await d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, client_request_id) values ('a',$1,'logo-design',4900,'payment','pending',$2) returning id`, [U1, RID(7)])).rows[0].id;
  const evil = { type: 'checkout.session.completed', data: { object: { id: 'cs_evil', payment_status: 'paid', amount_total: 4900, metadata: { plan_order_id: String(orphan), item: 'logo-design', profile_slug: 'a', owner_id: U2 } } } };
  assert.equal(await wh.send(evil), 'needs_review'); assert.equal((await rows(d)).find((r) => r.id === orphan).status, 'pending');
});

test('pause: KIL_CHECKOUT_PAUSED=1 stops ONLY kil-plan-checkout; the webhook still records paid orders and renewals; the ticket path never reads the flag', { skip: skipStrip }, async () => {
  const d = await fresh(), fn = await checkoutFn(d), wh = webhook(d, { sub_cs_syn_2: 1900000000 });
  // two checkouts started BEFORE the pause (one fixed, one General), still unpaid
  await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(1) }); await fn.post({ profile_slug: 'a', item: 'general_monthly', client_request_id: RID(2) });
  const fixed = fn.state.sessions.get('cs_syn_1'), gen = fn.state.sessions.get('cs_syn_2'); assert.equal(fn.state.creates.length, 2);

  fn.state.paused = true; const before = await snap(d), creates = fn.state.creates.length;
  const p = await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(3) }); assert.equal(p.status, 503); assert.match(p.j.error, /paused/);
  assert.equal((await fn.post({ profile_slug: 'b', item: 'general_monthly', client_request_id: RID(4) }, 't2')).status, 503);
  assert.equal(await snap(d), before, 'paused: no row written'); assert.equal(fn.state.creates.length, creates, 'paused: no Stripe session');
  assert.equal((await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(1) })).status, 503, 'even a retry of an existing id waits (the page shows Try again with the same id)');

  // while paused: the webhook records the payments that were already in flight, and the renewal
  assert.equal(await wh.send(completed(fixed)), 'plan_order_paid'); assert.equal(await wh.send(completed(gen)), 'plan_order_paid');
  const gorder = { id: Number(gen.params.metadata.plan_order_id), sid: gen.id };
  assert.equal(await wh.send(invoice('in_p1', gorder, 1950000000)), 'plan_invoice_paid');
  assert.deepEqual((await rows(d)).map((r) => r.status), ['paid', 'paid', 'paid']); assert.equal((await meta(d)).plan_paid_until.toISOString(), iso(1950000000)); assert.equal((await meta(d)).plan_tier, 'general');

  // the event-ticket path: classified and fulfilled by webhook.mjs, which has no access to the flag; the flag is read in exactly one source file
  const ticketEv = { id: 'evt_t', type: 'checkout.session.completed', data: { object: { id: 'cs_tix', payment_status: 'paid', payment_intent: 'pi_t', amount_total: 2000, metadata: { event_id: '5', items: JSON.stringify([{ t: 9, q: 1, u: 2000 }]) } } } };
  assert.equal(classify(ticketEv), 'tickets');
  const seen = []; const r = await handleTicketsEtc(ticketEv, { rpc: async (n, a) => { seen.push(n); return { data: { ok: true, order_ids: [1], tokens: [] }, error: null }; }, paymentIntent: async () => null, tiers: async () => [{ id: 9, qty_total: 10, qty_sold: 1 }], ledger: async () => {}, log: () => {}, ticketEmail: async () => null, listRefunds: async () => [] });
  assert.equal(r.status, 200); assert.ok(seen.includes('fulfill_ticket_order'), 'tickets are fulfilled while checkout is paused');
  const dirs = fs.readdirSync(path.join(root, 'supabase/functions'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  const readers = []; const walk = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); if (e.isDirectory()) walk(f); else if (/\.(ts|mjs|js)$/.test(e.name) && fs.readFileSync(f, 'utf8').includes('KIL_CHECKOUT_PAUSED')) readers.push(path.relative(root, f)); } };
  walk(path.join(root, 'supabase/functions'));
  assert.deepEqual(readers, ['supabase/functions/kil-plan-checkout/index.ts'], 'the pause flag appears only in kil-plan-checkout');
  assert.ok(!dirs.includes('create-checkout'), 'the event-ticket create-checkout is deployed outside this repo and is not changed by #729/#730');
  assert.ok(!fs.readFileSync(path.join(root, 'supabase/functions/kil-plan-checkout/index.ts'), 'utf8').includes('create-checkout'));

  // unpause: checkout works again and honours the same id
  fn.state.paused = false; const back = await fn.post({ profile_slug: 'a', item: 'general_monthly', client_request_id: RID(2) }); assert.equal(back.status, 409, 'that order is already paid: refused, not re-charged');
  assert.equal((await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(3) })).status, 200);
});

test('logical rollback rehearsal: both drafts stay applied, queued events are kept, the PREVIOUS webhook code path still works with the new columns present, then the new code replays them idempotently', { skip: skipStrip }, async () => {
  // the previous webhook = plan-order.mjs as on main before #730, kept as a fixture so the proof does not depend on git or on what main looks like later
  const prev = await imp('tests/fixtures/stripe-webhook-previous/plan-order.mjs');

  const d = await fresh(), fn = await checkoutFn(d), sb = shim(d);
  // checkouts made with the NEW function; their payment events are queued (not yet delivered) because we paused and rolled the webhook back
  await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(1) }); await fn.post({ profile_slug: 'a', item: 'general_monthly', client_request_id: RID(2) });
  const queued = [completed(fn.state.sessions.get('cs_syn_1')), completed(fn.state.sessions.get('cs_syn_2'))];
  fn.state.paused = true;                                                                                              // step 1 of the runbook: pause the new function
  assert.equal((await fn.post({ profile_slug: 'a', item: 'logo-design', client_request_id: RID(5) })).status, 503);
  // step "redeploy the previous webhook": its plain statements (no new column named) run against the schema that has both new columns
  const prevDb = {
    markPaid: async (id, amt, sid) => { const r = await sb.from('plan_orders').update({ status: 'paid' }).eq('id', id).in('status', ['pending', 'paid']).eq('cents', amt ?? -1).eq('stripe_session_id', sid).select('id'); return (r.data || []).length; },
    periodEnd: async () => 1900000000,
    setTier: async (slug, untilIso) => { await sb.from('profile_meta').update({ plan_tier: 'general', plan_paid_until: untilIso }).eq('slug', slug); },
  };
  for (const e of queued) assert.equal((await prev.handlePlanOrder(e, prevDb)).outcome, 'plan_order_paid');
  assert.deepEqual((await rows(d)).map((r) => r.status), ['paid', 'paid']); assert.equal((await meta(d)).plan_tier, 'general');
  assert.equal((await rows(d))[0].client_request_id, RID(1), 'the additive columns and their values are untouched by the previous code');
  // the queued events are retained and are replayed once the new webhook is back: idempotent, same rows, subscription id gets recorded, nothing doubles
  const wh = webhook(d, { sub_cs_syn_2: 1900000000 }), before = (await rows(d)).length;
  for (const e of queued) assert.equal(await wh.send(e), 'plan_order_paid');
  assert.equal((await rows(d)).length, before); assert.equal((await rows(d)).find((r) => r.item === 'general_monthly').stripe_subscription_id, 'sub_cs_syn_2');
  assert.equal((await meta(d)).plan_paid_until.toISOString(), iso(1900000000));
  // last resort only: the destructive rollbacks leave every order row, the previous code still works, and nothing else is lost
  await d.exec(R('db/drafts/2026-12-27-plan-payment-holds.rollback.sql')); await d.exec(R('db/drafts/2026-12-25-plan-orders-subscription-id.rollback.sql')); await d.exec(R('db/drafts/2026-12-25-plan-orders-request-id.rollback.sql'));
  const cols = (await d.query(`select column_name from information_schema.columns where table_name='plan_orders'`)).rows.map((r) => r.column_name);
  assert.ok(!cols.includes('client_request_id') && !cols.includes('stripe_subscription_id')); assert.equal((await rows0(d)).length, before);
  const late = (await d.query(`insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, status, stripe_session_id) values ('a',$1,'logo-design',4900,'payment','pending','cs_late') returning id`, [U1])).rows[0].id;
  assert.equal((await prev.handlePlanOrder({ type: 'checkout.session.completed', data: { object: { id: 'cs_late', payment_status: 'paid', amount_total: 4900, metadata: { plan_order_id: String(late), item: 'logo-design', profile_slug: 'a' } } } }, prevDb)).outcome, 'plan_order_paid');
});
const rows0 = async (d) => (await d.query('select id from public.plan_orders')).rows;
