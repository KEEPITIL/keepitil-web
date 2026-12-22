// profile_owners takeover fix (DRAFT), run for real in PGlite with prod's policies + the real claim_profile body:
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/profile-owners-lock-claim.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'db', 'drafts', f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const APPLY = (n) => rd('2026-12-22-profile-owners-lock-claim.sql').replaceAll(':EXPECTED', String(n));
const ROLLBACK = rd('2026-12-22-profile-owners-lock-claim.rollback.sql');
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', C = '33333333-3333-3333-3333-333333333333';
async function fresh() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
create table public.profile_meta (slug text primary key, display_name text, handle text);
create table public.profile_owners (profile_slug text primary key, owner_id uuid not null, created_at timestamptz default now());
create function public.is_reserved(s text) returns boolean language sql as $$ select s in ('admin', 'api') $$;
-- prod grants: authenticated can write at the grant level; RLS decides
grant usage on schema public, auth to anon, authenticated; grant select, insert, update, delete on public.profile_owners, public.profile_meta to anon, authenticated;
alter table public.profile_owners enable row level security;
create policy "profile_owners claim" on public.profile_owners as permissive for insert to authenticated with check (owner_id = auth.uid());
create policy "profile_owners delete own" on public.profile_owners as permissive for delete to authenticated using (owner_id = auth.uid());
create policy "profile_owners manage own" on public.profile_owners as permissive for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "profile_owners read all" on public.profile_owners as permissive for select to public using (true);
create policy "profile_owners_read" on public.profile_owners as permissive for select to public using (true);
create or replace function public.claim_profile(p_handle text, p_display text) returns text language plpgsql security definer set search_path to '' as $f$
declare
  v_slug text := trim(both '-' from lower(regexp_replace(coalesce(p_handle,''), '[^a-z0-9]+', '-', 'g')));
  v_uid  uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  perform pg_advisory_xact_lock(hashtextextended('claim_profile:' || v_uid::text, 0));
  if v_slug is null or length(v_slug) < 2 then raise exception 'handle too short'; end if;
  if exists (select 1 from public.profile_owners where owner_id = v_uid) then
    return (select profile_slug from public.profile_owners where owner_id = v_uid limit 1);
  end if;
  if exists (select 1 from public.profile_owners where profile_slug = v_slug) or exists (select 1 from public.profile_meta where slug = v_slug) or public.is_reserved(v_slug) then
    raise exception 'handle taken';
  end if;
  insert into public.profile_meta (slug, display_name, handle) values (v_slug, coalesce(nullif(p_display,''), initcap(replace(v_slug,'-',' '))), v_slug);
  insert into public.profile_owners (profile_slug, owner_id) values (v_slug, v_uid);
  return v_slug;
