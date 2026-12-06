// 20261205200000_event_reports (DRAFT), run for real in PGlite against a stand-in of keepitil-prod's helpers (shapes as read 2026-12-05). Nothing real is touched.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/event-reports.pglite.test.mjs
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
const F = '20261205200000_event_reports';
const UP = rd(F + '.sql'), DOWN = rd(F + '.rollback.sql'), PRE = rd(F + '.PRECHECK.sql');
const U = { amy: '11111111-1111-4111-8111-111111111111', ben: '22222222-2222-4222-8222-222222222222', admin: '99999999-9999-4999-8999-999999999999' };

// is_admin() and kil_err() are prod's bodies verbatim (PRECHECK pins is_admin's md5 940c7f70c6924471f7376d36cd24c90b on prod).
const STANDIN = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  create table public.app_users (id uuid primary key, handle text);
  create table public.app_admins (user_id uuid primary key);
  create function public.is_admin() returns boolean language sql stable security definer set search_path to '' as $function$
  select exists(select 1 from public.app_admins a where a.user_id = auth.uid());
$function$;
  create function public.kil_err(p_code text, p_message text) returns jsonb language sql immutable set search_path to '' as $function$
  select jsonb_build_object('error', p_code, 'message', p_message);
$function$;
  create function public.kil_caller_handle() returns text language sql stable security definer set search_path to '' as $$ select a.handle from public.app_users a where a.id = auth.uid() limit 1; $$;
  create table public.events (id bigint generated always as identity primary key, slug text not null unique, title text not null, status text not null, owner_handle text);
  insert into auth.users values ('${U.amy}'), ('${U.ben}'), ('${U.admin}');
  insert into public.app_users values ('${U.amy}', 'amy'), ('${U.ben}', 'ben'), ('${U.admin}', 'boss');
  insert into public.app_admins values ('${U.admin}');
  insert into public.events (slug, title, status, owner_handle) values ('show', 'Show', 'published', 'host'), ('secret', 'Secret', 'draft', 'host');
  insert into public.events (slug, title, status, owner_handle) select 'e' || g, 'E' || g, 'published', 'host' from generate_series(1, 12) g;
