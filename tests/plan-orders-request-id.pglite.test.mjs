// db/drafts/2026-12-25-plan-orders-request-id.sql (+ rollback) run for real in PGlite on top of the Dec-14 plan_orders + plan_invoices drafts. Synthetic only.
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/plan-orders-request-id.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'db', 'drafts', f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const UP = rd('2026-12-25-plan-orders-request-id.sql'), DOWN = rd('2026-12-25-plan-orders-request-id.rollback.sql');
const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b', ADM = '00000000-0000-0000-0000-0000000000ad';
const RA = 'req_aaaaaaaaaaaaaaaa', RB = 'req_bbbbbbbbbbbbbbbb';

async function fresh(applyUp = true) {
  const d = new PGlite();
  await d.exec(`create role anon; create role authenticated; create role svc_role bypassrls; create schema auth;
    grant usage on schema auth, public to anon, authenticated, svc_role;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$; grant execute on function auth.uid() to anon, authenticated, svc_role;
    create table public.app_admins(user_id uuid); insert into public.app_admins values ('${ADM}');
    create function public.is_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
    create table public.profile_meta(slug text primary key, display_name text, status text default 'review');
    create table public.profile_owners(profile_slug text, owner_id uuid);`);
  await d.exec(rd('2026-12-14-plan-orders.sql')); await d.exec(rd('2026-12-14-plan-invoices.sql'));
  await d.exec('grant all on public.plan_orders to svc_role; grant usage on all sequences in schema public to svc_role;');
  if (applyUp) await d.exec(UP);
  return d;
}
const as = async (d, role, uid, sql) => { await d.exec(`select set_config('test.uid','${uid || ''}',false)`); await d.exec(`set role ${role}`); try { return await d.query(sql); } finally { await d.exec('reset role'); } };
const err = async (d, role, uid, sql) => { try { await as(d, role, uid, sql); return null; } catch (e) { return e; } };
const ins = (owner, rid, extra) => `insert into public.plan_orders (profile_slug, owner_id, item, cents, mode, client_request_id${extra ? ', status, stripe_invoice_id' : ''}) values ('p', '${owner}', 'logo-design', 4900, 'payment', ${rid ? `'${rid}'` : 'null'}${extra ? `, 'paid', '${extra}'` : ''})`;
const shape = async (d) => ({
  cols: (await d.query(`select column_name from information_schema.columns where table_schema='public' and table_name='plan_orders' order by 1`)).rows.map((r) => r.column_name),
  idx: (await d.query(`select indexname from pg_indexes where schemaname='public' and tablename='plan_orders' order by 1`)).rows.map((r) => r.indexname),
  con: (await d.query(`select conname from pg_constraint where conrelid='public.plan_orders'::regclass order by 1`)).rows.map((r) => r.conname),
});

test('owner A cannot read or insert B\'s rows by client_request_id', { skip }, async () => {
  const d = await fresh();
  await as(d, 'svc_role', '', ins(A, RA)); await as(d, 'svc_role', '', ins(B, RB));
  assert.equal((await as(d, 'authenticated', A, `select 1 from public.plan_orders where client_request_id='${RB}'`)).rows.length, 0, 'B\'s request id is invisible to A');
  assert.equal((await as(d, 'authenticated', A, `select 1 from public.plan_orders where client_request_id='${RA}'`)).rows.length, 1, 'A sees their own');
  assert.equal((await as(d, 'authenticated', A, `select count(*)::int n from public.plan_orders`)).rows[0].n, 1);
  assert.ok(await err(d, 'authenticated', A, ins(B, 'req_cccccccccccccccc')), 'A cannot insert a row for B');
  assert.ok(await err(d, 'authenticated', A, ins(A, 'req_dddddddddddddddd')), 'clients have no insert path at all (service role only)');
  assert.ok(await err(d, 'anon', '', `select 1 from public.plan_orders`), 'anon has no access');
  assert.equal((await as(d, 'authenticated', ADM, `select count(*)::int n from public.plan_orders`)).rows[0].n, 2, 'admin still reads all');
});
test('unique (owner_id, client_request_id): a duplicate is 23505, another owner may reuse the id, NULLs (webhook renewals, old rows) are unlimited', { skip }, async () => {
  const d = await fresh();
  await as(d, 'svc_role', '', ins(A, RA));
  assert.equal((await err(d, 'svc_role', '', ins(A, RA))).code, '23505');
  await as(d, 'svc_role', '', ins(B, RA));                                   // same id, different owner
  await as(d, 'svc_role', '', ins(A, null)); await as(d, 'svc_role', '', ins(A, null));
  await as(d, 'svc_role', '', ins(A, null, 'in_1')); await as(d, 'svc_role', '', ins(A, null, 'in_2'));   // renewal rows carry an invoice id and no request id
  assert.equal((await as(d, 'svc_role', '', `select count(*)::int n from public.plan_orders where client_request_id is null`)).rows[0].n, 4);
  for (const bad of ['short', 'has space 0123456789', 'x'.repeat(65), 'bad;drop0123456789']) assert.equal((await err(d, 'svc_role', '', ins(B, bad))).code, '23514', bad);
  await as(d, 'svc_role', '', ins(B, 'srv_' + 'a'.repeat(32)));             // the server-made legacy id form is valid
  assert.equal((await d.query(`select count(*)::int n from pg_indexes where indexname='plan_orders_owner_request_uq'`)).rows[0].n, 1);
});
test('rollback drops cleanly, keeps the Dec-14 rows, and returns exactly the Dec-14 shape (twice is safe)', { skip }, async () => {
  const base = await fresh(false), before = await shape(base);
  const d = await fresh(); await as(d, 'svc_role', '', ins(A, RA)); await as(d, 'svc_role', '', ins(A, null, 'in_9'));
  const up = await shape(d); assert.ok(up.cols.includes('client_request_id') && up.idx.includes('plan_orders_owner_request_uq') && up.con.includes('plan_orders_client_request_id_chk'));
  await d.exec(DOWN);
  assert.deepEqual(await shape(d), before);
  assert.equal((await d.query('select count(*)::int n from public.plan_orders')).rows[0].n, 2, 'rows survive');
  await d.exec(DOWN);                                                        // idempotent
  assert.deepEqual(await shape(d), before);
  await d.exec(UP); await d.exec(UP);                                         // and the draft re-applies cleanly, twice
  assert.deepEqual(await shape(d), up);
});
