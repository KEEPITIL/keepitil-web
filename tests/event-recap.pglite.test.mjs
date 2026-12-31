// KEEPITIL 2.0 T7: post-event recap. Migration 20261231170000_event_recap.sql (DRAFT), run for real in PGlite on a small stand-in.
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
const UP = rd('20261231170000_event_recap.sql'), DOWN = rd('20261231170000_event_recap.rollback.sql');
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', ADM = '99999999-9999-9999-9999-999999999999';
const STANDIN = `
create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
grant usage on schema auth, public to anon, authenticated;
create table public.events (id bigint generated always as identity primary key, title text default 'Night', slug text unique, submitted_by uuid, status text default 'published', password_protected boolean default false, event_password_hash text, starts_at timestamptz default now() - interval '1 day');
create table public.event_media (id bigint generated always as identity primary key, event_slug text not null, kind text not null default 'image', media_url text, author_handle text, status text not null, created_at timestamptz default now());
create table public.profile_owners (profile_slug text primary key, owner_id uuid);
insert into public.profile_owners values ('ana', '${A}');
insert into public.events (slug, submitted_by) values ('over', '${A}');
insert into public.events (slug, submitted_by, starts_at) values ('soon', '${A}', now() + interval '1 day');
insert into public.events (slug, submitted_by, password_protected) values ('secret', '${A}', true);
create function public.kil_reg_open_event(p text) returns bigint language sql stable security definer as $f$ select id from public.events where slug = p and status = 'published' $f$;
create function public.kil_row_owned(p bigint) returns boolean language sql stable security definer as $f$ select coalesce((select submitted_by = auth.uid() from public.events where id = p), false) $f$;
create function public.is_admin() returns boolean language sql stable as $f$ select auth.uid() = '${ADM}'::uuid $f$;
create schema storage; grant usage on schema storage to anon, authenticated;
create table storage.buckets (id text primary key, public boolean); insert into storage.buckets values ('event-media', false);
create table storage.objects (bucket_id text, name text); alter table storage.objects enable row level security; grant select, insert, delete on storage.objects to anon, authenticated;
create function storage.foldername(n text) returns text[] language sql immutable as $f$ select (string_to_array(n, '/'))[1:array_length(string_to_array(n, '/'), 1) - 1] $f$;
create function public.my_handle() returns text language sql stable as $f$ select 'ana'::text $f$;
`;
const url = (uid, n = 1) => `https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/${uid}/event-recaps/p${n}.jpg`;
async function fresh() { const db = new PGlite(); await db.exec(STANDIN); await db.exec(UP); return db; }
async function call(db, uid, q, args = []) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try { return (await db.query(q, args)).rows[0].r; } finally { await db.exec('reset role'); }
}
const get = (db, uid, slug = 'over') => call(db, uid, 'select public.kil_recap_get($1) as r', [slug]);
const priv = (uid, n = 1) => `recap/${uid}/p${n}.jpg`;
const add = (db, uid, u = priv(uid), slug = 'over') => call(db, uid, 'select public.kil_recap_add($1,$2) as r', [slug, u]);

test('only the organizer of a public event that has started adds a playlist and photos from their own folder', { skip }, async () => {
  const db = await fresh();
  assert.equal((await add(db, A)).ok, true);
  assert.deepEqual(await add(db, B), { error: 'forbidden' });
  assert.deepEqual(await add(db, A, priv(B)), { error: 'bad_file' });
  assert.deepEqual(await add(db, A, url(A)), { error: 'bad_file' });
  assert.deepEqual(await add(db, A, priv(A), 'soon'), { error: 'forbidden' });
  assert.deepEqual(await get(db, A, 'secret'), { ok: false });
  const save = (u, v) => call(db, u, "select public.kil_recap_save('over',$1) as r", [v]);
  assert.deepEqual(await save(A, 'javascript:alert(1)'), { error: 'bad_link' });
  assert.deepEqual(await save(B, 'https://x.test/p'), { error: 'forbidden' });
  assert.deepEqual(await save(A, 'https://x.test/p'), { ok: true });
});
test('photos wait for an admin; visitors never get the photo list', { skip }, async () => {
  const db = await fresh(); const { id } = await add(db, A);
  assert.equal((await db.query('select status from public.event_media')).rows[0].status, 'pending_upload');
  const v = await get(db, null); assert.deepEqual(v.photos, []); assert.equal(v.can_edit, false); assert.equal(v.follow, 'ana');
  assert.equal((await get(db, A)).photos.length, 1); assert.deepEqual((await get(db, B)).photos, []);
  const approve = (u, to = url(u)) => call(db, u, 'select public.kil_recap_approve($1,$2) as r', [id, to]);
  assert.deepEqual(await approve(A), { error: 'forbidden' });
  const q = (u) => call(db, u, 'select public.kil_recap_queue() as r');
  assert.deepEqual(await q(A), { error: 'forbidden' }); assert.deepEqual((await q(ADM)).rows.map((x) => [x.id, x.slug, x.url]), [[id, 'over', priv(A)]]);
  assert.deepEqual(await approve(ADM, url(A)), { error: 'bad_file' });
  assert.deepEqual(await approve(ADM), { ok: true, path: priv(A) });
  assert.deepEqual((await db.query('select status, media_url from public.event_media')).rows[0], { status: 'published', media_url: url(ADM) });
  assert.deepEqual(await approve(ADM), { error: 'not_waiting' }); assert.deepEqual((await q(ADM)).rows, []);
  await db.exec('set role anon'); await assert.rejects(db.query('select * from public.event_recap_photos'), /permission denied/); await db.exec('reset role');
});
test('the private files: only the uploader and admins see them, nobody else writes into a folder', { skip }, async () => {
  const db = await fresh();
  const as = async (uid, sql) => { await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || '']); await db.exec(uid ? 'set role authenticated' : 'set role anon'); try { return (await db.query(sql)).rows; } finally { await db.exec('reset role'); } };
  const put = (uid, owner = uid) => as(uid, `insert into storage.objects values ('event-media', '${priv(owner)}')`);
  await put(A); await assert.rejects(put(B, A), /row-level security/); await assert.rejects(put(null, A), /row-level security/);
  const see = async (uid) => (await as(uid, 'select name from storage.objects')).length;
  assert.equal(await see(null), 0); assert.equal(await see(B), 0); assert.equal(await see(A), 1); assert.equal(await see(ADM), 1);
});
test('ten photos at most; the organizer or an admin removes one; rollback keeps the media rows', { skip }, async () => {
  const db = await fresh(); let id;
  for (let n = 1; n <= 10; n++) id = (await add(db, A, priv(A, n))).id;
  assert.deepEqual(await add(db, A, priv(A, 11)), { error: 'too_many' });
  const rm = (u) => call(db, u, 'select public.kil_recap_remove($1) as r', [id]);
  assert.deepEqual(await rm(B), { error: 'forbidden' }); assert.deepEqual(await rm(A), { ok: true, path: priv(A, 10) });
  await db.exec(DOWN); assert.equal((await db.query('select count(*)::int n from public.event_media')).rows[0].n, 9); await db.exec(UP);
});
