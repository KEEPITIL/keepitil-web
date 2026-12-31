// Migration 20261231190000_bucket_listing.sql (DRAFT), run for real in PGlite on a small stand-in.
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
const UP = '20261231190000_bucket_listing.sql', DOWN = '20261231190000_bucket_listing.rollback.sql';
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
const BUCKETS = ['playlist-covers', 'agent-posts', 'vs-entries'];
const STANDIN = `
create role anon; create role authenticated; create schema auth; create schema storage; grant usage on schema auth, storage to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
create table storage.buckets (id text primary key, public boolean); insert into storage.buckets values ('playlist-covers', true), ('agent-posts', true), ('vs-entries', true);
create table storage.objects (bucket_id text, name text); alter table storage.objects enable row level security; grant select, delete on storage.objects to anon, authenticated;
create function storage.foldername(n text) returns text[] language sql immutable as $f$ select (string_to_array(n, '/'))[1:array_length(string_to_array(n, '/'), 1) - 1] $f$;
create policy "playlist covers are publicly readable" on storage.objects for select to public using ((bucket_id = 'playlist-covers'::text));
create policy "agent_posts_public_read" on storage.objects for select to public using ((bucket_id = 'agent-posts'::text));
create policy "vs_media_read" on storage.objects for select to public using ((bucket_id = 'vs-entries'::text));
create policy "own cover delete" on storage.objects for delete to authenticated using (bucket_id = 'playlist-covers' and (storage.foldername(name))[1] = auth.uid()::text);
insert into storage.objects select b, p from unnest(array['playlist-covers', 'vs-entries']) b, unnest(array['${A}/x.jpg', '${B}/y.jpg']) p;
insert into storage.objects values ('agent-posts', 'posts/z.svg'), ('agent-posts', 'competitions/c.jpg');
`;
async function as(db, uid, sql) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try { return (await db.query(sql)).rows; } finally { await db.exec('reset role'); }
}
const list = async (db, uid) => (await as(db, uid, 'select bucket_id, name from storage.objects order by 1, 2')).map((r) => r.bucket_id + ':' + r.name);
const policies = async (db) => (await db.query("select policyname, permissive, roles::text, cmd, qual, with_check from pg_policies where schemaname = 'storage' order by policyname")).rows;

test('nobody lists other people’s files; owners still see and delete their own; rollback is exact', { skip }, async () => {
  const db = new PGlite(); await db.exec(STANDIN);
  const before = await policies(db); assert.equal((await list(db, null)).length, 6, 'today anyone lists everything');
  await db.exec(rd(UP));
  assert.deepEqual(await list(db, null), []);
  assert.deepEqual(await list(db, A), [`playlist-covers:${A}/x.jpg`, `vs-entries:${A}/x.jpg`]);
  assert.equal((await as(db, A, `delete from storage.objects where bucket_id = 'playlist-covers' and name = '${A}/x.jpg' returning name`)).length, 1);
  await assert.rejects(db.exec(rd(UP)), /PRECHECK/); await db.exec('rollback');
  await db.exec(rd(DOWN)); assert.deepEqual(await policies(db), before);
});
test('a bucket that is not public stops the migration before anything changes', { skip }, async () => {
  for (const b of BUCKETS) {
    const db = new PGlite(); await db.exec(STANDIN); await db.query('update storage.buckets set public = false where id = $1', [b]);
    const before = await policies(db); await assert.rejects(db.exec(rd(UP)), /PRECHECK/); await db.exec('rollback'); assert.deepEqual(await policies(db), before, b);
  }
});
test('the pages only upload and take public addresses', () => {
  for (const f of ['assets/js/keepitil-playlist-submit.js', 'vs-app.js']) {
    const s = fs.readFileSync(path.join(here, '..', f), 'utf8');
    assert.doesNotMatch(s, /from\('(playlist-covers|agent-posts|vs-entries)'\)\s*\.(list|download|createSignedUrls?|remove|update|move|copy)\(/, f);
    assert.doesNotMatch(s, /storage\/v1\/object\/(list|sign|authenticated)\//, f);
  }
});
