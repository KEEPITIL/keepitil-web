// 20261218100000_admin_signups (DRAFT), run for real in PGlite against a stand-in of the tables it reads (names and columns as read on keepitil-prod 2026-12-18,
// read-only). Nothing real is touched.   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/admin-signups.pglite.test.mjs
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

const F = '20261218100000_admin_signups';
const UP = rd(F + '.sql'), DOWN = rd(F + '.rollback.sql');
const U = { adm: '44444444-4444-4444-8444-444444444444', a: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', b: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', c: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  d: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', e: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', f: 'ffffffff-ffff-4fff-8fff-ffffffffffff', old: '99999999-9999-4999-8999-999999999999' };

const STANDIN = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table auth.users (id uuid primary key, email varchar, created_at timestamptz default now(), email_confirmed_at timestamptz, last_sign_in_at timestamptz);
  grant usage on schema public to anon, authenticated; grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  create table public.app_admins (user_id uuid primary key, handle text, added_at timestamptz default now());
  create function public.is_admin() returns boolean language sql stable security definer set search_path to 'public' as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
  create function public.kil_err(p_code text, p_message text) returns jsonb language sql immutable set search_path to '' as $$ select jsonb_build_object('error', p_code, 'message', p_message); $$;
  create table public.app_users (id uuid primary key, handle text, display_name text);
  create table public.signup_consent_audit (user_id uuid, source text, recorded_at timestamptz default now());
  create table public.profile_owners (profile_slug text, owner_id uuid, created_at timestamptz default now());
  create table public.profile_meta (slug text primary key, account_type text, plan_tier text default 'free', plan_paid_until timestamptz);
  create table public.events (id bigint generated always as identity primary key, slug text, status text, owner_handle text, submitted_by uuid, listing_review text, created_at timestamptz default now());
  create table public.plan_orders (id bigint generated always as identity primary key, profile_slug text, owner_id uuid, item text, cents int, status text, created_at timestamptz default now());
  insert into public.app_admins values ('${U.adm}', 'boss');
  -- a: signed up only. b: confirmed. c: has a profile. d: draft event. e: published event waiting for review. f: published + listed, then a paid plan. old: 400 days ago.
  insert into auth.users (id, email, created_at, email_confirmed_at) values
    ('${U.a}', 'a@x.com', now() - interval '1 day', null), ('${U.b}', 'b@x.com', now() - interval '2 days', now() - interval '2 days'),
    ('${U.c}', 'c@x.com', now() - interval '3 days', now()), ('${U.d}', 'd@x.com', now() - interval '4 days', now()), ('${U.e}', 'e@x.com', now() - interval '5 days', now()),
    ('${U.f}', 'f@x.com', now() - interval '6 days', now()), ('${U.old}', 'old@x.com', now() - interval '400 days', now());
  insert into public.app_users values ('${U.c}', 'cee', 'Cee');
  insert into public.signup_consent_audit (user_id, source) values ('${U.a}', 'auth.users insert');
  insert into public.profile_owners (profile_slug, owner_id) values ('cee', '${U.c}'), ('dee', '${U.d}'), ('eee', '${U.e}'), ('eff', '${U.f}');
  insert into public.profile_meta (slug, account_type) values ('cee', 'subscriber_profile'), ('dee', 'subscriber_profile'), ('eee', 'subscriber_profile'), ('eff', 'subscriber_profile');
  insert into public.events (slug, status, owner_handle, submitted_by, listing_review) values
    ('d1', 'draft', 'dee', '${U.d}', null), ('e1', 'published', 'eee', '${U.e}', 'pending'), ('f1', 'published', 'eff', '${U.f}', 'approved');
  insert into public.plan_orders (profile_slug, owner_id, item, cents, status) values ('eff', '${U.f}', 'general_monthly', 1000, 'paid'), ('eee', '${U.e}', 'general_monthly', 1000, 'pending');
