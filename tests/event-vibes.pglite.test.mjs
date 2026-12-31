// KEEPITIL 2.0 T4: vibe tags. Migration 20261231130000_event_vibes.sql (DRAFT), run for real in PGlite on the #750 stand-in.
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
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
const STANDIN = (() => { const s = fs.readFileSync(path.join(here, 'rsvp-link.pglite.test.mjs'), 'utf8'); const a = s.indexOf('const STANDIN = `') + 'const STANDIN = `'.length; return s.slice(a, s.indexOf('`;', a)).replaceAll('${A}', A).replaceAll('${B}', B); })();
const UP = rd('20261231130000_event_vibes.sql'), DOWN = rd('20261231130000_event_vibes.rollback.sql');
async function fresh() { const db = new PGlite(); await db.exec(STANDIN); await db.exec("create or replace function public.is_admin() returns boolean language sql as $f$ select current_setting('test.admin', true) = '1' $f$"); await db.exec(UP); return db; }
const as = async (db, uid, admin, q) => { await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false), set_config('test.admin', '${admin}', false)`); await db.exec('set role authenticated'); try { return (await db.query(q)).rows[0].r; } finally { await db.exec('reset role'); } };
const tags = async (db) => (await db.query("select vibe_tags t from public.events where slug = 'night'")).rows[0].t;
const set = "select public.kil_set_event_vibes('night', array['outdoor','chill','chill']) as r";

test('admin seeds tags (deduped); only known tags; a stranger is refused; empty clears', { skip }, async () => {
  const db = await fresh();
  assert.deepEqual(await as(db, B, '1', set), { ok: true }); assert.deepEqual(await tags(db), ['chill', 'outdoor']);
  assert.deepEqual(await as(db, B, '1', "select public.kil_set_event_vibes('night', array['free-beer']) as r"), { error: 'bad_tags' });
  const results = [await as(db, A, '0', set), await as(db, B, '0', set)];
  assert.equal(results.filter((r) => r.error === 'forbidden').length, 1, 'the host may, the other signed-in user may not');
  await as(db, B, '1', "select public.kil_set_event_vibes('night', '{}') as r"); assert.equal(await tags(db), null);
});
test('anon cannot set; rollback drops it', { skip }, async () => {
  const db = await fresh();
  await db.exec('set role anon'); await assert.rejects(db.query(set), /permission denied/); await db.exec('reset role');
  await db.exec(DOWN); await assert.rejects(db.query('select vibe_tags from public.events'), /does not exist/);
});