`;
async function fresh(applied = true) { const db = new PGlite(); await db.exec(STANDIN); if (applied) await db.exec(UP); return db; }
async function as(db, role, uid, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${uid || ''}', false);`);
  try { return await db.query(sql); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const report = async (db, uid, slug, reason, detail = null, role = 'authenticated') =>
  (await as(db, role, uid, `select public.kil_report_event(${q(slug)}, ${reason == null ? 'null' : q(reason)}, ${detail == null ? 'null' : q(detail)}) j`)).rows[0].j;
const queue = async (db, uid, status = 'open') => (await as(db, 'authenticated', uid, `select public.kil_admin_event_reports(${q(status)}) j`)).rows[0].j;
const handle = async (db, uid, id, status) => (await as(db, 'authenticated', uid, `select public.kil_admin_handle_event_report(${id}, ${q(status)}) j`)).rows[0].j;

test('PRECHECK is read-only and all true on the stand-in; the migration refuses a second run', { skip }, async () => {
  const db = await fresh(false);
  assert.doesNotMatch(PRE.replace(/^\s*--.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''"), /\b(insert|update|delete|create|drop|alter|grant|revoke|truncate)\b/i);
  assert.deepEqual((await db.query(PRE)).rows.filter((r) => r.match !== true), []);
  await db.exec(UP);
  await assert.rejects(db.exec(UP), /already applied/);
});

test('a signed-in member reports a published event; a second report from the same member updates the first', { skip }, async () => {
  const db = await fresh();
  assert.deepEqual(await report(db, U.amy, 'show', 'wrong_details', '  Wrong venue  '), { ok: true });
  assert.deepEqual(await report(db, U.amy, 'show', 'fake_or_scam'), { ok: true });
  const rows = (await db.query('select reason, detail, status from public.event_reports')).rows;
  assert.deepEqual(rows, [{ reason: 'fake_or_scam', detail: null, status: 'open' }]);
});

test('refusals: signed out, anon role, unknown or unpublished event, bad reason, "other" without details, over-long details', { skip }, async () => {
  const db = await fresh();
  assert.equal((await report(db, '', 'show', 'offensive')).error, 'not_authenticated');
  await assert.rejects(report(db, '', 'show', 'offensive', null, 'anon'), /permission denied/);
  assert.equal((await report(db, U.amy, 'nope', 'offensive')).error, 'not_found');
  assert.equal((await report(db, U.amy, 'secret', 'offensive')).error, 'not_found', 'a draft is not reportable (and its existence is not revealed)');
  assert.equal((await report(db, U.amy, 'Bad Slug', 'offensive')).error, 'bad_slug');
  assert.equal((await report(db, U.amy, 'show', 'spam')).error, 'bad_reason');
  assert.equal((await report(db, U.amy, 'show', null)).error, 'bad_reason');
  assert.equal((await report(db, U.amy, 'show', 'other', '   ')).error, 'detail_required');
  assert.equal((await report(db, U.amy, 'show', 'other', 'x'.repeat(1001))).error, 'too_long');
  assert.equal((await db.query('select count(*)::int n from public.event_reports')).rows[0].n, 0);
});

test('rate limit: 10 events a day per member; updating a report you already sent still works', { skip }, async () => {
  const db = await fresh();
  for (let i = 1; i <= 10; i++) assert.deepEqual(await report(db, U.ben, 'e' + i, 'offensive'), { ok: true });
  assert.equal((await report(db, U.ben, 'e11', 'offensive')).error, 'report_limit');
  assert.deepEqual(await report(db, U.ben, 'e3', 'wrong_details'), { ok: true });
  assert.deepEqual(await report(db, U.amy, 'e11', 'offensive'), { ok: true }, 'another member is not limited by Ben');
});

test('nobody reads or writes the table directly; members cannot see the queue; admins list and close reports', { skip }, async () => {
  const db = await fresh();
  await report(db, U.amy, 'show', 'wrong_details', 'Venue moved');
  await report(db, U.ben, 'show', 'fake_or_scam');
  await assert.rejects(as(db, 'authenticated', U.amy, 'select * from public.event_reports'), /permission denied/);
  await assert.rejects(as(db, 'anon', '', 'select * from public.event_reports'), /permission denied/);
  await assert.rejects(as(db, 'authenticated', U.amy, `insert into public.event_reports (event_id, reporter_id, reason) values (1, '${U.amy}', 'other')`), /permission denied/);
  assert.equal((await queue(db, U.amy)).error, 'forbidden');
  assert.equal((await handle(db, U.amy, 1, 'dismissed')).error, 'forbidden');
  const open = await queue(db, U.admin);
  assert.equal(open.length, 2);
  assert.deepEqual(open.map((r) => [r.slug, r.reporter, r.reason, r.reports_for_event]).sort(), [['show', 'amy', 'wrong_details', 2], ['show', 'ben', 'fake_or_scam', 2]]);
  const id = open.find((r) => r.reporter === 'amy').id;
  assert.deepEqual(await handle(db, U.admin, id, 'actioned'), { ok: true });
  assert.equal((await queue(db, U.admin)).length, 1);
  assert.equal((await queue(db, U.admin, 'actioned'))[0].reports_for_event, 1);
  assert.equal((await handle(db, U.admin, 999, 'dismissed')).error, 'not_found');
  assert.equal((await handle(db, U.admin, id, 'deleted')).error, 'bad_status');
  await report(db, U.amy, 'show', 'offensive');
  assert.equal((await queue(db, U.admin)).length, 2, 'a fresh report from the same member reopens it');
});

test('rollback removes the table and the three functions, nothing else; the migration re-applies', { skip }, async () => {
  const db = await fresh();
  await report(db, U.amy, 'show', 'offensive');
  await db.exec(DOWN);
  assert.equal((await db.query(`select to_regclass('public.event_reports') is null gone`)).rows[0].gone, true);
  assert.equal((await db.query(`select count(*)::int n from pg_proc where proname in ('kil_report_event','kil_admin_event_reports','kil_admin_handle_event_report')`)).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int n from public.events')).rows[0].n, 14);
  await db.exec(UP);
  assert.deepEqual(await report(db, U.amy, 'show', 'offensive'), { ok: true });
});

test('NEGATIVE CONTROL: without the revoke, Supabase default privileges would let anon run the report function and read the table', { skip }, async () => {
  const loose = UP.replace(/revoke all on table public\.event_reports from public, anon, authenticated;/, '')
    .replace(/revoke all on function public\.kil_report_event\(text, text, text\) from anon;/, '')
    .replace(/^do \$\$[\s\S]*?end \$\$;/m, '');
  assert.notEqual(loose, UP);
  const db2 = new PGlite(); await db2.exec(STANDIN); await db2.exec(loose);
  assert.equal((await report(db2, '', 'show', 'offensive', null, 'anon')).error, 'not_authenticated', 'anon reached the function');
  assert.equal((await as(db2, 'anon', '', 'select count(*)::int n from public.event_reports')).rows[0].n, 0, 'anon could read the table (RLS hid the rows, but the grant was there)');
});