`;
async function fresh() { const db = new PGlite(); await db.exec(STANDIN); await db.exec(UP); return db; }
const sub = (db, uid) => db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`);
async function call(db, role, uid, sql, params) {
  await db.exec(`set role ${role}`); await sub(db, uid);
  try { return (await db.query(sql, params || [])).rows[0].j; } finally { await db.exec('reset role'); await sub(db, ''); }
}
const stages = (j) => Object.fromEntries(j.rows.map((r) => [r.email, r.stage]));

test('non-admins (signed in or anon) get not_admin; anon cannot even execute it', { skip }, async () => {
  const db = await fresh();
  assert.equal((await call(db, 'authenticated', U.a, 'select public.kil_admin_signups() j')).error, 'not_admin');
  await assert.rejects(call(db, 'anon', '', 'select public.kil_admin_signups() j'), /permission denied/);
});

test('admin: every account lands on the furthest step it reached; the 400-day account is outside the 30-day window', { skip }, async () => {
  const db = await fresh();
  const j = await call(db, 'authenticated', U.adm, 'select public.kil_admin_signups(30) j');
  assert.deepEqual(stages(j), { 'a@x.com': 'signed_up', 'b@x.com': 'confirmed', 'c@x.com': 'profile', 'd@x.com': 'event', 'e@x.com': 'in_review', 'f@x.com': 'paid' });
  assert.deepEqual(j.counts, { signed_up: 1, confirmed: 1, profile: 1, event: 1, in_review: 1, paid: 1 });
  const f = j.rows.find((r) => r.email === 'f@x.com');
  assert.equal(f.events_published, 1); assert.equal(f.paid_orders, 1); assert.equal(f.plan_item, 'general_monthly'); assert.ok(f.plan_changed_at);
  const e = j.rows.find((r) => r.email === 'e@x.com');
  assert.equal(e.events_in_review, 1); assert.equal(e.paid_orders, 0, 'a pending order is not a plan change');
  const c = j.rows.find((r) => r.email === 'c@x.com');
  assert.equal(c.handle, 'cee'); assert.equal(c.profile_slug, 'cee'); assert.equal(c.plan_tier, 'free');
  assert.equal(j.rows.find((r) => r.email === 'a@x.com').signup_source, 'auth.users insert');
  const wide = await call(db, 'authenticated', U.adm, 'select public.kil_admin_signups(1000) j');
  assert.equal(wide.rows.length, 7); assert.equal(stages(wide)['old@x.com'], 'confirmed');
});

test('stage filter, newest first, limit, bad stage; a published but still-pending event is in_review, a tier set by an admin counts as paid', { skip }, async () => {
  const db = await fresh();
  const only = await call(db, 'authenticated', U.adm, `select public.kil_admin_signups(30, 'event') j`);
  assert.deepEqual(only.rows.map((r) => r.email), ['d@x.com']);
  const lim = await call(db, 'authenticated', U.adm, 'select public.kil_admin_signups(30, null, 2) j');
  assert.deepEqual(lim.rows.map((r) => r.email), ['a@x.com', 'b@x.com']);
  assert.equal((await call(db, 'authenticated', U.adm, `select public.kil_admin_signups(30, 'nope') j`)).error, 'bad_stage');
  await db.exec(`update public.profile_meta set plan_tier = 'general' where slug = 'cee'`);
  assert.equal(stages(await call(db, 'authenticated', U.adm, 'select public.kil_admin_signups(30) j'))['c@x.com'], 'paid');
});

test('the function writes nothing, and the rollback removes exactly it (and a second run of the migration is refused)', { skip }, async () => {
  const db = await fresh();
  const snap = async () => JSON.stringify([(await db.query('select count(*)::int n from public.events')).rows, (await db.query('select count(*)::int n from public.plan_orders')).rows, (await db.query('select count(*)::int n from public.profile_meta')).rows]);
  const before = await snap(); await call(db, 'authenticated', U.adm, 'select public.kil_admin_signups(30) j'); assert.equal(await snap(), before);
  await assert.rejects(db.exec(UP), /already applied/); await db.exec('rollback');
  await db.exec(DOWN);
  assert.equal((await db.query(`select to_regprocedure('public.kil_admin_signups(integer,text,integer)') is null as gone`)).rows[0].gone, true);
});
