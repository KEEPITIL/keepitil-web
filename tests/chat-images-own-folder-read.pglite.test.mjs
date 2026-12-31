// Migration 20261231180000_chat_images_own_folder_read.sql (DRAFT), run for real in PGlite on a small stand-in.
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
const STANDIN = `
create role anon; create role authenticated; create schema auth; create schema storage; grant usage on schema auth, storage to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
create table storage.buckets (id text primary key, public boolean); insert into storage.buckets values ('chat-images', true);
create table storage.objects (bucket_id text, name text); alter table storage.objects enable row level security; grant select on storage.objects to anon, authenticated;
create function storage.foldername(n text) returns text[] language sql immutable as $f$ select (string_to_array(n, '/'))[1:array_length(string_to_array(n, '/'), 1) - 1] $f$;
create policy "chat images public read" on storage.objects for select to public using ((bucket_id = 'chat-images'::text));
insert into storage.objects values ('chat-images', '${A}/a.jpg'), ('chat-images', '${B}/b.jpg'), ('chat-images', 'profiles/old.jpg');
`;
async function list(db, uid) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try { return (await db.query('select name from storage.objects order by name')).rows.map((r) => r.name); } finally { await db.exec('reset role'); }
}
const policies = async (db) => (await db.query("select policyname, permissive, roles::text, cmd, qual, with_check from pg_policies where schemaname = 'storage' order by policyname")).rows;

test('nobody can list other people’s files; rollback puts the old policy back exactly', { skip }, async () => {
  const db = new PGlite(); await db.exec(STANDIN);
  const before = await policies(db); assert.equal((await list(db, null)).length, 3, 'today anyone lists everything');
  await db.exec(rd('20261231180000_chat_images_own_folder_read.sql'));
  assert.deepEqual(await list(db, null), []);
  assert.deepEqual(await list(db, A), [`${A}/a.jpg`]);
  await assert.rejects(db.exec(rd('20261231180000_chat_images_own_folder_read.sql')), /PRECHECK/); await db.exec('rollback');
  await db.exec(rd('20261231180000_chat_images_own_folder_read.rollback.sql'));
  assert.deepEqual(await policies(db), before);
});
test('the pages only upload to the bucket and take public addresses', () => {
  for (const f of ['create-event.html', 'assets/js/pages/profile-main.js', 'assets/js/pages/prime-owner.js']) {
    const s = fs.readFileSync(path.join(here, '..', f), 'utf8');
    assert.doesNotMatch(s, /from\('chat-images'\)\s*\.(list|download|createSignedUrls?|remove|update|move|copy)\(/, f);
    assert.doesNotMatch(s, /storage\/v1\/object\/(list|sign|authenticated)\/chat-images/, f);
  }
});
