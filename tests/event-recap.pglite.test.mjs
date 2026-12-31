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
create role anon; create role authenticated; create role service_role; create schema auth;
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
create function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
grant usage on schema auth, public to anon, authenticated, service_role;
create table public.events (id bigint generated always as identity primary key, title text default 'Night', slug text unique, submitted_by uuid, status text default 'published', password_protected boolean default false, event_password_hash text, starts_at timestamptz default now() - interval '1 day');
create table public.event_media (id bigint generated always as identity primary key, event_slug text not null, kind text not null default 'image', media_url text, author_handle text, status text not null, created_at timestamptz default now());
create table public.profile_owners (profile_slug text primary key, owner_id uuid);
insert into public.profile_owners values ('ana', '${A}');
insert into public.events (slug, submitted_by) values ('over', '${A}');
insert into public.events (slug, submitted_by, starts_at) values ('soon', '${A}', now() + interval '1 day');
insert into public.events (slug, submitted_by, password_protected) values ('secret', '${A}', true);
create function public.kil_reg_open_event(p text) returns bigint language sql stable security definer as $f$ select id from public.events where slug = p and status = 'published' $f$;
create function public.kil_row_owned(p bigint) returns boolean language sql stable security definer as $f$ select coalesce((select submitted_by = auth.uid() from public.events where id = p), false) $f$;
create table public.app_admins (user_id uuid primary key); insert into public.app_admins values ('${ADM}');
create function public.is_admin() returns boolean language sql stable security definer as $f$ select exists (select 1 from public.app_admins a where a.user_id = auth.uid()) $f$;
create schema storage; grant usage on schema storage to anon, authenticated;
create table storage.buckets (id text primary key, public boolean); insert into storage.buckets values ('event-media', false), ('chat-images', true);
create table storage.objects (bucket_id text, name text, metadata jsonb, id uuid default gen_random_uuid(), version text default gen_random_uuid()::text); alter table storage.objects enable row level security; grant select, insert, delete on storage.objects to anon, authenticated;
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
const claim = (db, u, id) => call(db, u, 'select public.kil_recap_claim($1) as r', [id]);
/* what the edge function does with the service key */
async function svc(db, q, args) { await db.exec("select set_config('request.jwt.claim.sub', '', false); set role service_role"); try { return (await db.query(q, args)).rows[0].r; } finally { await db.exec('reset role'); } }
const publish = (db, id, token, admin = ADM) => svc(db, 'select public.kil_recap_publish($1,$2,$3) as r', [id, admin, token]);
const published = (db, id, token, admin = ADM) => svc(db, 'select public.kil_recap_published($1,$2,$3) as r', [id, admin, token]);
const abort = (db, id, token) => svc(db, 'select public.kil_recap_abort($1,$2) as r', [id, token]);
const reconcile = (db) => svc(db, 'select public.kil_recap_reconcile_list() as r', []);
const reconciled = (db) => svc(db, 'select public.kil_recap_reconcile_done() as r', []);
const expire = (db) => db.exec("update public.event_recap_photos set claim_at = now() - interval '6 minutes'");
const age = (db) => db.exec("update public.event_recap_copies set created_at = now() - interval '2 hours'");
const copies = async (db) => (await db.query('select path from public.event_recap_copies order by path')).rows.map((r) => r.path);
const row = async (db) => (await db.query('select status, media_url from public.event_media order by id limit 1')).rows[0];
/* claim + approve + upload: everything up to the commit */
async function upToUpload(db, id) { const { token } = await claim(db, ADM, id); const c = (await publish(db, id, token)).copy; await publicFile(db, c); return { token, c }; }
/* the whole server path for one photo */
async function approveAll(db, id) { const { token, c } = await upToUpload(db, id); assert.deepEqual(await published(db, id, token), { ok: true }); return c; }
const publicFile = (db, name) => db.query("insert into storage.objects values ('chat-images', $1)", [name]);
/* what storage.remove() does as that user: the number of files really deleted */
async function del(db, uid, bucket, name) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try { return (await db.query('delete from storage.objects where bucket_id = $1 and name = $2 returning name', [bucket, name])).rows.length; } finally { await db.exec('reset role'); }
}
const priv = (uid, n = 1, slug = 'over') => `recap/${uid}/${slug}/p${n}.jpg`;
const file = (db, name, mimetype = 'image/jpeg', size = 1000) => db.query("insert into storage.objects values ('event-media', $1, $2::jsonb)", [name, JSON.stringify({ mimetype, size })]);
const record = (db, uid, u, slug = 'over') => call(db, uid, 'select public.kil_recap_add($1,$2) as r', [slug, u]);
/* what the page does: the file is in storage, then it is recorded */
async function add(db, uid, u = priv(uid), slug = 'over') { await file(db, u); return record(db, uid, u, slug); }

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
  const q = (u) => call(db, u, 'select public.kil_recap_queue() as r');
  assert.deepEqual(await q(A), { error: 'forbidden' }); assert.deepEqual((await q(ADM)).rows.map((x) => [x.id, x.slug, x.url]), [[id, 'over', priv(A)]]);
  assert.deepEqual(await claim(db, A, id), { error: 'forbidden' });
  const nobody = '00000000-0000-0000-0000-000000000000';
  assert.deepEqual(await publish(db, id, nobody), { error: 'claimed' }, 'not claimed yet');
  const first = await claim(db, ADM, id); assert.equal(first.ok, true); assert.equal(first.path, priv(A)); assert.match(first.token, /^[0-9a-f-]{36}$/);
  assert.deepEqual(await copies(db), [], 'a claim names no public path');
  assert.deepEqual(await publish(db, id, nobody), { error: 'claimed' }, 'wrong token');
  assert.deepEqual(await publish(db, id, first.token, B), { error: 'claimed' });
  const { ok, copy: c } = await publish(db, id, first.token); assert.equal(ok, true); assert.equal(c, `${ADM}/event-recaps/${first.token}.jpg`);
  assert.deepEqual(await publish(db, id, first.token), { error: 'claimed' }, 'one approval per attempt');
  assert.deepEqual(await row(db), { status: 'pending_upload', media_url: priv(A) }, 'approval alone shows nothing');
  assert.deepEqual(await published(db, id, first.token), { error: 'bad_file' }, 'nothing copied yet');
  await publicFile(db, c);
  assert.deepEqual(await published(db, id, nobody), { error: 'claimed' });
  assert.deepEqual(await published(db, id, first.token), { ok: true });
  assert.deepEqual(await row(db), { status: 'published', media_url: `https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/${c}` });
  assert.deepEqual(await abort(db, id, first.token), { ok: true, published: true }, 'a lost answer does not delete a published copy');
  assert.deepEqual(await publish(db, id, first.token), { error: 'not_waiting' }); assert.deepEqual((await q(ADM)).rows, []);
  await db.exec('set role anon'); await assert.rejects(db.query('select * from public.event_recap_photos'), /permission denied/); await db.exec('reset role');
});
test('only the service role can approve, commit, give up or reconcile', { skip }, async () => {
  const db = await fresh(); const { id } = await add(db, A); const { token } = await claim(db, ADM, id);
  const calls = [['kil_recap_publish($1,$2,$3)', [id, ADM, token]], ['kil_recap_published($1,$2,$3)', [id, ADM, token]], ['kil_recap_abort($1,$2)', [id, token]],
    ['kil_recap_reconcile_list()', []], ['kil_recap_reconcile_done()', []], ['kil_recap_blocked($1,$2,$3)', [id, ADM, token]], ['kil_recap_admin($1)', [ADM]]];
  for (const who of [ADM, A, null]) for (const [fn, args] of calls) await assert.rejects(call(db, who, `select public.${fn} as r`, args), /permission denied/, fn);
});
test('same admin, double click: the second attempt is refused and the first still completes; giving up or expiry frees the photo', { skip }, async () => {
  const db = await fresh(); const { id } = await add(db, A);
  const one = await claim(db, ADM, id);
  assert.deepEqual(await claim(db, ADM, id), { error: 'claimed' });
  const c = (await publish(db, id, one.token)).copy;
  assert.deepEqual(await claim(db, ADM, id), { error: 'claimed' });
  await publicFile(db, c); assert.deepEqual(await published(db, id, one.token), { ok: true });
  const next = (await add(db, A, priv(A, 2))).id;
  const bad = await claim(db, ADM, next); await abort(db, next, bad.token);
  const again = await claim(db, ADM, next); assert.equal(again.ok, true, 'free at once'); assert.notEqual(again.token, bad.token);
  await expire(db); assert.deepEqual(await publish(db, next, again.token), { error: 'claimed' }, 'an expired attempt cannot go on');
  assert.equal((await claim(db, ADM, next)).ok, true);
  assert.deepEqual(await abort(db, next, again.token), { ok: true, published: false }); assert.deepEqual(await claim(db, ADM, next), { error: 'claimed' }, 'an old token releases nothing');
});
test('upload then crash, and the retry: the orphan copy is reconciled, the published one never', { skip }, async () => {
  const db = await fresh(); const { id } = await add(db, A);
  const lost = await upToUpload(db, id);                       /* the function dies here */
  assert.deepEqual((await reconcile(db)).paths, [], 'the attempt is still live');
  assert.deepEqual(await claim(db, ADM, id), { error: 'claimed' });
  await expire(db);
  assert.deepEqual((await reconcile(db)).paths, [lost.c]);
  const retry = await upToUpload(db, id); assert.notEqual(retry.c, lost.c);
  assert.deepEqual(await published(db, id, lost.token), { error: 'claimed' }, 'the timed-out run cannot commit late');
  assert.deepEqual(await published(db, id, retry.token), { ok: true });
  await expire(db); await age(db);
  assert.deepEqual((await reconcile(db)).paths, [lost.c]);
  assert.deepEqual(await reconciled(db), { ok: true, forgotten: 0, left: 1 }, 'still there: verified, not assumed');
  await db.query("delete from storage.objects where bucket_id = 'chat-images' and name = $1", [lost.c]);
  assert.deepEqual(await reconciled(db), { ok: true, forgotten: 1, left: 0 });
  assert.deepEqual(await copies(db), [retry.c]); assert.deepEqual((await reconcile(db)).paths, []);
});
test('a copy that was never uploaded is forgotten only after an hour, in case a slow upload is still coming', { skip }, async () => {
  const db = await fresh(); const { id } = await add(db, A); const { token } = await claim(db, ADM, id); await publish(db, id, token); await expire(db);
  assert.equal((await reconciled(db)).forgotten, 0); await age(db); assert.equal((await reconciled(db)).forgotten, 1);
});
test('revoked, made private, or the private file swapped during a publish: neither the public write nor the commit goes ahead', { skip }, async () => {
  const cases = [["delete from public.app_admins", 'forbidden'], ["update public.events set password_protected = true", 'not_eligible'], ["update public.events set status = 'cancelled'", 'not_eligible'],
    ["update public.events set starts_at = now() + interval '1 day'", 'not_eligible'], ["update storage.objects set version = 'other' where bucket_id = 'event-media'", 'bad_file']];
  for (const [change, error] of cases) {
    const before = await fresh(); const p = (await add(before, A)).id; const { token } = await claim(before, ADM, p);
    await before.exec(change); assert.deepEqual(await publish(before, p, token), { error }, 'before the write: ' + change); assert.deepEqual(await copies(before), []);
    const db = await fresh(); const { id } = await add(db, A); const run = await upToUpload(db, id);
    await db.exec(change); assert.deepEqual(await published(db, id, run.token), { error }, 'before the commit: ' + change);
    assert.equal((await row(db)).status, 'pending_upload');
    assert.deepEqual(await abort(db, id, run.token), { ok: true, published: false }); assert.deepEqual((await reconcile(db)).paths, [run.c]);
  }
});
test('takedown, during a publish and after it', { skip }, async () => {
  const db = await fresh(); const rm = (id) => call(db, A, 'select public.kil_recap_remove($1) as r', [id]);
  const a = (await add(db, A)).id; const run = await upToUpload(db, a); await rm(a);
  assert.deepEqual(await published(db, a, run.token), { error: 'not_waiting' });
  assert.deepEqual(await abort(db, a, run.token), { ok: true, published: false }); assert.deepEqual((await reconcile(db)).paths, [run.c]);
  const b = (await add(db, A, priv(A, 2))).id; const c = await approveAll(db, b); await expire(db);
  assert.ok(!(await reconcile(db)).paths.includes(c), 'referenced'); await rm(b);
  assert.ok((await reconcile(db)).paths.includes(c));
});
test('upload to the private path: a signed-in, non-anonymous owner of that event only; only they and admins see the file', { skip }, async () => {
  const db = await fresh();
  const as = async (uid, sql, claims = {}) => {
    await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)", [uid || '', JSON.stringify(claims)]);
    await db.exec(uid ? 'set role authenticated' : 'set role anon');
    try { return (await db.query(sql)).rows; } finally { await db.exec('reset role'); }
  };
  const put = (uid, name, claims) => as(uid, `insert into storage.objects values ('event-media', '${name}')`, claims);
  const no = /row-level security/;
  await put(A, priv(A)); await put(A, priv(A, 2), { is_anonymous: false });
  await assert.rejects(put(A, priv(A, 3), { is_anonymous: true }), no, 'anonymous session');
  await assert.rejects(put(null, priv(A, 4)), no, 'signed out');
  await assert.rejects(put(B, priv(B)), no, 'not the owner of the event');
  await assert.rejects(put(B, priv(A, 5)), no, 'someone else folder');
  await assert.rejects(put(A, priv(A, 1, 'soon')), no, 'not started');
  await assert.rejects(put(A, priv(A, 1, 'nope')), no, 'no such event');
  await assert.rejects(put(A, `recap/${A}/loose.jpg`), no, 'no event folder');
  await assert.rejects(put(A, `recap/${A}/over/x.mp4`), no, 'not a jpg name');
  const see = async (uid) => (await as(uid, 'select name from storage.objects')).length;
  assert.equal(await see(null), 0); assert.equal(await see(B), 0); assert.equal(await see(A), 2); assert.equal(await see(ADM), 2);
});
test('only a real jpeg of at most 5 MB in this event folder is recorded, once', { skip }, async () => {
  const db = await fresh(); const bad = { error: 'bad_file' };
  assert.deepEqual(await record(db, A, priv(A)), bad, 'no such file');
  await file(db, priv(A, 2), 'video/mp4'); assert.deepEqual(await record(db, A, priv(A, 2)), bad);
  await file(db, priv(A, 3), 'image/jpeg', 5242881); assert.deepEqual(await record(db, A, priv(A, 3)), bad);
  await file(db, priv(A, 4, 'soon')); assert.deepEqual(await record(db, A, priv(A, 4, 'soon')), bad, 'another event folder');
  await file(db, priv(A, 5), 'image/jpeg', 5242880); assert.equal((await record(db, A, priv(A, 5))).ok, true);
  assert.deepEqual(await record(db, A, priv(A, 5)), bad);
});
test('a recorded private file cannot be deleted; an unrecorded one can', { skip }, async () => {
  const db = await fresh(); const { id } = await add(db, A); await file(db, priv(A, 2));
  assert.equal(await del(db, B, 'event-media', priv(A, 2)), 0, 'someone else');
  assert.equal(await del(db, A, 'event-media', priv(A)), 0, 'a waiting photo still points at it');
  assert.equal(await del(db, A, 'event-media', priv(A, 2)), 1);
  await call(db, A, 'select public.kil_recap_remove($1) as r', [id]); assert.equal(await del(db, A, 'event-media', priv(A)), 1);
});
test('a live attempt is not stale; an abandoned one is listed to admins until deleted', { skip }, async () => {
  const db = await fresh(); const { id } = await add(db, A); const q = () => call(db, ADM, 'select public.kil_recap_queue() as r');
  const { c } = await upToUpload(db, id);
  assert.deepEqual((await q()).stale, [], 'still in progress');
  await expire(db); assert.deepEqual((await q()).stale, [c]);
  assert.equal(await del(db, B, 'chat-images', c), 0, 'not theirs');
  assert.equal(await del(db, ADM, 'chat-images', c), 1); assert.deepEqual((await q()).stale, []);
});
test('removing an approved photo takes down the public copy, and remembers until it is gone', { skip }, async () => {
  const db = await fresh(); const { id } = await add(db, A); const c = await approveAll(db, id);
  assert.equal(await del(db, ADM, 'chat-images', c), 0, 'the Gallery still shows it'); assert.equal(await del(db, A, 'chat-images', c), 0);
  assert.deepEqual(await call(db, A, 'select public.kil_recap_remove($1) as r', [id]), { ok: true, path: null, public_path: c });
  assert.deepEqual((await call(db, ADM, 'select public.kil_recap_queue() as r')).stale, [c]);
  assert.equal(await del(db, B, 'chat-images', c), 0);
  assert.equal(await del(db, A, 'chat-images', c), 1, 'the organizer can delete the admin-made copy');
  assert.deepEqual((await call(db, ADM, 'select public.kil_recap_queue() as r')).stale, []);
});
test('a stranger pending row carrying the same address blocks neither recording nor removal', { skip }, async () => {
  const db = await fresh();
  const stranger = (u) => db.query("insert into public.event_media (event_slug, media_url, status) values ('over', $1, 'pending_upload')", [u]);
  await stranger(priv(A)); const { id, ok } = await add(db, A); assert.equal(ok, true, 'recording');
  const c = await approveAll(db, id);
  await stranger(`https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/${c}`);
  assert.equal(await del(db, A, 'event-media', priv(A)), 1, 'private file');
  await call(db, A, 'select public.kil_recap_remove($1) as r', [id]);
  assert.deepEqual((await call(db, ADM, 'select public.kil_recap_queue() as r')).stale, [c]);
  assert.equal(await del(db, ADM, 'chat-images', c), 1, 'public copy');
});
test('ten photos at most; the organizer or an admin removes one; rollback keeps the media rows', { skip }, async () => {
  const db = await fresh(); let id;
  for (let n = 1; n <= 10; n++) id = (await add(db, A, priv(A, n))).id;
  assert.deepEqual(await add(db, A, priv(A, 11)), { error: 'too_many' });
  const rm = (u) => call(db, u, 'select public.kil_recap_remove($1) as r', [id]);
  assert.deepEqual(await rm(B), { error: 'forbidden' }); assert.deepEqual(await rm(A), { ok: true, path: priv(A, 10), public_path: null });
  await db.exec(DOWN); assert.equal((await db.query('select count(*)::int n from public.event_media')).rows[0].n, 9); await db.exec(UP);
});

test('the cron draft needs the vault secret, carries only that, and rolls back', { skip }, async () => {
  const db = new PGlite();
  await db.exec(`create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text); create schema cron; create table cron.job (jobname text, schedule text, command text);
    create function cron.schedule(n text, s text, c text) returns bigint language sql as $f$ insert into cron.job values (n, s, c) returning 1::bigint $f$;
    create function cron.unschedule(n text) returns boolean language sql as $f$ delete from cron.job where jobname = n returning true $f$;`);
  const up = rd('20261231180000_event_recap_reconcile_cron.sql');
  await assert.rejects(db.exec(up), /recap_reconcile_secret is missing/); await db.exec('rollback');
  await db.exec("insert into vault.decrypted_secrets values ('recap_reconcile_secret', 'x')"); await db.exec(up);
  const job = (await db.query('select * from cron.job')).rows[0];
  assert.equal(job.schedule, '*/30 * * * *'); assert.match(job.command, /x-reconcile-secret/); assert.doesNotMatch(job.command, /Authorization|Bearer|service_role|eyJ/);
  await db.exec(rd('20261231180000_event_recap_reconcile_cron.rollback.sql')); assert.equal((await db.query('select count(*)::int n from cron.job')).rows[0].n, 0);
});
