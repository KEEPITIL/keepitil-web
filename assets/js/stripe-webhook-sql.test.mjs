// 20261203100000_stripe_webhook_v54.sql + rollback, run for real in PGlite on a stand-in of the prod tables (columns, unique index
// and refund_ticket_order as read from keepitil-prod on 2026-12-03). Uses the @electric-sql/pglite devDependency that CI installs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mig = (f) => fs.readFileSync(path.join(here, '..', '..', 'supabase', 'migrations', f), 'utf8');
let PGlite = null;
try { PGlite = (await import('@electric-sql/pglite')).PGlite; } catch (e) { /* not installed */ }
const skip = PGlite ? false : 'npm ci first (@electric-sql/pglite is a devDependency)';

const UP = mig('20261203100000_stripe_webhook_v54.sql'), DOWN = mig('20261203100000_stripe_webhook_v54.rollback.sql');
// prod's refund_ticket_order (pre-v54) == the body the rollback restores; the stand-in starts from it
const PROD_REFUND = DOWN.slice(DOWN.indexOf('create or replace function public.refund_ticket_order'), DOWN.indexOf('revoke all on function public.refund_ticket_order'));
const STANDIN = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  grant usage on schema public to anon, authenticated, service_role;
  -- Supabase's default privileges: new tables and functions are granted to all three API roles, so every revoke in the migration is really exercised
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create table public.ticket_tiers (id bigint primary key, event_id bigint not null, name text not null default 'General Admission', price_cents int not null default 0, qty_total int, qty_sold int not null default 0);
  create table public.event_orders (id bigint generated always as identity primary key, event_id bigint, tier_id bigint, buyer_email text, buyer_handle text, qty int not null default 1,
    status text not null default 'pending' check (status in ('pending','paid','checked_in','refunded','cancelled')), amount_cents int, stripe_session_id text, stripe_payment_intent text,
    application_fee_cents int, organizer_acct text, qr_token text default replace(gen_random_uuid()::text, '-', ''), checked_in_at timestamptz, referral_code text, created_at timestamptz not null default now());
  create unique index event_orders_session_tier_uidx on public.event_orders (stripe_session_id, tier_id) where stripe_session_id is not null;
  ${PROD_REFUND}
  revoke all on function public.refund_ticket_order(text, text) from public, anon, authenticated;
  insert into public.ticket_tiers (id, event_id, qty_total, qty_sold) values (7, 42, 100, 5), (8, 42, null, 2);
  insert into public.event_orders (event_id, tier_id, qty, status, amount_cents, stripe_session_id, stripe_payment_intent) values
    (42, 7, 2, 'paid', 5000, 'cs_1', 'pi_1'),   -- id 1
    (42, 8, 1, 'paid', 1000, 'cs_1', 'pi_1'),   -- id 2 (same payment, second tier)
    (42, 7, 1, 'paid', 2500, 'cs_2', 'pi_2'),   -- id 3
    (42, 7, 2, 'paid', 5000, 'cs_3', 'pi_3');   -- id 4
