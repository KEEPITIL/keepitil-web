// ADMIN_CULTURE_videos.DRAFT.sql (+ its rollback), run for real in PGlite against a stand-in of public.videos, videos_playable_prestate, video_playable_flags (columns as read on keepitil-prod 2026-12-22, read-only).
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/admin-culture.pglite.test.mjs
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
const UP = rd('ADMIN_CULTURE_videos.DRAFT.sql'), DOWN = rd('ADMIN_CULTURE_videos.DRAFT.rollback.sql');
const ADM = '44444444-4444-4444-8444-444444444444', USR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ID = { live: '10000000-0000-4000-8000-000000000001', short: '10000000-0000-4000-8000-000000000002', rev: '10000000-0000-4000-8000-000000000003', del: '10000000-0000-4000-8000-000000000004' };

const STANDIN = `
  create role anon nologin; create role authenticated nologin; create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public to anon, authenticated; grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  create table public.app_admins (user_id uuid primary key);
  create function public.is_admin() returns boolean language sql stable security definer set search_path to 'public' as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
  insert into public.app_admins values ('${ADM}');
  create table public.videos (id uuid primary key, external_id text not null, title text, creator_name text, is_short boolean not null default false, review_status text not null default 'approved',
    embed_status text not null default 'active', health_checked_at timestamptz, published_at timestamptz, metadata jsonb not null default '{}', created_at timestamptz not null default now(), updated_at timestamptz not null default now());
  create table public.videos_playable_prestate (id uuid primary key, external_id text not null, embed_status text not null, health_checked_at timestamptz, metadata jsonb, updated_at timestamptz, reason text not null default '', hidden_at timestamptz not null default now());
  insert into public.videos (id, external_id, title, creator_name, is_short, review_status, embed_status, metadata) values
    ('${ID.live}', 'aaaaaaaaaaa', 'Live video', 'RA', false, 'approved', 'active', '{"k":1}'),
    ('${ID.short}', 'bbbbbbbbbbb', 'A short', 'Anjuna', true, 'approved', 'active', '{}'),
    ('${ID.rev}', 'ccccccccccc', 'In review', 'X', false, 'review', 'active', '{}'),
    ('${ID.del}', 'ddddddddddd', 'Deleted one', 'X', false, 'approved', 'deleted', '{}');
`;
const FLAGS = `create table public.video_playable_flags (external_id text primary key, code int not null, reports int not null default 1, first_flagged_at timestamptz not null default now(), last_flagged_at timestamptz not null default now());`;
async function fresh(withFlags) { const db = new PGlite(); await db.exec(STANDIN); if (withFlags) await db.exec(FLAGS); await db.exec(UP); return db; }
async function call(db, role, uid, sql, params) {
  await db.exec(`set role ${role}`); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`);
  try { return (await db.query(sql, params || [])).rows[0].j; } finally { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '', false)`); }
}
const q1 = async (db, sql) => (await db.query(sql)).rows;

test('non-admins get forbidden from every function; anon cannot execute', { skip }, async () => {
  const db = await fresh(false);
  for (const sql of ["select public.admin_list_videos() j", `select public.admin_set_video_state('${ID.live}', 'hide') j`, `select public.admin_restore_video('${ID.live}') j`, "select public.admin_dismiss_video_flag('aaaaaaaaaaa') j", "select public.admin_video_audit_list() j"]) {
    assert.equal((await call(db, 'authenticated', USR, sql)).error, 'forbidden', sql);
    await assert.rejects(() => call(db, 'anon', null, sql), /permission denied/, sql);
  }
  assert.equal((await q1(db, 'select count(*)::int n from public.admin_video_audit'))[0].n, 0);
});

