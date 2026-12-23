// ADMIN_CAS_REQUIRE.DRAFT.sql (+ rollback) run for real in PGlite on top of the drafts already applied on prod (ADMIN_CONNECT_profiles, ADMIN_EVENTS_ARTICLES, ADMIN_CAS_CANONICAL).
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/admin-cas-require.pglite.test.mjs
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
const BASE = [rd('ADMIN_CONNECT_profiles.DRAFT.sql'), rd('ADMIN_EVENTS_ARTICLES.DRAFT.sql'), rd('ADMIN_CAS_CANONICAL.DRAFT.sql')];
const UP = rd('ADMIN_CAS_REQUIRE.DRAFT.sql'), DOWN = rd('ADMIN_CAS_REQUIRE.DRAFT.rollback.sql');
const ADM = '44444444-4444-4444-8444-444444444444', USR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MSG = 'Reload or update before saving';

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
  insert into public.profile_meta (slug, display_name, account_type, entity_category, status) values ('nick', 'Nick', 'editorial_artist', 'artist', 'published');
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

// [function, slug, fields, expected, table, check-column + stored value, audit table]
const CASES = [
  ['admin_edit_profile', 'nick', { tagline: 'new' }, { tagline: null }, "select tagline v from public.profile_meta where slug='nick'", null, 'admin_connect_audit'],
  ['admin_edit_venue', 'the-room', { city: 'Oakland' }, { city: 'Long Beach' }, "select city v from public.venues where slug='the-room'", 'Long Beach', 'admin_connect_audit'],
  ['admin_edit_event', 'pub-night', { title: 'Renamed' }, { title: 'Pub Night' }, "select title v from public.events where slug='pub-night'", 'Pub Night', 'admin_content_audit'],
  ['admin_edit_article', 'live-story', { category: 'Tips' }, { category: 'Music' }, "select category v from public.blog_articles where slug='live-story'", 'Music', 'admin_content_audit'],
];
const audits = async (db) => (await q1(db, 'select (select count(*) from public.admin_connect_audit)::int c, (select count(*) from public.admin_content_audit)::int e'))[0];

test('REQUIRE: a 3-argument call and an explicit null p_expected are refused with zero writes and zero audit rows (all four functions)', { skip }, async () => {
  const db = await fresh();
  for (const [fn, slug, fields, , readSql, was] of CASES) {
    const before = await audits(db), row = (await q1(db, readSql))[0].v;
    assert.equal(row, was);
    for (const sql of [`select public.${fn}('${slug}', ${J(fields)}) j`, `select public.${fn}('${slug}', ${J(fields)}, null) j`, `select public.${fn}('${slug}', ${J(fields)}, 'a note', null) j`, `select public.${fn}('${slug}', ${J(fields)}, null, p_expected => null) j`]) {
      const r = await A(db, sql);
      assert.deepEqual([r.ok, r.error], [false, MSG], fn + ': ' + sql);
      assert.equal(r.stale, undefined, 'not reported as a stale-field conflict');
    }
    assert.equal((await q1(db, readSql))[0].v, row, fn + ': nothing written');
    assert.deepEqual(await audits(db), before, fn + ': nothing audited');
  }
});

test('REQUIRE: a valid p_expected still saves (and audits once); a stale one is still refused as stale', { skip }, async () => {
  const db = await fresh();
  for (const [fn, slug, fields, expected, readSql] of CASES) {
    const before = await audits(db);
    const ok = await A(db, `select public.${fn}('${slug}', ${J(fields)}, null, ${J(expected)}) j`);
    assert.equal(ok.ok, true, fn + ': ' + JSON.stringify(ok));
    assert.equal((await q1(db, readSql))[0].v, Object.values(fields)[0], fn + ': written');
    const after = await audits(db);
    assert.equal(after.c + after.e, before.c + before.e + 1, fn + ': exactly one audit row');
    const stale = await A(db, `select public.${fn}('${slug}', ${J({ [Object.keys(fields)[0]]: 'again' })}, null, ${J(expected)}) j`);
    assert.deepEqual([stale.ok, stale.stale, stale.error], [false, true, 'changed since you opened it'], fn + ': stale still detected');
    assert.equal((await q1(db, readSql))[0].v, Object.values(fields)[0], fn + ': stale write refused');
  }
});

test('REQUIRE: order of checks is kept (non-admin = forbidden, bad input first) and signatures/grants are unchanged', { skip }, async () => {
  const db = await fresh();
  assert.equal((await call(db, 'authenticated', USR, `select public.admin_edit_profile('nick', ${J({ tagline: 'x' })}) j`)).error, 'forbidden', 'non-admin sees forbidden, not the reload message');
  await assert.rejects(() => call(db, 'anon', null, `select public.admin_edit_profile('nick', ${J({ tagline: 'x' })}) j`), /permission denied/);
  assert.equal((await A(db, `select public.admin_edit_profile('nick', '{}'::jsonb) j`)).error, 'bad input', 'validation answers before the require guard');
  assert.equal((await A(db, `select public.admin_edit_profile('nick', ${J({ nope: 'x' })}) j`)).error, 'field not editable: nope');
  assert.deepEqual((await q1(db, "select proname n, pronargs::int a from pg_proc where pronamespace = 'public'::regnamespace and proname like 'admin\\_edit\\_%' order by 1")).map((r) => r.n + '(' + r.a + ')'),
    ['admin_edit_article(4)', 'admin_edit_event(4)', 'admin_edit_profile(4)', 'admin_edit_venue(4)'], 'still exactly four 4-argument functions, no overload');
  assert.deepEqual((await q1(db, "select proname n, pg_get_function_arguments(oid) a from pg_proc where pronamespace='public'::regnamespace and proname='admin_edit_event'"))[0].a.includes('p_expected jsonb DEFAULT NULL::jsonb'), true, 'default null kept');
});

test('rollback: the null-skips-check behaviour comes back exactly, data untouched; re-applying works', { skip }, async () => {
  const db = await fresh();
  await A(db, `select public.admin_edit_profile('nick', ${J({ tagline: 'kept' })}, null, ${J({ tagline: null })}) j`);
  await db.exec(DOWN);
  assert.equal((await q1(db, "select tagline t from public.profile_meta where slug='nick'"))[0].t, 'kept');
  assert.equal((await A(db, `select public.admin_edit_profile('nick', ${J({ tagline: 'unchecked' })}) j`)).ok, true, 'old behaviour: 3-argument call saves');
  assert.equal((await A(db, `select public.admin_edit_event('pub-night', ${J({ genres: 'x' })}, null, null) j`)).ok, true);
  assert.equal((await A(db, `select public.admin_edit_profile('nick', ${J({ tagline: 'zz' })}, null, ${J({ tagline: 'stale' })}) j`)).stale, true, 'CAS itself still there');
  await db.exec(UP);
  assert.equal((await A(db, `select public.admin_edit_profile('nick', ${J({ tagline: 'q' })}) j`)).error, MSG);
});
