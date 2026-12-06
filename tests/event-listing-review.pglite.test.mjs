// 20261205160000_event_listing_review (DRAFT), run for real in PGlite against a stand-in of keepitil-prod (policies, trigger and function bodies as read on
// 2026-12-05). Nothing real is touched.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/event-listing-review.pglite.test.mjs
// The rollback file carries the prod definitions verbatim: the first test installs them from it and proves them by md5 (the PRECHECK's values).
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

const F = '20261205160000_event_listing_review';
const UP = rd(F + '.sql'), DOWN = rd(F + '.rollback.sql'), PRE = rd(F + '.PRECHECK.sql');
const PROD_MD5 = { get_agent_promo_events: 'd84bd7e076da293606422a51e3548c25', get_profile_events: '182b84b415acb2cf46afe2b309b59a06', trg_event_publish_fanout: 'dabfa67a3f349e23044f43a4471eef8b' };
const U = { org: '11111111-1111-4111-8111-111111111111', fan: '22222222-2222-4222-8222-222222222222', other: '33333333-3333-4333-8333-333333333333', adm: '44444444-4444-4444-8444-444444444444' };

const STANDIN = `
  create role anon nologin; create role authenticated nologin;
  create schema auth; create schema net;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  create table net.calls (id serial primary key, url text, body jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into net.calls (url, body) values (url, body) returning id::bigint $$;
  create table public.app_users (id uuid primary key, handle text);
  create table public.profile_owners (profile_slug text, owner_id uuid);
  create table public.app_admins (user_id uuid primary key);
  create table public.profile_content (id serial primary key, profile_slug text, kind text, data jsonb, created_by uuid);
  create table public.notifications (id serial primary key, user_id uuid, kind text, title text, body text, link text, event_slug text);
  create table public.follows (follower_id uuid, profile_slug text);
  create table public.app_secrets (key text primary key, value text);
  create table public.site_repairs (id serial primary key, kind text, target text, action text, detail jsonb);
  create table public.agent_promo_sources (handle text, kind text, active boolean);
  -- the helper bodies as on keepitil-prod 2026-12-05 (pg_get_functiondef)
  create function public.is_admin() returns boolean language sql stable security definer set search_path to 'public' as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()); $$;
  create function public.my_profile_slug() returns text language sql security definer set search_path to 'public' as $$ select profile_slug from public.profile_owners where owner_id = auth.uid() limit 1; $$;
  create function public.kil_err(p_code text, p_message text) returns jsonb language sql immutable set search_path to '' as $$ select jsonb_build_object('error', p_code, 'message', p_message); $$;
  create function public.kil_caller_handle() returns text language sql stable security definer set search_path to '' as $$ select a.handle from public.app_users a where a.id = auth.uid() limit 1; $$;
  create table public.events (id bigint generated always as identity primary key, slug text unique, title text, status text default 'draft', owner_handle text,
    submitted_by uuid, show_on_explore boolean not null default true, source text default 'organizer', venue text, city text, tz text default 'America/Los_Angeles',
    starts_at timestamptz, cover_url text, genres text, review_reason text, created_at timestamptz default now());
  create function public.kil_event_id_for_slug(p_slug text) returns bigint language sql stable security definer set search_path to '' as $$ select e.id from public.events e where e.slug = p_slug limit 1; $$;
  create function public.kil_row_owned(p_id bigint) returns boolean language sql stable security definer set search_path to '' as $$
    select coalesce((select e.submitted_by = auth.uid() or (e.submitted_by is null and e.owner_handle is not null and e.owner_handle = public.kil_caller_handle())
      from public.events e where e.id = p_id), false) and auth.uid() is not null; $$;
  alter table public.events enable row level security;
  grant select (id, slug, title, status, owner_handle, show_on_explore, starts_at, venue, city) on public.events to anon, authenticated;
  create policy events_owner_read on public.events for select to public using ((submitted_by = auth.uid()) or (owner_handle = my_profile_slug()) or is_admin());
  -- the prod policy before the 12-05 draft (DOWN re-creates it, so it is dropped first)
  create policy events_public_read on public.events for select to anon, authenticated using (status = 'published');
  insert into public.app_users values ('${U.org}', 'org'), ('${U.fan}', 'fan'), ('${U.other}', 'other'), ('${U.adm}', 'boss');
  insert into public.app_admins values ('${U.adm}');
  insert into public.follows values ('${U.fan}', 'org'), ('${U.fan}', 'boss');
  insert into public.app_secrets values ('push_internal_key', 'k');
  insert into public.agent_promo_sources values ('org', 'organizer', true);
  -- already live before the gate: one organizer event and one import
  insert into public.events (slug, title, status, owner_handle, submitted_by, source, venue, starts_at) values
    ('legacy-show', 'Legacy Show', 'published', 'org', '${U.org}', 'organizer', 'The Room', now() + interval '3 days'),
    ('sg-show', 'Import Show', 'published', null, null, 'seatgeek', 'Arena', now() + interval '4 days');
`;