end; $f$;
revoke all on function public.claim_profile(text, text) from public, anon; grant execute on function public.claim_profile(text, text) to authenticated;
insert into public.profile_meta (slug, display_name) values ('editorial-dj', 'Editorial DJ'), ('mine', 'Mine'), ('theirs', 'Theirs');
insert into public.profile_owners (profile_slug, owner_id) values ('mine', '${A}'), ('theirs', '${B}');`);
  return db;
}
/** run sql as an end user (authenticated role, auth.uid() = uid) and put the session back */
async function as(db, uid, sql) {
  await db.exec(`set app.uid = '${uid}'; set role authenticated`);
  try { return await db.exec(sql); } finally { await db.exec('reset role; reset app.uid'); }
}
const rows = async (db) => (await db.query('select profile_slug, owner_id from public.profile_owners order by profile_slug')).rows;
const pol = async (db) => (await db.query(`select policyname, cmd, roles::text r, qual, with_check from pg_policies where tablename = 'profile_owners' order by policyname`)).rows;

test('BEFORE (proves the hole): any signed-in user can insert themselves as owner of any slug, and an owner can re-point their row at an unowned slug', { skip }, async () => {
  const db = await fresh();
  await as(db, C, `insert into public.profile_owners (profile_slug, owner_id) values ('editorial-dj', '${C}')`);   // direct claim of an editorial listing
  assert.ok((await rows(db)).some((r) => r.profile_slug === 'editorial-dj' && r.owner_id === C));
  await as(db, A, `update public.profile_owners set profile_slug = 'someone-elses' where profile_slug = 'mine'`);   // slug hijack by update
  assert.ok((await rows(db)).some((r) => r.profile_slug === 'someone-elses' && r.owner_id === A));
});

test('AFTER apply: a direct insert is refused (even for yourself), a slug re-point changes nothing, the 2 existing owners are kept, read + delete-own still work', { skip }, async () => {
  const db = await fresh(), before = await rows(db);
  await db.exec(APPLY(2));
  await assert.rejects(() => as(db, C, `insert into public.profile_owners (profile_slug, owner_id) values ('editorial-dj', '${C}')`), /row-level security/);
  await assert.rejects(() => as(db, A, `insert into public.profile_owners (profile_slug, owner_id) values ('theirs-too', '${A}')`), /row-level security/);
  await as(db, A, `update public.profile_owners set profile_slug = 'someone-elses' where profile_slug = 'mine'`);   // no UPDATE policy: zero rows change
  assert.deepEqual(await rows(db), before, 'no owner row changed');
  await as(db, C, `select * from public.profile_owners`);   // world-readable still
  await as(db, B, `delete from public.profile_owners where profile_slug = 'mine'`);   // delete is own-row only: B cannot delete A's
  assert.deepEqual(await rows(db), before);
  await as(db, A, `delete from public.profile_owners where profile_slug = 'mine'`);   // delete-own kept (policy untouched)
  assert.equal((await rows(db)).length, 1);
  assert.deepEqual((await pol(db)).map((p) => p.policyname), ['profile_owners delete own', 'profile_owners read all', 'profile_owners_read']);
});

test('AFTER apply: claim_profile still works for its legit case (new person, free handle), is idempotent, and still refuses a taken / reserved handle', { skip }, async () => {
  const db = await fresh(); await db.exec(APPLY(2));
  const claim = async (uid, h) => { await db.exec(`set app.uid = '${uid}'; set role authenticated`); try { return (await db.query(`select public.claim_profile('${h}', '') as s`)).rows[0].s; } finally { await db.exec('reset role; reset app.uid'); } };
  assert.equal(await claim(C, 'new-handle'), 'new-handle');
  assert.ok((await rows(db)).some((r) => r.profile_slug === 'new-handle' && r.owner_id === C));
  assert.equal(await claim(C, 'another'), 'new-handle', 'a second call returns the first slug');
  await assert.rejects(() => claim('44444444-4444-4444-4444-444444444444', 'editorial-dj'), /handle taken/);   // an existing listing cannot be claimed this way
  await assert.rejects(() => claim('55555555-5555-5555-5555-555555555555', 'admin'), /handle taken/);
});

test('guard: the apply refuses when the row count is not the pre-state count; a no-op rerun is fine', { skip }, async () => {
  const db = await fresh();
  await assert.rejects(() => db.exec(APPLY(6)), /row count changed/); await db.exec('rollback');
  await db.exec(APPLY(2)); await db.exec(APPLY(2));
});

test('rollback recreates both policies EXACTLY (pg_policies identical to the pre-state) and the data is untouched', { skip }, async () => {
  const db = await fresh(), p0 = await pol(db), r0 = await rows(db);
  await db.exec(APPLY(2));
  assert.notDeepEqual(await pol(db), p0);
  await db.exec(ROLLBACK);
  assert.deepEqual(await pol(db), p0); assert.deepEqual(await rows(db), r0);
  await as(db, C, `insert into public.profile_owners (profile_slug, owner_id) values ('editorial-dj', '${C}')`);   // the hole is back (that is what a rollback means)
});
