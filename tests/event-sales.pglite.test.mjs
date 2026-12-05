// 20261205180000_event_sales (DRAFT), run for real in PGlite against a stand-in of keepitil-prod's order tables (shapes as read 2026-12-05). Nothing real is touched.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/event-sales.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIG = path.join(here, '..', 'supabase', 'migrations');
const rd = (f) => fs.readFileSync(path.join(MIG, f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const F = '20261205180000_event_sales';
const UP = rd(F + '.sql'), DOWN = rd(F + '.rollback.sql'), PRE = rd(F + '.PRECHECK.sql');
const U = { org: '11111111-1111-4111-8111-111111111111', other: '33333333-3333-4333-8333-333333333333' };

const STANDIN = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  create table public.app_users (id uuid primary key, handle text);
  create function public.kil_caller_handle() returns text language sql stable security definer set search_path to '' as $$ select a.handle from public.app_users a where a.id = auth.uid() limit 1; $$;
  create table public.events (id bigint generated always as identity primary key, slug text unique, title text, status text, owner_handle text, submitted_by uuid, tz text);
  create function public.kil_event_id_for_slug(p_slug text) returns bigint language sql stable security definer set search_path to '' as $$ select e.id from public.events e where e.slug = p_slug limit 1; $$;
  create function public.kil_row_owned(p_id bigint) returns boolean language sql stable security definer set search_path to '' as $$
    select coalesce((select e.submitted_by = auth.uid() or (e.submitted_by is null and e.owner_handle is not null and e.owner_handle = public.kil_caller_handle())
      from public.events e where e.id = p_id), false) and auth.uid() is not null; $$;
  create table public.ticket_tiers (id bigint generated always as identity primary key, event_id bigint, name text, price_cents int);
  create table public.event_orders (id bigint generated always as identity primary key, event_id bigint, tier_id bigint, buyer_email text, buyer_handle text, qty int,
    referral_code text, qr_token text, status text, amount_cents int, created_at timestamptz default now(), stripe_session_id text, stripe_payment_intent text,
    application_fee_cents int, organizer_acct text, checked_in_at timestamptz, refunded_at timestamptz, stripe_refund_id text, refund_cents int,
    constraint event_orders_status_check check (status = any (array['pending'::text, 'paid'::text, 'checked_in'::text, 'refunded'::text, 'cancelled'::text])));
  create table public.event_link_hits (id serial, event_slug text, kind text, created_at timestamptz default now());
  create table public.saved_events (user_id uuid, event_slug text, event_title text, created_at timestamptz default now());
  create table public.event_registrations (id serial, event_id bigint, event_slug text, buyer_email text, buyer_name text, created_at timestamptz default now());
  insert into public.app_users values ('${U.org}', 'org'), ('${U.other}', 'other');
  insert into public.events (slug, title, status, owner_handle, submitted_by, tz) values ('show', 'Show', 'published', 'org', '${U.org}', 'America/Los_Angeles'),
    ('empty', 'Empty', 'published', 'org', '${U.org}', null);
  insert into public.ticket_tiers (event_id, name, price_cents) values (1, 'GA', 2000), (1, 'VIP', 5000);
  -- checkout A (Dec 1, 23:30 LA = Dec 2 07:30Z): two tiers, ONE session fee of 425 copied onto both lines (as fulfill_ticket_order does)
  insert into public.event_orders (event_id, tier_id, buyer_email, buyer_handle, qty, status, amount_cents, created_at, stripe_session_id, application_fee_cents, checked_in_at) values
    (1, 1, 'a@example.test', 'ann', 2, 'paid', 4000, '2026-12-02T07:30:00Z', 'cs_A', 425, '2026-12-20T05:00:00Z'),
    (1, 2, 'a@example.test', 'ann', 1, 'paid', 5000, '2026-12-02T07:30:00Z', 'cs_A', 425, null),
  -- checkout B (Dec 3 LA): refunded in full; checkout C: checked_in status, partial refund recorded; D: pending and cancelled never count
    (1, 1, 'b@example.test', null, 1, 'refunded', 2000, '2026-12-03T20:00:00Z', 'cs_B', 150, null),
    (1, 1, 'c@example.test', 'cee', 3, 'checked_in', 6000, '2026-12-03T21:00:00Z', 'cs_C', 350, '2026-12-20T05:10:00Z'),
    (1, 1, 'd@example.test', null, 1, 'pending', 2000, '2026-12-04T10:00:00Z', 'cs_D', 150, null),
    (1, 1, 'e@example.test', null, 1, 'cancelled', 2000, '2026-12-04T11:00:00Z', 'cs_E', 150, null);
  update public.event_orders set refund_cents = 1000, refunded_at = null where stripe_session_id = 'cs_C';
  insert into public.event_link_hits (event_slug, kind) select 'show', 'view' from generate_series(1, 40);
  insert into public.event_link_hits (event_slug, kind) values ('show', 'click'), ('other', 'view');
  insert into public.saved_events (user_id, event_slug) values ('${U.other}', 'show'), ('${U.org}', 'show'), ('${U.org}', 'empty');
  insert into public.event_registrations (event_id, event_slug) values (1, 'show');
`;
async function fresh(applied = true) { const db = new PGlite(); await db.exec(STANDIN); if (applied) await db.exec(UP); return db; }
async function as(db, role, uid, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${uid || ''}', false);`);
  try { return await db.query(sql); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const sales = async (db, uid, slug, role = 'authenticated') => (await as(db, role, uid, `select public.kil_event_sales('${slug}') j`)).rows[0].j;

test('PRECHECK is read-only and all true on the stand-in; the migration refuses a second run', { skip }, async () => {
  const db = await fresh(false);
  assert.doesNotMatch(PRE.replace(/^\s*--.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''"), /\b(insert|update|delete|create|drop|alter|grant|revoke|truncate)\b/i);
  assert.deepEqual((await db.query(PRE)).rows.filter((r) => r.match !== true), []);
  await db.exec(UP);
  await assert.rejects(db.exec(UP), /already applied/);
});

test('money: gross is face value of sold lines, refunds come off for net, the buyer fee is counted once per checkout and not taken from net', { skip }, async () => {
  const db = await fresh();
  const s = await sales(db, U.org, 'show');
  assert.equal(s.gross_cents, 4000 + 5000 + 2000 + 6000);
  assert.equal(s.refunds_cents, 2000 + 1000);
  assert.equal(s.net_cents, 17000 - 3000);
  assert.equal(s.buyer_fees_cents, 425 + 150 + 350, 'cs_A fee once, not twice');
  assert.deepEqual([s.orders, s.tickets, s.checked_in, s.refunded_orders], [3, 6, 5, 1]);
});

test('sales graph: per day in the EVENT zone (23:30 LA on Dec 1 is Dec 1, not Dec 2 UTC); pending and cancelled never count', { skip }, async () => {
  const db = await fresh();
  const s = await sales(db, U.org, 'show');
  assert.equal(s.tz, 'America/Los_Angeles');
  assert.deepEqual(s.by_day, [{ day: '2026-12-01', tickets: 3, cents: 9000 }, { day: '2026-12-03', tickets: 4, cents: 8000 }]);
  assert.ok(!s.orders_list.some((o) => o.status === 'pending' || o.status === 'cancelled'));
});

test('funnel and orders: views, saves, orders, RSVPs for THIS slug; the orders list is newest first with refund and check-in per line', { skip }, async () => {
  const db = await fresh();
  const s = await sales(db, U.org, 'show');
  assert.deepEqual(s.funnel, { views: 40, saves: 2, orders: 3, rsvps: 1 });
  assert.deepEqual(s.orders_list.map((o) => [o.email, o.tier, o.qty, o.amount_cents, o.status, o.checked_in, o.refunded_cents]), [
    ['c@example.test', 'GA', 3, 6000, 'checked_in', true, 1000],
    ['b@example.test', 'GA', 1, 2000, 'refunded', false, 2000],
    ['a@example.test', 'VIP', 1, 5000, 'paid', false, 0],
    ['a@example.test', 'GA', 2, 4000, 'paid', true, 0]]);
  const empty = await sales(db, U.org, 'empty');
  assert.equal(empty.tz, 'America/Los_Angeles', 'no zone stored = Los Angeles');
  assert.deepEqual([empty.gross_cents, empty.net_cents, empty.orders, empty.by_day, empty.orders_list, empty.funnel.saves], [0, 0, 0, [], [], 1]);
});

test('owner only: another account and a bad slug are refused; anon cannot call it at all', { skip }, async () => {
  const db = await fresh();
  assert.deepEqual(await sales(db, U.other, 'show'), { error: 'forbidden' });
  assert.deepEqual(await sales(db, U.org, 'nope'), { error: 'forbidden' });
  assert.deepEqual(await sales(db, U.org, 'Bad Slug'), { error: 'bad_slug' });
  await assert.rejects(sales(db, '', 'show', 'anon'), /permission denied/);
});

test('rollback drops the function and nothing else; the migration re-applies', { skip }, async () => {
  const db = await fresh();
  await db.exec(DOWN);
  assert.equal((await db.query(`select count(*)::int n from pg_proc where proname = 'kil_event_sales'`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from public.event_orders`)).rows[0].n, 6);
  await db.exec(UP);
  assert.equal((await sales(db, U.org, 'show')).net_cents, 14000);
});

test('NEGATIVE CONTROL: a plain sum of application_fee_cents double-counts the two-tier checkout (why the RPC dedupes per session)', { skip }, async () => {
  const db = await fresh(false);
  const naive = (await db.query(`select sum(application_fee_cents)::int n from public.event_orders where status in ('paid','checked_in','refunded')`)).rows[0].n;
  assert.equal(naive, 425 * 2 + 150 + 350);
  assert.notEqual(naive, 425 + 150 + 350);
});