test('list: counts, filters, search; a deleted row never appears; works with no flags table', { skip }, async () => {
  const db = await fresh(false);
  const all = await call(db, 'authenticated', ADM, 'select public.admin_list_videos() j');
  assert.equal(all.ok, true); assert.equal(all.rows.length, 3); assert.deepEqual([all.counts.all, all.counts.videos, all.counts.shorts, all.counts.review], [3, 2, 1, 1]);
  assert.deepEqual((await call(db, 'authenticated', ADM, "select public.admin_list_videos('shorts') j")).rows.map((r) => r.title), ['A short']);
  assert.deepEqual((await call(db, 'authenticated', ADM, "select public.admin_list_videos('review') j")).rows.map((r) => r.title), ['In review']);
  assert.deepEqual((await call(db, 'authenticated', ADM, "select public.admin_list_videos('all', 'anju') j")).rows.map((r) => r.title), ['A short']);
  assert.equal((await call(db, 'authenticated', ADM, "select public.admin_list_videos('bogus') j")).error, 'bad filter');
});

test('hide saves the pre-state, unhide puts it live again, restore returns the saved row exactly; all audited', { skip }, async () => {
  const db = await fresh(false);
  const hide = await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.live}', 'hide', 'bad embed') j`);
  assert.equal(hide.ok, true); assert.equal(hide.state.embed_status, 'unavailable');
  let v = (await q1(db, `select embed_status, metadata from public.videos where id='${ID.live}'`))[0];
  assert.equal(v.embed_status, 'unavailable'); assert.equal(v.metadata.admin_hidden, 'bad embed'); assert.equal(v.metadata.k, 1);
  assert.equal((await q1(db, 'select count(*)::int n from public.videos_playable_prestate'))[0].n, 1);
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.live}', 'hide') j`)).error, 'not active');
  const rest = await call(db, 'authenticated', ADM, `select public.admin_restore_video('${ID.live}', 'oops') j`);
  assert.equal(rest.ok, true);
  v = (await q1(db, `select embed_status, metadata from public.videos where id='${ID.live}'`))[0];
  assert.equal(v.embed_status, 'active'); assert.deepEqual(v.metadata, { k: 1 });
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_restore_video('${ID.live}') j`)).error, 'no saved state');
  await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.live}', 'hide') j`);
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.live}', 'unhide') j`)).ok, true);
  assert.deepEqual((await q1(db, `select metadata m from public.videos where id='${ID.live}'`))[0].m, { k: 1 });
  const aud = await call(db, 'authenticated', ADM, 'select public.admin_video_audit_list() j');
  assert.deepEqual(aud.rows.map((r) => r.action).reverse(), ['hide', 'restore', 'hide', 'unhide']);
  assert.ok((await q1(db, 'select count(*)::int n from public.admin_video_audit where admin_user_id is not null'))[0].n === 4);
});

test('restore is conditional: if anything touched the row after the hide, it answers "changed since hide" and KEEPS the snapshot; unhidden rows too', { skip }, async () => {
  const db = await fresh(false);
  await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.live}', 'hide') j`);
  await db.exec(`update public.videos set updated_at = updated_at + interval '1 second', metadata = metadata || '{"later":1}' where id='${ID.live}'`);   // a re-check / ingest touched it
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_restore_video('${ID.live}') j`)).error, 'changed since hide');
  assert.equal((await q1(db, 'select count(*)::int n from public.videos_playable_prestate'))[0].n, 1, 'snapshot kept');
  assert.equal((await q1(db, `select metadata->>'later' l, embed_status e from public.videos where id='${ID.live}'`))[0].l, '1', 'the newer metadata was not overwritten');
  await db.exec(`update public.videos set updated_at = (select hidden_at from public.videos_playable_prestate where id='${ID.live}') where id='${ID.live}'`);
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_restore_video('${ID.live}') j`)).ok, true, 'back in the hide state: restore works');
  await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.short}', 'hide') j`);
  await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.short}', 'unhide') j`);
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_restore_video('${ID.short}') j`)).error, 'changed since hide', 'already unhidden: not restored over');
});

test('keyset paging: 51 videos = page of 50 + has_more, then the last one; no row twice or missed; same created_at ties are stable', { skip }, async () => {
  const db = await fresh(false);
  await db.exec(`delete from public.videos; insert into public.videos (id, external_id, title, created_at) select ('20000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'v' || lpad(g::text, 10, '0'), 'V' || g, '2026-12-01'::timestamptz + (g / 3) * interval '1 minute' from generate_series(1, 51) g`);
  const p1 = await call(db, 'authenticated', ADM, 'select public.admin_list_videos() j');
  assert.equal(p1.rows.length, 50); assert.equal(p1.has_more, true); assert.equal(p1.counts.all, 51);
  const last = p1.rows[49];
  const p2 = await call(db, 'authenticated', ADM, `select public.admin_list_videos('all', null, 50, '${last.created_at}', '${last.id}') j`);
  assert.equal(p2.rows.length, 1); assert.equal(p2.has_more, false);
  const ids = [...p1.rows, ...p2.rows].map((r) => r.id); assert.equal(new Set(ids).size, 51);
  const small = await call(db, 'authenticated', ADM, 'select public.admin_list_videos(\'all\', null, 10) j'); assert.equal(small.rows.length, 10); assert.equal(small.has_more, true);
});

