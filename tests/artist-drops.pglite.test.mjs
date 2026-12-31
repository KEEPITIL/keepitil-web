// KEEPITIL 2.0 T5: artist drop pages. Migration 20261231140000_artist_drops.sql (DRAFT), run for real in PGlite on a small stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'supabase', 'migrations', f), 'utf8');
const dir = process.env.KIL_PGLITE;
const PGlite = dir ? (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite : null;
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const UP = rd('20261231140000_artist_drops.sql'), DOWN = rd('20261231140000_artist_drops.rollback.sql');
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', C = '33333333-3333-3333-3333-333333333333';
const STANDIN = `
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
grant usage on schema auth, public to anon, authenticated;
create table public.app_users (id uuid primary key, handle text);
insert into public.app_users values ('${A}', 'ana'), ('${B}', 'bo'), ('${C}', null);
create table public.profile_meta (slug text primary key, display_name text, status text, account_type text, entity_category text);
create table public.profile_owners (profile_slug text primary key, owner_id uuid);
insert into public.profile_meta values ('ana', 'Ana', 'published', null, 'artist'), ('bo', 'Bo', 'published', 'editorial_artist', null), ('cy', 'Cy', 'published', null, null);
insert into public.profile_owners values ('ana', '${A}'), ('bo', '${B}'), ('cy', '${C}');
create function public.is_admin() returns boolean language sql stable as $f$ select current_setting('test.admin', true) = '1' $f$;
`;
async function fresh() { const db = new PGlite(); await db.exec(STANDIN); await db.exec(UP); return db; }
async function call(db, uid, q, args, admin = '') {
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('test.admin', $2, false)", [uid || '', admin]);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try { return (await db.query(q, args)).rows[0].r; } finally { await db.exec('reset role'); }
}
const save = (db, uid, slug, title = 'New EP', link = null) => call(db, uid, 'select public.kil_drop_save($1,$2,null,$3) as r', [slug, title, link]);
const notify = (db, email, slug = 'ep', hp = null) => call(db, null, 'select public.kil_drop_notify($1,$2,$3,$4) as r', [slug, email, 'Fan', hp]);
const list = (db, uid, slug = 'ep') => call(db, uid, 'select public.kil_drop_list($1) as r', [slug]);

test('an artist profile owner makes a drop; another profile, a taken name, bad input and a non-https link are refused', { skip }, async () => {
  const db = await fresh();
  assert.deepEqual(await save(db, A, 'ep'), { ok: true });
  assert.deepEqual(await save(db, C, 'other'), { error: 'artist_needed' });
  await db.query("update public.profile_meta set status = 'review' where slug = 'bo'"); assert.deepEqual(await save(db, B, 'other'), { error: 'artist_needed' });
  await db.query("update public.profile_meta set status = 'published' where slug = 'bo'");
  assert.deepEqual(await save(db, B, 'ep', 'Mine now'), { error: 'taken' });
  assert.deepEqual(await save(db, A, 'Bad Name'), { error: 'bad_input' });
  assert.deepEqual(await save(db, A, 'x2', 'T2', 'javascript:alert(1)'), { error: 'bad_input' });
  const d = await call(db, null, "select public.kil_drop_get('ep') as r");
  assert.equal(d.title, 'New EP'); assert.equal(d.artist, 'Ana'); assert.equal(d.profile, 'ana'); assert.equal('owner' in d, false);
});
test('a fan joins once; a repeat looks the same; only the artist reads the list', { skip }, async () => {
  const db = await fresh(); await save(db, A, 'ep');
  assert.deepEqual(await notify(db, 'Fan@X.test'), { ok: true }); assert.deepEqual(await notify(db, 'fan@x.test'), { ok: true });
  assert.deepEqual(await notify(db, 'bot@x.test', 'ep', 'spam'), { ok: true }); assert.deepEqual(await notify(db, 'nope'), { error: 'bad_email' });
  const r = await list(db, A); assert.deepEqual(r.rows.map((x) => x.email), ['fan@x.test']);
  assert.deepEqual(await list(db, B), { error: 'forbidden' });
  await assert.rejects(call(db, null, "select public.kil_drop_list('ep') as r"), /permission denied/);
  await db.exec('set role authenticated'); await assert.rejects(db.query('select * from public.drop_signups'), /permission denied/); await db.exec('reset role');
  assert.equal((await call(db, A, 'select public.kil_drop_mine() as r'))[0].count, 1);
  assert.deepEqual(await call(db, B, 'select public.kil_drop_mine() as r'), []);
});
test('a fan can leave, any letter case, even from a closed list; the answer never says whether they were on it', { skip }, async () => {
  const db = await fresh(); await save(db, A, 'ep'); await notify(db, 'fan@x.test'); await notify(db, 'two@x.test');
  await call(db, A, "select public.kil_drop_save('ep','New EP',null,null,null,true) as r");
  assert.deepEqual(await call(db, null, "select public.kil_drop_leave('ep',' FAN@x.test ') as r"), { ok: true });
  assert.deepEqual(await call(db, null, "select public.kil_drop_leave('ep','nobody@x.test') as r"), { ok: true });
  assert.deepEqual((await list(db, A)).rows.map((x) => x.email), ['two@x.test']);
});
test('a closed list takes no one; only the artist or an admin deletes', { skip }, async () => {
  const db = await fresh(); await save(db, A, 'ep'); await notify(db, 'a@x.test');
  await call(db, A, "select public.kil_drop_save('ep','New EP',null,null,null,true) as r");
  assert.deepEqual(await notify(db, 'b@x.test'), { error: 'closed' });
  assert.deepEqual(await call(db, B, "select public.kil_drop_delete('ep') as r"), { error: 'forbidden' });
  assert.deepEqual(await call(db, B, "select public.kil_drop_delete('ep') as r", [], '1'), { ok: true });
  assert.equal((await db.query('select count(*)::int n from public.drop_signups')).rows[0].n, 0);
});
test('rollback removes everything and the migration applies again', { skip }, async () => {
  const db = await fresh(); await db.exec(DOWN);
  await assert.rejects(db.query('select * from public.artist_drops'), /does not exist/); await db.exec(UP);
});
