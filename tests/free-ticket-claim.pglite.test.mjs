// kil_claim_free_ticket, run in PGlite against a stand-in of the prod tables (read 2027-01-02).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'supabase', 'migrations', f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', C = '33333333-3333-3333-3333-333333333333';
const STANDIN = `
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, is_anonymous boolean);
  create role anon nologin; create role authenticated nologin;
  create table public.app_users (id uuid primary key, handle text);
  create table public.platform_config (key text, value text);
  create table public.events (id bigint primary key, slug text, open boolean);
  create table public.ticket_tiers (id bigint primary key, event_id bigint, price_cents int not null, qty_total int, qty_sold int not null default 0, sales_start timestamptz, sales_end timestamptz);
  create table public.event_orders (id bigint generated always as identity primary key, event_id bigint, tier_id bigint, buyer_email text, buyer_handle text, qty int not null, status text not null, amount_cents int, stripe_session_id text, stripe_payment_intent text,
    qr_token text default replace(gen_random_uuid()::text, '-', ''));
  create unique index on public.event_orders (stripe_session_id, tier_id) where stripe_session_id is not null;
  create function public.kil_err(p_code text, p_message text) returns jsonb language sql as $$ select jsonb_build_object('error', p_code, 'message', p_message) $$;
  create function public.kil_rsvp_public_event(p_slug text) returns bigint language sql security definer as $$ select id from public.events where slug = p_slug and open $$;
  insert into auth.users values ('${A}', 'a@x.test', now(), false), ('${B}', 'b@x.test', now(), false), ('${C}', 'c@x.test', null, false);
  insert into public.events values (1, 'free', true), (2, 'closed', false);
  insert into public.ticket_tiers (id, event_id, price_cents, qty_total) values (10, 1, 0, 3), (11, 1, 500, null), (20, 2, 0, null);
  grant usage on schema public, auth to authenticated, anon;
`;
async function fresh() { const db = new PGlite(); await db.exec(STANDIN); await db.exec(rd('20270102140000_free_ticket_claim.sql')); return db; }
async function claim(db, uid, args) {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false)`); await db.exec('set role authenticated');
  try { return (await db.query(`select public.kil_claim_free_ticket(${args}) as r`)).rows[0].r; } finally { await db.exec('reset role'); }
}
const sold = async (db) => (await db.query('select qty_sold, (select count(*)::int from public.event_orders) n from public.ticket_tiers where id = 10')).rows[0];
test('one order with a ticket code; a replay returns the same one; capacity holds', { skip }, async () => {
  const db = await fresh();
  const r = await claim(db, A, `'free', 10, 2`); assert.equal(r.ok, true); assert.match(r.qr_token, /^[0-9a-f]{32}$/); assert.equal(r.amount_cents, 0);
  const again = await claim(db, A, `'free', 10, 2`); assert.equal(again.already, true); assert.equal(again.qr_token, r.qr_token);
  assert.deepEqual(await sold(db), { qty_sold: 2, n: 1 });
  assert.equal((await claim(db, B, `'free', 10, 2`)).error, 'sold_out');
  assert.equal((await claim(db, B, `'free', 10, 1`)).ok, true); assert.deepEqual(await sold(db), { qty_sold: 3, n: 2 });
  assert.equal((await claim(db, A, `'free', 10`)).already, true, 'sold out still returns your own ticket');
});
test('refusals write nothing', { skip }, async () => {
  const db = await fresh();
  for (const [uid, args, code] of [['', `'free', 10`, 'not_authenticated'], [A, `'free', 10, 1, '${B}'`, 'account_changed'], [C, `'free', 10`, 'email_required'], [A, `'free', 11`, 'not_free'],
    [A, `'free', 20`, 'tier_not_found'], [A, `'closed', 20`, 'event_closed'], [A, `'free', 10, 11`, 'bad_quantity'], [A, `'free', 10, 0`, 'bad_quantity']]) assert.equal((await claim(db, uid, args)).error, code, args);
  await db.exec("insert into public.platform_config values ('free_tickets_enabled', '0')"); assert.equal((await claim(db, A, `'free', 10`)).error, 'not_enabled');
  assert.deepEqual(await sold(db), { qty_sold: 0, n: 0 });
});
test('no ticket code: the order is rolled back; anon cannot call it; rollback removes the function', { skip }, async () => {
  const db = await fresh();
  await db.exec('alter table public.event_orders alter column qr_token drop default');
  await assert.rejects(claim(db, A, `'free', 10`), /no ticket code/); assert.deepEqual(await sold(db), { qty_sold: 0, n: 0 });
  await db.exec('set role anon'); await assert.rejects(db.query(`select public.kil_claim_free_ticket('free', 10)`), /permission denied/); await db.exec('reset role');
  await db.exec(rd('20270102140000_free_ticket_claim.rollback.sql')); await assert.rejects(claim(db, A, `'free', 10`), /does not exist/);
});
