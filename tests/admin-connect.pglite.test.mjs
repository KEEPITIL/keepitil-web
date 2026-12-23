// ADMIN_CONNECT_profiles.DRAFT.sql (+ rollback) run for real in PGlite against a stand-in of public.profile_meta and public.venues (columns/checks as read on keepitil-prod 2026-12-22, read-only).
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/admin-connect.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'docs', 'proposed', f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const UP = rd('ADMIN_CONNECT_profiles.DRAFT.sql'), DOWN = rd('ADMIN_CONNECT_profiles.DRAFT.rollback.sql');
const ADM = '44444444-4444-4444-8444-444444444444', USR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const STANDIN = `
  create role anon nologin; create role authenticated nologin; create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public to anon, authenticated; grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  create table public.app_admins (user_id uuid primary key);
  create function public.is_admin() returns boolean language sql stable security definer set search_path to 'public' as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
  insert into public.app_admins values ('${ADM}');
  create table public.profile_meta (slug text primary key, display_name text, handle text, location text, bio text, tagline text, about text, avatar_url text, account_type text, entity_category text, status text,
    plan_tier text not null default 'free', plan_paid_until timestamptz, updated_at timestamptz not null default now(),
    constraint profile_meta_account_type_check check (account_type is null or account_type = any (array['editorial_artist','editorial_venue','editorial_organizer','editorial_brand','subscriber_profile'])));
  create table public.venues (slug text primary key, name text not null, tagline text, city text, address text, about text, booking_note text, owner_handle text, created_at timestamptz not null default now(),
    status text not null check (status in ('published','draft')));
  insert into public.profile_meta (slug, display_name, handle, location, account_type, entity_category, status, plan_tier) values
    ('nick-doe', 'Nick Doe', 'nick', 'LA', 'editorial_artist', 'artist', 'published', 'general'), ('brandy', 'Brandy', 'brandy', 'SF', 'editorial_brand', null, 'review', 'free'),
    ('sub1', 'Sub One', 'sub1', null, 'subscriber_profile', 'venue', 'published', 'free');
  insert into public.venues (slug, name, city, status) values ('the-room', 'The Room', 'Long Beach', 'published'), ('old-hall', 'Old Hall', 'Oakland', 'draft');
`;
async function fresh() { const db = new PGlite(); await db.exec(STANDIN); await db.exec(UP); return db; }
async function call(db, role, uid, sql) {
  await db.exec(`set role ${role}`); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`);
  try { return (await db.query(sql)).rows[0].j; } finally { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '', false)`); }
}
const A = (db, sql) => call(db, 'authenticated', ADM, sql);
const q1 = async (db, sql) => (await db.query(sql)).rows;

test('non-admins get forbidden from every function; anon cannot execute', { skip }, async () => {
  const db = await fresh();
  for (const sql of ["select public.admin_list_profiles() j", "select public.admin_set_profile_status('nick-doe','hidden') j", `select public.admin_edit_profile('nick-doe', '{"tagline":"x"}') j`,
    "select public.admin_list_venues() j", "select public.admin_set_venue_status('the-room','draft') j", `select public.admin_edit_venue('the-room', '{"city":"x"}') j`]) {
    assert.equal((await call(db, 'authenticated', USR, sql)).error, 'forbidden', sql);
    await assert.rejects(() => call(db, 'anon', null, sql), /permission denied/, sql);
  }
  assert.equal((await q1(db, 'select count(*)::int n from public.admin_connect_audit'))[0].n, 0);
});

test('list: filters by category/status, counts, search', { skip }, async () => {
  const db = await fresh();
  const all = await A(db, 'select public.admin_list_profiles() j');
  assert.equal(all.rows.length, 3); assert.deepEqual([all.counts.all, all.counts.artists, all.counts.brands, all.counts.venues, all.counts.review, all.counts.hidden], [3, 1, 1, 1, 1, 0]);
  assert.deepEqual((await A(db, "select public.admin_list_profiles('brands') j")).rows.map((r) => r.slug), ['brandy']);
  assert.deepEqual((await A(db, "select public.admin_list_profiles('venues') j")).rows.map((r) => r.slug), ['sub1']);
  assert.deepEqual((await A(db, "select public.admin_list_profiles('review') j")).rows.map((r) => r.slug), ['brandy']);
  assert.deepEqual((await A(db, "select public.admin_list_profiles('all','nick') j")).rows.map((r) => r.slug), ['nick-doe']);
  assert.equal((await A(db, "select public.admin_list_profiles('bogus') j")).error, 'bad filter');
  assert.deepEqual((await A(db, "select public.admin_list_venues('draft') j")).rows.map((r) => r.slug), ['old-hall']);
});

