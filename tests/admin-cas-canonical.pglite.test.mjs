// ADMIN_CAS_CANONICAL.DRAFT.sql (+ rollback) run for real in PGlite on top of the two drafts already applied on prod (ADMIN_CONNECT_profiles, ADMIN_EVENTS_ARTICLES), against compact stand-ins of the four tables.
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/admin-cas-canonical.pglite.test.mjs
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
const BASE = [rd('ADMIN_CONNECT_profiles.DRAFT.sql'), rd('ADMIN_EVENTS_ARTICLES.DRAFT.sql')], UP = rd('ADMIN_CAS_CANONICAL.DRAFT.sql'), DOWN = rd('ADMIN_CAS_CANONICAL.DRAFT.rollback.sql');
const ADM = '44444444-4444-4444-8444-444444444444', USR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const STANDIN = `
  create role anon nologin; create role authenticated nologin; create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public to anon, authenticated; grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  create table public.app_admins (user_id uuid primary key);
  create function public.is_admin() returns boolean language sql stable security definer set search_path to 'public' as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
  insert into public.app_admins values ('${ADM}');
  create table public.profile_meta (slug text primary key, display_name text, handle text, location text, bio text, tagline text, about text, account_type text, entity_category text, status text not null default 'review', updated_at timestamptz not null default now());
  create table public.venues (slug text primary key, name text not null, tagline text, city text, address text, about text, booking_note text, status text not null default 'published');
  create table public.events (id bigint generated always as identity primary key, slug text not null unique, title text not null, tagline text, description text, venue text, city text, starts_at timestamptz, ends_at timestamptz, cover_url text,
    genres text, status text not null default 'draft', featured boolean not null default false, created_at timestamptz not null default now(), source text not null default 'organizer', review_reason text, show_on_explore boolean not null default true,
    age_policy text, online_url text, youtube_url text, refund_policy text, owner_handle text);
  create table public.blog_articles (id uuid primary key default gen_random_uuid(), slug text not null unique, title text not null, meta_desc text, excerpt text, image_url text, url text, artist_name text, category text, author text, tags text[], featured boolean not null default false,
    seo_title text, seo_description text, status text not null default 'published', published boolean default true, created_at timestamptz not null default now());
  insert into public.profile_meta (slug, display_name, account_type, entity_category, status) values
    ('both', 'Both Labels', 'editorial_brand', 'venue', 'published'), ('brandy', 'Brandy', 'editorial_brand', null, 'published'), ('nick', 'Nick', 'editorial_artist', 'artist', 'published'),
    ('plain', 'Plain', 'venue', '', 'published'), ('svc', 'Svc', 'editorial_brand', 'services', 'published');
  insert into public.venues (slug, name, city) values ('the-room', 'The Room', 'Long Beach');
  insert into public.events (slug, title, venue, city, starts_at, status, cover_url, genres) values ('pub-night', 'Pub Night', 'The Room', 'Long Beach', '2031-01-02T04:00:00+00', 'review', 'https://x.example/a.png', 'house');
  insert into public.blog_articles (slug, title, category, tags, status) values ('live-story', 'Live Story', 'Music', array['a','b'], 'published');
`;
async function fresh(applyUp = true) { const db = new PGlite(); await db.exec(STANDIN); for (const b of BASE) await db.exec(b); if (applyUp) await db.exec(UP); return db; }
async function call(db, role, uid, sql) {
  await db.exec(`set role ${role}`); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`);
  try { return (await db.query(sql)).rows[0].j; } finally { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '', false)`); }
}
const A = (db, sql) => call(db, 'authenticated', ADM, sql);
const q1 = async (db, sql) => (await db.query(sql)).rows;
const J = (o) => "'" + JSON.stringify(o).replace(/'/g, "''") + "'::jsonb";

test('CANONICAL KIND: entity_category wins, account_type is the fallback; a conflicting row is counted once, under its category', { skip }, async () => {
  const db = await fresh();
  const k = async (e, a) => (await q1(db, `select public.kil_profile_kind(${e}, ${a}) k`))[0].k;
  assert.equal(await k("'venue'", "'editorial_brand'"), 'venue'); assert.equal(await k('null', "'editorial_brand'"), 'brand'); assert.equal(await k("''", "'editorial_organizer'"), 'organizer');
  assert.equal(await k("' brand '", "'editorial_venue'"), 'brand'); assert.equal(await k('null', "'venue'"), 'venue'); assert.equal(await k('null', 'null'), null);
  const all = await A(db, 'select public.admin_list_profiles() j');
  assert.deepEqual([all.counts.artists, all.counts.brands, all.counts.organizers, all.counts.venues], [1, 1, 0, 2], 'both = venue (once), brandy = brand, nick = artist, plain = venue; svc counted in none');
  assert.equal(all.counts.artists + all.counts.brands + all.counts.organizers + all.counts.venues + 1, all.counts.all, 'every row is counted exactly once (svc is the 1)');
  assert.deepEqual((await A(db, "select public.admin_list_profiles('brands') j")).rows.map((r) => r.slug), ['brandy'], 'the conflicting row is NOT in Brands');
  assert.deepEqual((await A(db, "select public.admin_list_profiles('venues') j")).rows.map((r) => r.slug).sort(), ['both', 'plain']);
});

test('CAS (profile): a stale same-field save is refused and writes nothing; a fresh one passes; unrelated fields do not conflict; 3-argument calls still work', { skip }, async () => {
  const db = await fresh();
  const was = await q1(db, "select display_name n, tagline t from public.profile_meta where slug='nick'");
  assert.equal((await A(db, `select public.admin_edit_profile('nick', ${J({ tagline: 'B edit' })}, null, ${J({ tagline: null })}) j`)).ok, true, 'admin B saves first');
  const r = await A(db, `select public.admin_edit_profile('nick', ${J({ tagline: 'A edit' })}, null, ${J({ tagline: null })}) j`);
  assert.deepEqual([r.ok, r.stale, r.error, r.fields], [false, true, 'changed since you opened it', ['tagline']]);
  assert.equal((await q1(db, "select tagline t from public.profile_meta where slug='nick'"))[0].t, 'B edit', 'the first writer is not overwritten');
  assert.equal((await q1(db, "select count(*)::int n from public.admin_connect_audit where slug='nick'"))[0].n, 1, 'the refused save is not audited');
  assert.equal((await A(db, `select public.admin_edit_profile('nick', ${J({ display_name: 'Nick 2' })}, null, ${J({ display_name: 'Nick' })}) j`)).ok, true, 'a different field of the same row is fine');
  assert.equal((await A(db, `select public.admin_edit_profile('nick', ${J({ bio: 'x' })}, null, ${J({ tagline: 'B edit' })}) j`)).stale, true, 'a changed field with no expected value is refused too');
  assert.equal((await A(db, `select public.admin_edit_profile('nick', ${J({ location: 'LA' })}) j`)).ok, true, 'old clients (3 arguments, no p_expected) still save');
  assert.equal((await A(db, `select public.admin_edit_profile('nick', ${J({ bio: 'x' })}, null, '[]'::jsonb) j`)).stale, true, 'a malformed p_expected is refused, not ignored');
  assert.ok(was[0].t === null);
});

test('CAS (venue, event, article): stale refused for text, timestamps (any offset spelling) and tags; fresh saves pass; the event gates still answer', { skip }, async () => {
  const db = await fresh();
  assert.equal((await A(db, `select public.admin_edit_venue('the-room', ${J({ city: 'Oakland' })}, null, ${J({ city: 'Long Beach' })}) j`)).ok, true);
  assert.equal((await A(db, `select public.admin_edit_venue('the-room', ${J({ city: 'Fresno' })}, null, ${J({ city: 'Long Beach' })}) j`)).stale, true);
  assert.equal((await q1(db, "select city c from public.venues where slug='the-room'"))[0].c, 'Oakland');
  /* same instant written with another offset is NOT a conflict; a different instant is */
  assert.equal((await A(db, `select public.admin_edit_event('pub-night', ${J({ starts_at: '2031-01-03T04:00:00+00:00' })}, null, ${J({ starts_at: '2031-01-01T20:00:00-08:00' })}) j`)).ok, true);
  assert.equal((await A(db, `select public.admin_edit_event('pub-night', ${J({ starts_at: '2031-01-09T04:00:00+00:00' })}, null, ${J({ starts_at: '2031-01-02T04:00:00+00:00' })}) j`)).stale, true);
  assert.equal((await A(db, `select public.admin_edit_event('pub-night', ${J({ title: 'T2', featured: true })}, null, ${J({ title: 'Pub Night', featured: false })}) j`)).ok, true);
  assert.equal((await A(db, `select public.admin_edit_event('pub-night', ${J({ title: 'T3' })}, null, ${J({ title: 'Pub Night' })}) j`)).stale, true, 'the second admin on the same title');
  assert.equal((await A(db, `select public.admin_edit_event('pub-night', ${J({ genres: null })}) j`)).ok, true, 'event: 3-argument call still works');
  assert.equal((await A(db, `select public.admin_edit_article('live-story', ${J({ tags: ['a', 'b', 'c'] })}, null, ${J({ tags: ['a', 'b'] })}) j`)).ok, true);
  const s = await A(db, `select public.admin_edit_article('live-story', ${J({ tags: ['z'] })}, null, ${J({ tags: ['a', 'b'] })}) j`);
  assert.deepEqual([s.stale, s.fields], [true, ['tags']]);
  assert.deepEqual((await q1(db, "select tags t from public.blog_articles where slug='live-story'"))[0].t, ['a', 'b', 'c']);
  assert.equal((await A(db, `select public.admin_edit_article('live-story', ${J({ category: 'Tips', featured: true })}, null, ${J({ category: 'Music', featured: false })}) j`)).ok, true);
  assert.equal((await A(db, `select public.admin_edit_article('live-story', ${J({ category: 'Events' })}, null, ${J({ category: 'Music' })}) j`)).stale, true);
});

test('only the 4-argument functions exist (no ambiguous overload); non-admins and anon stay out; grants are authenticated only', { skip }, async () => {
  const db = await fresh();
  assert.deepEqual((await q1(db, "select pg_get_function_identity_arguments(p.oid) a, proname n from pg_proc p where pronamespace = 'public'::regnamespace and proname like 'admin\\_edit\\_%' order by 2")).map((r) => r.n + '(' + r.a.split(',').length + ')'),
    ['admin_edit_article(4)', 'admin_edit_event(4)', 'admin_edit_profile(4)', 'admin_edit_venue(4)']);
  for (const sql of [`select public.admin_edit_profile('nick', ${J({ tagline: 'x' })}, null, ${J({ tagline: null })}) j`, `select public.admin_edit_event('pub-night', ${J({ title: 'x' })}, null, ${J({ title: 'Pub Night' })}) j`]) {
    assert.equal((await call(db, 'authenticated', USR, sql)).error, 'forbidden'); await assert.rejects(() => call(db, 'anon', null, sql), /permission denied/);
  }
  for (const fn of ['kil_cas_stale(jsonb, jsonb, jsonb)', 'kil_profile_kind(text, text)']) await assert.rejects(() => call(db, 'anon', null, `select public.${fn.split('(')[0]}('{}','{}','{}') j`), /permission denied|does not exist/);
});

test('rollback: the 3-argument functions and the old list come back, the helpers are gone, data untouched; re-applying works', { skip }, async () => {
  const db = await fresh();
  await A(db, `select public.admin_edit_profile('nick', ${J({ tagline: 'kept' })}, null, ${J({ tagline: null })}) j`);
  await db.exec(DOWN);
  assert.deepEqual((await q1(db, "select proname n, pronargs::int a from pg_proc where pronamespace = 'public'::regnamespace and proname like 'admin\\_edit\\_%' order by 1")).map((r) => r.n + '(' + r.a + ')'),
    ['admin_edit_article(3)', 'admin_edit_event(3)', 'admin_edit_profile(3)', 'admin_edit_venue(3)']);
  assert.equal((await q1(db, "select count(*)::int n from pg_proc where proname in ('kil_cas_stale','kil_profile_kind')"))[0].n, 0);
  assert.equal((await q1(db, "select tagline t from public.profile_meta where slug='nick'"))[0].t, 'kept');
  assert.equal((await A(db, `select public.admin_edit_profile('nick', ${J({ tagline: 'old path' })}) j`)).ok, true);
  assert.equal((await A(db, 'select public.admin_list_profiles() j')).counts.brands, 3, 'the old double count is back, as before (both, brandy, svc)');
  await db.exec(UP);
  assert.equal((await A(db, 'select public.admin_list_profiles() j')).counts.brands, 1);
});