async function fresh(applied = true) {
  const db = new PGlite();
  await db.exec(STANDIN);
  await db.exec(DOWN);                  // installs the prod fan-out, promo + profile bodies, the prod policy and trigger
  if (applied) await db.exec(UP);
  return db;
}
const sub = (db, uid) => db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`);
// a write the way the RPCs do it (SECURITY DEFINER, as the table owner) on behalf of uid
async function write(db, uid, sql, params) { await sub(db, uid); try { return await db.query(sql, params || []); } finally { await sub(db, ''); } }
async function as(db, role, uid, sql, params) {
  await db.exec(`set role ${role}`); await sub(db, uid);
  try { return await db.query(sql, params || []); } finally { await db.exec('reset role'); await sub(db, ''); }
}
const publish = (db, uid, slug, extra = {}) => write(db, uid,
  `insert into public.events (slug, title, status, owner_handle, submitted_by, venue, starts_at, show_on_explore) values ($1, $2, $3, $4, $5, 'Club', now() + interval '10 days', $6)`,
  [slug, 'T ' + slug, extra.status || 'published', extra.owner || 'org', uid, extra.listed === false ? false : true]);
const anonList = async (db) => (await as(db, 'anon', '', 'select slug from public.events order by slug')).rows.map((r) => r.slug);
const state = async (db, slug) => (await db.query('select status, listing_review, listing_note from public.events where slug = $1', [slug])).rows[0];
const rpc = async (db, role, uid, call, params) => (await as(db, role, uid, `select ${call} j`, params)).rows[0].j;
const fanned = async (db, slug) => ({
  bell: (await db.query(`select count(*)::int n from public.notifications where event_slug = $1`, [slug])).rows[0].n,
  post: (await db.query(`select count(*)::int n from public.profile_content where data->>'event_slug' = $1`, [slug])).rows[0].n,
  push: (await db.query(`select count(*)::int n from net.calls where body->>'tag' = $1`, ['evt-' + slug])).rows[0].n });

test('the rollback carries the 2026-12-05 prod definitions (md5 = PRECHECK values) and the PRECHECK is read-only and all true on them', { skip }, async () => {
  const db = await fresh(false);
  const m = Object.fromEntries((await db.query(`select proname, md5(prosrc) m from pg_proc where proname in ('get_agent_promo_events','get_profile_events','trg_event_publish_fanout')`)).rows.map((r) => [r.proname, r.m]));
  assert.deepEqual(m, PROD_MD5);
  assert.doesNotMatch(PRE.replace(/^\s*--.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''"), /\b(insert|update|delete|create|drop|alter|grant|revoke|truncate)\b/i);
  const rows = (await db.query(PRE)).rows;
  assert.equal(rows.length, 8);
  assert.deepEqual(rows.filter((r) => r.match !== true), []);
});

test('NEGATIVE CONTROL (today on prod): an organizer publish is listed to anyone at once and followers are notified, with no review', { skip }, async () => {
  const db = await fresh(false);
  await publish(db, U.org, 'new-show');
  assert.ok((await anonList(db)).includes('new-show'));
  assert.deepEqual(await fanned(db, 'new-show'), { bell: 1, post: 1, push: 1 });
});

test('the guard refuses a second run, and nothing that was live before is touched (legacy organizer event + import stay listed)', { skip }, async () => {
  const db = await fresh();
  await assert.rejects(db.exec(UP), /not the expected definition|already applied/);   // the guard stops at its first check
  await db.exec('rollback');                                   // the failed run left its own begin open: nothing from it stays
  assert.deepEqual(await anonList(db), ['legacy-show', 'sg-show']);
  assert.deepEqual((await db.query(`select slug, listing_review from public.events order by slug`)).rows, [{ slug: 'legacy-show', listing_review: null }, { slug: 'sg-show', listing_review: null }]);
  await write(db, '', `update public.events set title = 'Import Show 2', status = 'published' where slug = 'sg-show'`);   // an import refresh
  assert.equal((await state(db, 'sg-show')).listing_review, null);
});

test('publish -> in review: published and link-only, off every public list, no fan-out; the owner sees it and its state', { skip }, async () => {
  const db = await fresh();
  await publish(db, U.org, 'new-show');
  assert.deepEqual(await state(db, 'new-show'), { status: 'published', listing_review: 'pending', listing_note: null });
  assert.deepEqual(await anonList(db), ['legacy-show', 'sg-show']);
  assert.deepEqual((await as(db, 'authenticated', U.other, 'select slug from public.events order by slug')).rows.map((r) => r.slug), ['legacy-show', 'sg-show']);
  assert.deepEqual(await fanned(db, 'new-show'), { bell: 0, post: 0, push: 0 });
  assert.ok(!(await db.query('select slug from public.get_agent_promo_events()')).rows.some((r) => r.slug === 'new-show'), 'promo agent skips it');
  assert.ok(!(await as(db, 'anon', '', `select slug from public.get_profile_events('org')`)).rows.some((r) => r.slug === 'new-show'), 'public profile list skips it');
  assert.ok((await as(db, 'authenticated', U.org, `select slug from public.get_profile_events('org')`)).rows.some((r) => r.slug === 'new-show'), 'the owner still sees it');
  assert.ok((await as(db, 'authenticated', U.org, 'select slug from public.events')).rows.some((r) => r.slug === 'new-show'));
  assert.deepEqual(await rpc(db, 'authenticated', U.org, 'public.kil_my_listing_reviews()'), [{ slug: 'new-show', state: 'pending', note: null, reviewed_at: null }]);
  assert.deepEqual(await rpc(db, 'authenticated', U.other, 'public.kil_my_listing_reviews()'), []);
});

test('draft -> publish and an integrity hold -> publish both land in review; an unlisted event stays unlisted after approval', { skip }, async () => {
  const db = await fresh();
  await publish(db, U.org, 'drafty', { status: 'draft' });
  assert.equal((await state(db, 'drafty')).listing_review, null);
  await write(db, U.org, `update public.events set status = 'published' where slug = 'drafty'`);
  assert.equal((await state(db, 'drafty')).listing_review, 'pending');
  await publish(db, U.org, 'held', { status: 'review' });
  await write(db, U.org, `update public.events set status = 'published' where slug = 'held'`);
  assert.equal((await state(db, 'held')).listing_review, 'pending');
  await publish(db, U.org, 'secret', { listed: false });
  assert.equal((await state(db, 'secret')).listing_review, 'pending');
  assert.deepEqual(await rpc(db, 'authenticated', U.adm, `public.kil_admin_review_listing('secret', 'approve')`), { slug: 'secret', state: 'approved' });
  assert.ok(!(await anonList(db)).includes('secret'), 'Show on Explore off still wins');
});

test('only KEEPITIL decides: an owner write cannot approve, clear or annotate the review; anon cannot call the write / admin RPCs; a non-admin gets forbidden', { skip }, async () => {
  const db = await fresh();
  await publish(db, U.org, 'new-show');
  await write(db, U.org, `update public.events set listing_review = 'approved', listing_note = 'self', listing_reviewed_by = $1 where slug = 'new-show'`, [U.org]);
  assert.deepEqual(await state(db, 'new-show'), { status: 'published', listing_review: 'pending', listing_note: null });
  await write(db, U.org, `update public.events set listing_review = null where slug = 'new-show'`);
  assert.equal((await state(db, 'new-show')).listing_review, 'pending');
  await write(db, U.org, `insert into public.events (slug, title, status, owner_handle, submitted_by, venue, listing_review) values ('sneaky', 'S', 'published', 'org', $1, 'Club', 'approved')`, [U.org]);
  assert.equal((await state(db, 'sneaky')).listing_review, 'pending');
  assert.equal((await rpc(db, 'authenticated', U.org, `public.kil_admin_listing_queue()`)).error, 'forbidden');
  assert.equal((await rpc(db, 'authenticated', U.org, `public.kil_admin_review_listing('new-show', 'approve')`)).error, 'forbidden');
  assert.deepEqual(await rpc(db, 'anon', '', 'public.kil_my_listing_reviews()'), [], 'signed out: an empty answer (the wizard\'s "review is on" probe), never anyone\'s events');
  for (const call of [`public.kil_admin_listing_queue()`, `public.kil_admin_review_listing('new-show', 'approve')`, `public.kil_request_listing_review('new-show')`]) {
    await assert.rejects(as(db, 'anon', '', `select ${call}`), /permission denied/, call);
  }
  const priv = (await db.query(`select has_column_privilege('anon', 'public.events', 'listing_review', 'select') a, has_column_privilege('authenticated', 'public.events', 'listing_note', 'select') b`)).rows[0];
  assert.deepEqual(priv, { a: false, b: false });
});

test('approve: listed everywhere, followers notified once, push sent; the queue empties; a second approve is refused', { skip }, async () => {
  const db = await fresh();
  await publish(db, U.org, 'new-show');
  const q = await rpc(db, 'authenticated', U.adm, `public.kil_admin_listing_queue()`);
  assert.deepEqual(q.map((r) => [r.slug, r.state, r.owner_handle]), [['new-show', 'pending', 'org']]);
  assert.deepEqual(await rpc(db, 'authenticated', U.adm, `public.kil_admin_review_listing('new-show', 'approve')`), { slug: 'new-show', state: 'approved' });
  assert.deepEqual(await anonList(db), ['legacy-show', 'new-show', 'sg-show']);
  assert.deepEqual(await fanned(db, 'new-show'), { bell: 1, post: 1, push: 1 });
  assert.ok((await db.query('select slug from public.get_agent_promo_events()')).rows.some((r) => r.slug === 'new-show'));
  const r = (await db.query(`select listing_reviewed_by::text by, listing_reviewed_at is not null at from public.events where slug = 'new-show'`)).rows[0];
  assert.deepEqual(r, { by: U.adm, at: true });
  assert.deepEqual(await rpc(db, 'authenticated', U.adm, `public.kil_admin_listing_queue()`), []);
  assert.equal((await rpc(db, 'authenticated', U.adm, `public.kil_admin_review_listing('new-show', 'approve')`)).error, 'already_approved');
  await write(db, U.org, `update public.events set title = 'Edited' where slug = 'new-show'`);   // an edit after approval neither re-gates nor re-notifies
  assert.equal((await state(db, 'new-show')).listing_review, 'approved');
  assert.deepEqual(await fanned(db, 'new-show'), { bell: 1, post: 1, push: 1 });
});

test('reject: needs a note, stays link-only, the owner reads the note and can ask again; nobody else can', { skip }, async () => {
  const db = await fresh();
  await publish(db, U.org, 'new-show');
  assert.equal((await rpc(db, 'authenticated', U.adm, `public.kil_admin_review_listing('new-show', 'reject', '  ')`)).error, 'note_required');
  assert.equal((await rpc(db, 'authenticated', U.adm, `public.kil_admin_review_listing('new-show', 'reject', $1)`, ['x'.repeat(501)])).error, 'note_too_long');
  assert.deepEqual(await rpc(db, 'authenticated', U.adm, `public.kil_admin_review_listing('new-show', 'reject', 'Add the real venue address.')`), { slug: 'new-show', state: 'rejected' });
  assert.ok(!(await anonList(db)).includes('new-show'));
  assert.deepEqual(await fanned(db, 'new-show'), { bell: 0, post: 0, push: 0 });
  const mine = await rpc(db, 'authenticated', U.org, 'public.kil_my_listing_reviews()');
  assert.equal(mine[0].state, 'rejected'); assert.equal(mine[0].note, 'Add the real venue address.');
  assert.equal((await rpc(db, 'authenticated', U.other, `public.kil_request_listing_review('new-show')`)).error, 'forbidden');
  assert.deepEqual(await rpc(db, 'authenticated', U.org, `public.kil_request_listing_review('new-show')`), { slug: 'new-show', state: 'pending' });
  assert.equal((await rpc(db, 'authenticated', U.org, `public.kil_request_listing_review('new-show')`)).error, 'not_rejected');
  assert.deepEqual((await rpc(db, 'authenticated', U.adm, `public.kil_admin_listing_queue()`)).map((r) => r.slug), ['new-show']);
  assert.equal((await rpc(db, 'authenticated', U.adm, `public.kil_admin_review_listing('legacy-show', 'reject', 'n')`)).error, 'not_in_review');
  assert.equal((await rpc(db, 'authenticated', U.adm, `public.kil_admin_review_listing('nope', 'approve')`)).error, 'not_found');
  assert.equal((await rpc(db, 'authenticated', U.adm, `public.kil_admin_listing_queue('everything')`)).error, 'bad_state');
});

test("an admin's own event is approved at once and fans out (the team is the reviewer)", { skip }, async () => {
  const db = await fresh();
  await publish(db, U.adm, 'team-show', { owner: 'boss' });
  assert.equal((await state(db, 'team-show')).listing_review, 'approved');
  assert.ok((await anonList(db)).includes('team-show'));
  assert.equal((await fanned(db, 'team-show')).bell, 1);
});

test('rollback: prod bodies, trigger and policy back (same md5), columns and RPCs gone; the migration re-applies', { skip }, async () => {
  const db = await fresh();
  await publish(db, U.org, 'new-show');
  const changed = Object.fromEntries((await db.query(`select proname, md5(prosrc) m from pg_proc where proname in ('get_agent_promo_events','get_profile_events','trg_event_publish_fanout')`)).rows.map((r) => [r.proname, r.m]));
  for (const k of Object.keys(PROD_MD5)) assert.notEqual(changed[k], PROD_MD5[k], k + ' really changes');
  await db.exec(DOWN);
  const back = Object.fromEntries((await db.query(`select proname, md5(prosrc) m from pg_proc where proname in ('get_agent_promo_events','get_profile_events','trg_event_publish_fanout')`)).rows.map((r) => [r.proname, r.m]));
  assert.deepEqual(back, PROD_MD5);
  assert.deepEqual((await db.query(PRE)).rows.filter((r) => r.match !== true), [], 'the PRECHECK is all true again');
  assert.ok((await anonList(db)).includes('new-show'), 'as the rollback header warns: a pending event becomes listed');
  await db.exec(UP);
  await publish(db, U.org, 'after');
  assert.equal((await state(db, 'after')).listing_review, 'pending');
});