test('status: hide, show, publish from review; no-ops and bad input refused; audited; rows never removed', { skip }, async () => {
  const db = await fresh();
  assert.equal((await A(db, "select public.admin_set_profile_status('nick-doe','hidden','spam') j")).ok, true);
  assert.equal((await q1(db, "select status s from public.profile_meta where slug='nick-doe'"))[0].s, 'hidden');
  assert.equal((await A(db, "select public.admin_set_profile_status('nick-doe','hidden') j")).error, 'already hidden');
  assert.equal((await A(db, "select public.admin_set_profile_status('nick-doe','published') j")).ok, true);
  assert.equal((await A(db, "select public.admin_set_profile_status('brandy','published') j")).ok, true);
  assert.equal((await A(db, "select public.admin_set_profile_status('nope','hidden') j")).error, 'no such profile');
  assert.equal((await A(db, "select public.admin_set_profile_status('nick-doe','deleted') j")).error, 'bad input');
  assert.equal((await A(db, "select public.admin_set_venue_status('the-room','draft') j")).ok, true);
  assert.equal((await A(db, "select public.admin_set_venue_status('the-room','draft') j")).error, 'already draft');
  assert.equal((await A(db, "select public.admin_set_venue_status('the-room','hidden') j")).error, 'bad input');
  assert.deepEqual((await q1(db, 'select kind, action from public.admin_connect_audit order by id')).map((r) => r.kind + ':' + r.action), ['profile:status', 'profile:status', 'profile:status', 'venue:status']);
  assert.equal((await q1(db, 'select count(*)::int n from public.profile_meta'))[0].n, 3);
  assert.equal((await q1(db, 'select count(*)::int n from public.venues'))[0].n, 2);
});

test('edit: whitelist only, category checked, before/after audited, plan/account_type/owner never touched', { skip }, async () => {
  const db = await fresh();
  const r = await A(db, `select public.admin_edit_profile('nick-doe', '{"display_name":"Nick D.","tagline":"House DJ","entity_category":"brand","location":null}', 'fix') j`);
  assert.equal(r.ok, true);
  const p = (await q1(db, "select * from public.profile_meta where slug='nick-doe'"))[0];
  assert.deepEqual([p.display_name, p.tagline, p.entity_category, p.location, p.account_type, p.plan_tier], ['Nick D.', 'House DJ', 'brand', null, 'editorial_artist', 'general']);
  const au = (await q1(db, "select before, after from public.admin_connect_audit where action='edit'"))[0];
  assert.equal(au.before.display_name, 'Nick Doe'); assert.equal(au.before.location, 'LA'); assert.equal(au.after.display_name, 'Nick D.');
  for (const [f, e] of [['{"plan_tier":"general"}', /field not editable/], ['{"account_type":"editorial_brand"}', /field not editable/], ['{"entity_category":"cannabis"}', /bad category/], ['{"display_name":"  "}', /name required/], ['{"tagline":5}', /bad value/], ['{}', /bad input/]])
    assert.match((await A(db, `select public.admin_edit_profile('nick-doe', '${f}') j`)).error, e, f);
  assert.match((await A(db, `select public.admin_edit_profile('nick-doe', '{"tagline":"${'x'.repeat(201)}"}') j`)).error, /too long/);
  assert.equal((await A(db, `select public.admin_edit_profile('zzz', '{"tagline":"x"}') j`)).error, 'no such profile');
  assert.equal((await A(db, `select public.admin_edit_venue('the-room', '{"name":"The Room 2","booking_note":"call us"}') j`)).ok, true);
  assert.equal((await A(db, `select public.admin_edit_venue('the-room', '{"owner_handle":"x"}') j`)).error, 'field not editable: owner_handle');
  assert.deepEqual((await q1(db, "select name, booking_note, owner_handle from public.venues where slug='the-room'"))[0], { name: 'The Room 2', booking_note: 'call us', owner_handle: null });
});

test('rollback drops only what the draft created', { skip }, async () => {
  const db = await fresh(); await A(db, "select public.admin_set_profile_status('nick-doe','hidden') j"); await db.exec(DOWN);
  assert.deepEqual(await q1(db, "select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (proname like 'admin_%profile%' or proname like 'admin_%venue%')"), []);
  assert.equal((await q1(db, "select to_regclass('public.admin_connect_audit') t"))[0].t, null);
  assert.equal((await q1(db, 'select count(*)::int n from public.profile_meta'))[0].n, 3);
});

test('static guard: every function checks is_admin; no delete; anon revoked', () => {
  const fns = UP.split(/create or replace function /i).slice(1); assert.equal(fns.length, 6);
  for (const f of fns) assert.match(f, /if not public\.is_admin\(\)/, f.slice(0, 40));
  assert.doesNotMatch(UP, /delete\s+from|drop\s+table/i); assert.match(UP, /revoke all on function[\s\S]*from public, anon;/);
});
