// 20261205140000_event_policies (DRAFT), run for real in PGlite against a stand-in of keepitil-prod's events tables. Nothing real is touched.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/event-policies.pglite.test.mjs
// The rollback file carries the 2026-12-05 prod bodies verbatim: the first test proves it by md5 (the same values the PRECHECK reads on prod).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIG = path.join(here, '..', 'supabase', 'migrations');
const rd = (f) => fs.readFileSync(path.join(MIG, f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';

const UP = rd('20261205140000_event_policies.sql');
const DOWN = rd('20261205140000_event_policies.rollback.sql');
const PROD_MD5 = { events_apply_extras: '9a7740d43b4d16f7ee369fa6f5eea9c7', get_event_for_edit: 'd90d8f00d7d0c54c131073fd35c574ad' };
const U = { owner: '11111111-1111-1111-1111-111111111111', other: '22222222-2222-2222-2222-222222222222', adm: '99999999-9999-9999-9999-999999999999' };

const STANDIN = `
  create role anon nologin; create role authenticated nologin;
  create schema auth; create schema extensions;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function extensions.gen_salt(text) returns text language sql as $$ select 'salt' $$;
  create function extensions.crypt(text, text) returns text language sql as $$ select md5($1) $$;
  create table public.app_users (id uuid primary key, handle text);
  create function public.is_admin() returns boolean language sql stable security definer as $$ select coalesce(current_setting('request.jwt.claim.sub', true), '') = '${U.adm}' $$;
  create table public.events (
    id bigint generated always as identity primary key, slug text not null unique, owner_handle text, title text not null, tagline text, description text, venue text,
    city text, starts_at timestamptz, ends_at timestamptz, cover_url text, genres text, status text not null default 'draft', reg_questions jsonb,
    show_lineup boolean not null default true, show_gallery boolean not null default true, show_feed boolean not null default true, series_id uuid,
    tz text not null default 'America/Los_Angeles', end_time_public boolean not null default true, waitlist_enabled boolean not null default false,
    hide_guest_count boolean not null default false, show_on_explore boolean not null default true, event_password_hash text, spotify_url text, youtube_url text,
    title_font text, accent_color text, features jsonb, gallery jsonb);
  grant usage on schema public to anon, authenticated;
  grant select (id, slug, title, status) on public.events to anon, authenticated;
  create table public.ticket_tiers (id bigint generated always as identity primary key, event_id bigint, name text, description text, price_cents int, qty_total int,
    sales_start timestamptz, sales_end timestamptz, show_qty boolean default false, sort int);
  create table public.event_orders (id bigint generated always as identity primary key, event_id bigint, status text);
  insert into public.app_users values ('${U.owner}', 'tuitea'), ('${U.other}', 'someone');
  insert into public.events (slug, owner_handle, title, status, starts_at, spotify_url) values
    ('pub', 'tuitea', 'Published show', 'published', now() + interval '7 days', 'https://open.spotify.com/keep'),
    ('drf', 'tuitea', 'Draft show', 'draft', now() + interval '9 days', null);
`;

async function fresh() {
  const db = new PGlite();
  await db.exec(STANDIN);
  await db.exec(DOWN);                       // installs the prod bodies (and is a no-op for the absent columns / RPC)
  return db;
}
const as = (db, uid) => db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`);
const md5s = async (db) => Object.fromEntries((await db.query(`select proname, md5(prosrc) m from pg_proc where proname in ('events_apply_extras','get_event_for_edit')`)).rows.map((r) => [r.proname, r.m]));
const row = async (db, slug) => (await db.query(`select age_policy, refund_policy, online_url, spotify_url from public.events where slug = $1`, [slug])).rows[0];
const extras = (db, slug, ev) => db.query(`select public.events_apply_extras((select id from public.events where slug = $1), $2::jsonb)`, [slug, JSON.stringify(ev)]);

test('the rollback bodies are the 2026-12-05 prod bodies (md5 = the PRECHECK values)', { skip }, async () => {
  const db = await fresh();
  assert.deepEqual(await md5s(db), PROD_MD5);
});

test('apply: valid values are stored, a bad value becomes NULL, an absent key leaves the column alone, old keys still work', { skip }, async () => {
  const db = await fresh(); await db.exec(UP);
  await extras(db, 'pub', { age_policy: '21_plus', refund_policy: '7_days', online_url: '  https://stream.example.com/live  ', spotify_url: 'https://open.spotify.com/new' });
  assert.deepEqual(await row(db, 'pub'), { age_policy: '21_plus', refund_policy: '7_days', online_url: 'https://stream.example.com/live', spotify_url: 'https://open.spotify.com/new' });
  await extras(db, 'pub', { title_font: 'x' });                                               // no policy keys: unchanged
  assert.equal((await row(db, 'pub')).refund_policy, '7_days');
  await extras(db, 'pub', { age_policy: 'kids', refund_policy: 'always', online_url: 'http://insecure.example.com' });
  assert.deepEqual(await row(db, 'pub'), { age_policy: null, refund_policy: null, online_url: null, spotify_url: 'https://open.spotify.com/new' });
  await extras(db, 'pub', { online_url: 'https://a.example.com/has space', age_policy: '18_plus' });
  const r = await row(db, 'pub'); assert.equal(r.online_url, null); assert.equal(r.age_policy, '18_plus');
  await assert.rejects(db.query(`update public.events set refund_policy = 'forever' where slug = 'pub'`), /events_refund_policy_chk/);
  await assert.rejects(db.query(`update public.events set online_url = 'javascript:alert(1)' where slug = 'pub'`), /events_online_url_chk/);
});

test('edit form: the owner gets the three fields back; another account gets nothing', { skip }, async () => {
  const db = await fresh(); await db.exec(UP);
  await extras(db, 'drf', { age_policy: 'all_ages', refund_policy: 'none', online_url: 'https://x.example.com' });
  await as(db, U.owner);
  const ev = (await db.query(`select public.get_event_for_edit('drf') j`)).rows[0].j.ev;
  assert.deepEqual([ev.age_policy, ev.refund_policy, ev.online_url, ev.title], ['all_ages', 'none', 'https://x.example.com', 'Draft show']);
  await as(db, U.other);
  assert.equal((await db.query(`select public.get_event_for_edit('drf') j`)).rows[0].j, null);
});

test('event page RPC: published is public; a draft is owner/admin only; unknown slug is NULL; browsers may read the new columns', { skip }, async () => {
  const db = await fresh(); await db.exec(UP);
  await extras(db, 'pub', { age_policy: '18_plus', refund_policy: '24_hours' });
  await extras(db, 'drf', { age_policy: '21_plus' });
  const pol = async (slug) => (await db.query(`select public.get_event_policies($1) j`, [slug])).rows[0].j;
  await as(db, '');
  assert.deepEqual(await pol('pub'), { age_policy: '18_plus', refund_policy: '24_hours', online_url: null });
  assert.equal(await pol('drf'), null);
  assert.equal(await pol('nope'), null);
  await as(db, U.owner); assert.equal((await pol('drf')).age_policy, '21_plus');
  await as(db, U.adm); assert.equal((await pol('drf')).age_policy, '21_plus');
  await as(db, U.other); assert.equal(await pol('drf'), null);
  const priv = (await db.query(`select has_column_privilege('anon', 'public.events', 'refund_policy', 'select') a, has_column_privilege('anon', 'public.events', 'event_password_hash', 'select') h,
    has_function_privilege('anon', 'public.get_event_policies(text)', 'execute') f, has_column_privilege('anon', 'public.events', 'refund_policy', 'update') u`)).rows[0];
  assert.deepEqual(priv, { a: true, h: false, f: true, u: false });
});

test('rollback: prod bodies back (same md5), RPC and columns gone; the migration can be re-applied', { skip }, async () => {
  const db = await fresh(); await db.exec(UP);
  assert.notDeepEqual(await md5s(db), PROD_MD5, 'the migration really changes both bodies');
  await db.exec(DOWN);
  assert.deepEqual(await md5s(db), PROD_MD5);
  const left = (await db.query(`select count(*)::int n from information_schema.columns where table_name = 'events' and column_name in ('age_policy','refund_policy','online_url')`)).rows[0].n;
  assert.equal(left, 0);
  assert.equal((await db.query(`select count(*)::int n from pg_proc where proname = 'get_event_policies'`)).rows[0].n, 0);
  await db.exec(UP); await extras(db, 'pub', { age_policy: '21_plus' }); assert.equal((await row(db, 'pub')).age_policy, '21_plus');
});

test('NEGATIVE CONTROL: before the migration the wizard keys are silently dropped (why the form waits for the SQL)', { skip }, async () => {
  const db = await fresh();
  await extras(db, 'pub', { age_policy: '21_plus', spotify_url: 'https://open.spotify.com/z' });
  const cols = (await db.query(`select column_name from information_schema.columns where table_name = 'events' and column_name = 'age_policy'`)).rows;
  assert.equal(cols.length, 0);
  assert.equal((await db.query(`select spotify_url from public.events where slug = 'pub'`)).rows[0].spotify_url, 'https://open.spotify.com/z');
});
