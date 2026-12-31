// Admin "verified artist" (DRAFT 20261231160000) on a stand-in, with #764's kil_drop_artist as it is in that migration; plus the admin control.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const rd = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const { PGlite } = await import('@electric-sql/pglite');
const UP = rd('supabase/migrations/20261231160000_artist_verified.sql'), DOWN = rd('supabase/migrations/20261231160000_artist_verified.rollback.sql');
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', ADMIN = '99999999-9999-9999-9999-999999999999';
const BASE = DOWN.slice(DOWN.indexOf('create or replace function public.kil_drop_artist'), DOWN.indexOf('drop function'));
const STANDIN = `
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
grant usage on schema auth, public to anon, authenticated;
create table public.profile_meta (slug text primary key, display_name text, status text, account_type text, entity_category text);
create table public.profile_owners (profile_slug text primary key, owner_id uuid);
insert into public.profile_meta values ('ana', 'Ana', 'published', null, 'artist'), ('cy', 'Cy', 'published', null, null);
insert into public.profile_owners values ('ana', '${A}'), ('cy', '${B}');
create function public.is_admin() returns boolean language sql stable as $f$ select auth.uid() = '${ADMIN}'::uuid $f$;
`;
async function fresh() { const db = new PGlite(); await db.exec(STANDIN); await db.exec(BASE); await db.exec(UP); return db; }
async function call(db, uid, sql) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try { return (await db.query(sql)).rows[0].r; } finally { await db.exec('reset role'); }
}
const artist = async (db, uid) => (await db.query('select public.kil_drop_artist($1) as r', [uid])).rows[0].r;

test('self-marking is not enough; only an admin verifies; a new owner is not verified', async () => {
  const db = await fresh();
  assert.equal(await artist(db, A), null);
  assert.deepEqual(await call(db, A, "select public.kil_admin_artist_set('ana', true) as r"), { error: 'forbidden' });
  assert.deepEqual(await call(db, A, 'select public.kil_admin_artist_list() as r'), { error: 'forbidden' });
  await assert.rejects(call(db, null, 'select public.kil_admin_artist_list() as r'), /permission denied/);
  await assert.rejects(call(db, A, 'select count(*) as r from public.artist_verified'), /permission denied/);
  assert.deepEqual(await call(db, ADMIN, "select public.kil_admin_artist_set('cy', true) as r"), { error: 'not_artist' });
  assert.deepEqual(await call(db, ADMIN, "select public.kil_admin_artist_set('ana', true) as r"), { ok: true, verified: true });
  assert.equal(await artist(db, A), 'ana');
  assert.equal((await call(db, ADMIN, 'select public.kil_admin_artist_list() as r')).rows[0].verified, true);
  await db.exec(`update public.profile_owners set owner_id = '${B}' where profile_slug = 'ana'`);
  assert.equal(await artist(db, B), null);
  assert.deepEqual(await call(db, ADMIN, "select public.kil_admin_artist_set('ana', false) as r"), { ok: true, verified: false });
});
test('rollback puts the #764 rule back and the migration applies again; it refuses to run before #764', async () => {
  const db = await fresh(); await db.exec(DOWN);
  assert.equal(await artist(db, A), 'ana');
  await db.exec(UP);
  const bare = new PGlite(); await bare.exec(STANDIN); await assert.rejects(bare.exec(UP), /apply 20261231140000/);
});
test('the admin control: off without the flag (no call); verify sends the slug', async () => {
  const { JSDOM } = require('jsdom');
  const A2 = require('../assets/js/kil-admin-artists.js');
  const doc = new JSDOM('<div id="b"></div>').window.document, box = doc.getElementById('b'), calls = [];
  let verified = false;
  const sb = { rpc(n, a) { calls.push([n, a]); if (n === 'kil_admin_artist_set') verified = a.p_verified; return Promise.resolve({ data: { ok: true, rows: [{ slug: 'ana', name: '<b>Ana</b>', verified }] } }); } };
  delete globalThis.KIL_FLAGS;
  assert.equal(await A2.mount(box, sb, doc), 'off'); assert.equal(calls.length, 0);
  globalThis.KIL_FLAGS = { artistDrops: true };
  await A2.mount(box, sb, doc);
  assert.equal(box.querySelector('b'), null);
  box.querySelector('button').click(); await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls[1], ['kil_admin_artist_set', { p_slug: 'ana', p_verified: true }]);
  assert.match(box.textContent, /Remove verification/);
});