`;
async function fresh(up = true) { const db = new PGlite(); await db.exec(STANDIN); if (up) await db.exec(UP); return db; }
const as = async (db, role, sql, args) => { await db.exec('set role ' + role); try { return (await db.query(sql, args || [])).rows; } finally { await db.exec('reset role'); } };
const svc = async (db, sql, args) => (await as(db, 'service_role', sql, args))[0].r;
const order = async (db, id) => (await db.query('select status, refunded_at is not null as stamped, stripe_refund_id, refund_cents, dispute_status, disputed_at is not null as disputed from public.event_orders where id = $1', [id])).rows[0];
const sold = async (db, tier) => (await db.query('select qty_sold from public.ticket_tiers where id = $1', [tier])).rows[0].qty_sold;

test('BEFORE (prod today): refund_ticket_order flips EVERY row of a payment, so a one-tier partial refund mislabels the other tier', { skip }, async () => {
  const db = await fresh(false);
  assert.deepEqual(await svc(db, `select public.refund_ticket_order(null, 'pi_1') as r`), { ok: true, refunded_rows: 2 });
  const st = (await db.query('select id, status from public.event_orders where id in (1, 2) order by id')).rows;
  assert.deepEqual(st, [{ id: 1, status: 'refunded' }, { id: 2, status: 'refunded' }]);
});

test('AFTER: refund_ticket_order_row refunds one row, releases its seats, is idempotent, and refuses a row from another payment', { skip }, async () => {
  const db = await fresh();
  assert.deepEqual(await svc(db, `select public.refund_ticket_order_row(1, 'pi_1', 're_a', 5000) as r`), { ok: true, already: false, order_id: 1 });
  assert.deepEqual(await order(db, 1), { status: 'refunded', stamped: true, stripe_refund_id: 're_a', refund_cents: 5000, dispute_status: null, disputed: false });
  assert.equal((await order(db, 2)).status, 'paid', 'the other tier of the same payment is untouched');
  assert.equal(await sold(db, 7), 3);
  assert.deepEqual(await svc(db, `select public.refund_ticket_order_row(1, 'pi_1', 're_a', 5000) as r`), { ok: true, already: true, order_id: 1, same_refund: true });
  assert.equal(await sold(db, 7), 3, 'a retry does not release seats twice');
  assert.deepEqual(await svc(db, `select public.refund_ticket_order_row(3, 'pi_1', 're_z', 1) as r`), { ok: false, error: 'order_not_on_payment', order_id: 3 });
  assert.deepEqual(await svc(db, `select public.refund_ticket_order_row(999, 'pi_1', 're_z', 1) as r`), { ok: false, error: 'order_not_on_payment', order_id: 999 });
  assert.equal((await order(db, 3)).status, 'paid');
  await assert.rejects(svc(db, `select public.refund_ticket_order_row(1, 'pi_1', '', 1) as r`), /required/);
});

test('AFTER: a refund that fails later puts its row back to paid and takes the seats again; other refunds are untouched', { skip }, async () => {
  const db = await fresh();
  await svc(db, `select public.refund_ticket_order_row(1, 'pi_1', 're_a', 5000) as r`);
  await svc(db, `select public.refund_ticket_order_row(3, 'pi_2', 're_b', 2500) as r`);
  assert.equal(await sold(db, 7), 2);
  assert.deepEqual(await svc(db, `select public.revert_ticket_refund_row('re_a') as r`), { ok: true, reverted_rows: 1 });
  assert.deepEqual(await order(db, 1), { status: 'paid', stamped: false, stripe_refund_id: 're_a', refund_cents: null, dispute_status: null, disputed: false });
  assert.equal((await order(db, 3)).status, 'refunded'); assert.equal(await sold(db, 7), 4);
  assert.deepEqual(await svc(db, `select public.revert_ticket_refund_row('re_a') as r`), { ok: true, reverted_rows: 0 }, 'idempotent');
});

test('AFTER: full refunds still flip every paid row (now stamped); disputes are recorded on the payment\'s rows', { skip }, async () => {
  const db = await fresh();
  assert.deepEqual(await svc(db, `select public.refund_ticket_order(null, 'pi_1') as r`), { ok: true, refunded_rows: 2 });
  assert.equal((await order(db, 2)).stamped, true); assert.equal(await sold(db, 8), 1);
  assert.deepEqual(await svc(db, `select public.mark_ticket_dispute('pi_3', 'dp_1', 'needs_response') as r`), { ok: true, rows: 1 });
  assert.deepEqual(await order(db, 4), { status: 'paid', stamped: false, stripe_refund_id: null, refund_cents: null, dispute_status: 'needs_response', disputed: true });
  await svc(db, `select public.mark_ticket_dispute('pi_3', null, 'won') as r`);
  assert.equal((await db.query(`select stripe_dispute_id, dispute_status from public.event_orders where id = 4`)).rows[0].stripe_dispute_id, 'dp_1');
});

test('AFTER: the ledger keeps one row per Stripe event id and counts redeliveries', { skip }, async () => {
  const db = await fresh();
  await svc(db, `select public.kil_stripe_ledger('evt_1', 'charge.refunded', false, 1764720000, 'refunded_full', '{"payment_intent":"pi_1"}') as r`);
  await svc(db, `select public.kil_stripe_ledger('evt_1', 'charge.refunded', false, 1764720000, 'refunded_full', '{"payment_intent":"pi_1"}') as r`);
  const rows = (await db.query(`select event_id, type, deliveries, outcome, detail, stripe_created from public.stripe_webhook_events`)).rows;
  assert.equal(rows.length, 1); assert.equal(rows[0].deliveries, 2); assert.deepEqual(rows[0].detail, { payment_intent: 'pi_1' });
  assert.equal(new Date(rows[0].stripe_created).toISOString(), '2025-12-03T00:00:00.000Z');
  await assert.rejects(svc(db, `select public.kil_stripe_ledger('not-an-event', 'x', false, null, 'x', '{}') as r`), /check/);
});

test('AFTER: none of it is reachable by anon or signed-in users (functions or ledger table)', { skip }, async () => {
  const db = await fresh();
  for (const role of ['anon', 'authenticated']) {
    for (const sql of [`select public.refund_ticket_order_row(1, 'pi_1', 're_a', 1)`, `select public.revert_ticket_refund_row('re_a')`, `select public.mark_ticket_dispute('pi_1', 'dp', 'lost')`,
      `select public.refund_ticket_order(null, 'pi_1')`, `select public.kil_stripe_ledger('evt_x', 't', false, null, 'o', '{}')`, `select * from public.stripe_webhook_events`]) {
      await assert.rejects(as(db, role, sql), /permission denied/, role + ': ' + sql);
    }
  }
  assert.equal((await order(db, 1)).status, 'paid');
});

test('ROLLBACK: removes every v54 object and restores prod\'s refund_ticket_order; existing orders survive', { skip }, async () => {
  const db = await fresh();
  await svc(db, `select public.refund_ticket_order_row(3, 'pi_2', 're_b', 2500) as r`);
  await db.exec(DOWN);
  const left = (await db.query(`select proname from pg_proc where proname in ('refund_ticket_order_row','revert_ticket_refund_row','mark_ticket_dispute','kil_stripe_ledger')`)).rows;
  assert.deepEqual(left, []);
  assert.equal((await db.query(`select to_regclass('public.stripe_webhook_events') as t`)).rows[0].t, null);
  const cols = (await db.query(`select column_name from information_schema.columns where table_name = 'event_orders' and column_name in ('refunded_at','stripe_refund_id','refund_cents','disputed_at','dispute_status','stripe_dispute_id')`)).rows;
  assert.deepEqual(cols, []);
  assert.equal((await db.query('select count(*)::int as n from public.event_orders')).rows[0].n, 4);
  const def = (await db.query(`select pg_get_functiondef('public.refund_ticket_order(text,text)'::regprocedure) as d`)).rows[0].d;
  assert.doesNotMatch(def, /refunded_at/);
  assert.deepEqual(await svc(db, `select public.refund_ticket_order(null, 'pi_1') as r`), { ok: true, refunded_rows: 2 });
  await assert.rejects(as(db, 'authenticated', `select public.refund_ticket_order(null, 'pi_3')`), /permission denied/);
  // and the migration applies again cleanly after a rollback
  await db.exec(UP);
  assert.deepEqual(await svc(db, `select public.revert_ticket_refund_row('re_none') as r`), { ok: true, reverted_rows: 0 });
});