test('approve / unapprove; refuses no-ops, bad input, a deleted or unknown row; the row count never shrinks', { skip }, async () => {
  const db = await fresh(false); const n0 = (await q1(db, 'select count(*)::int n from public.videos'))[0].n;
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.rev}', 'approve') j`)).ok, true);
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.rev}', 'approve') j`)).error, 'already approved');
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.rev}', 'unapprove') j`)).ok, true);
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.del}', 'hide') j`)).error, 'not found');
  assert.equal((await call(db, 'authenticated', ADM, "select public.admin_set_video_state('99999999-9999-4999-8999-999999999999', 'hide') j")).error, 'not found');
  assert.equal((await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.live}', 'delete') j`)).error, 'bad input');
  assert.equal((await q1(db, 'select count(*)::int n from public.videos'))[0].n, n0);
});

test('player-flag queue: flagged filter, counts, dismiss removes only the flag', { skip }, async () => {
  const db = await fresh(true);
  await db.exec("insert into public.video_playable_flags (external_id, code, reports) values ('bbbbbbbbbbb', 150, 3)");
  const f = await call(db, 'authenticated', ADM, "select public.admin_list_videos('flagged') j");
  assert.equal(f.rows.length, 1); assert.deepEqual([f.rows[0].flag_reports, f.rows[0].flag_code], [3, 150]); assert.equal(f.counts.flagged, 1);
  assert.equal((await call(db, 'authenticated', ADM, "select public.admin_dismiss_video_flag('zzzzzzzzzzz') j")).error, 'no such flag');
  assert.equal((await call(db, 'authenticated', ADM, "select public.admin_dismiss_video_flag('bbbbbbbbbbb') j")).ok, true);
  assert.equal((await q1(db, 'select count(*)::int n from public.video_playable_flags'))[0].n, 0);
  assert.equal((await q1(db, `select embed_status e from public.videos where id='${ID.short}'`))[0].e, 'active');
});

test('rollback drops only what the draft created; videos and the pre-state table stay', { skip }, async () => {
  const db = await fresh(false);
  await call(db, 'authenticated', ADM, `select public.admin_set_video_state('${ID.live}', 'hide') j`);
  await db.exec(DOWN);
  const left = await q1(db, "select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname like 'admin_%video%'");
  assert.deepEqual(left, []);
  assert.equal((await q1(db, "select to_regclass('public.admin_video_audit') t"))[0].t, null);
  assert.equal((await q1(db, 'select count(*)::int n from public.videos'))[0].n, 4);
  assert.equal((await q1(db, 'select count(*)::int n from public.videos_playable_prestate'))[0].n, 1);
});

test('static guard: every function checks is_admin; no delete from videos; anon revoked', { skip: false }, () => {
  const fns = UP.split(/create or replace function /i).slice(1);
  assert.equal(fns.length, 5);
  for (const f of fns) assert.match(f, /if not public\.is_admin\(\)/, f.slice(0, 40));
  assert.doesNotMatch(UP, /delete\s+from\s+public\.videos\b/i);
  assert.doesNotMatch(UP, /drop\s+table/i);
  assert.match(UP, /revoke all on function[\s\S]*from public, anon;/);
});
