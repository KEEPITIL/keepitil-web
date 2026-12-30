// Follow push consent (20261230180000, DRAFT): push for a followed profile is its own yes (follows.notify_push), never implied by Follow.
// Run for real in PGlite on a stand-in of the prod tables, starting from the #752 escape body (md5 f5225773…, restored byte for byte by
// this migration's own rollback file).   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/follow-push-consent.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'supabase', 'migrations', f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const UP = rd('20261230180000_follow_push_consent.sql'), RB = rd('20261230180000_follow_push_consent.rollback.sql');
const OLD = 'f5225773d1a67bb8643ae982a5b2c7df', NEW = 'c526a101222e36f5743b78e0b17c629f';
const PREV = (() => { const a = RB.indexOf('CREATE OR REPLACE FUNCTION public.trg_event_publish_fanout()'); return RB.slice(a, RB.indexOf('end $function$;', a) + 'end $function$;'.length); })();
const YES = '11111111-1111-1111-1111-111111111111', NO = '22222222-2222-2222-2222-222222222222', OTHER = '33333333-3333-3333-3333-333333333333';
const STANDIN = `
  do $r$ begin create role anon; exception when duplicate_object then null; end $r$;
  do $r$ begin create role authenticated; exception when duplicate_object then null; end $r$;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create schema net;
  create table net.calls (id bigint generated always as identity primary key, url text, body jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into net.calls (url, body) values (url, body) returning id $$;
  create table public.events (id bigint generated always as identity primary key, slug text, title text, venue text, starts_at timestamptz, tz text, cover_url text,
    owner_handle text, status text, listing_review text, source text);
  create table public.follows (profile_slug text, follower_id uuid, created_at timestamptz default now(), primary key (profile_slug, follower_id));
  create table public.notifications (id bigint generated always as identity primary key, user_id uuid, kind text, title text, body text, link text, event_slug text, read boolean default false, created_at timestamptz default now());
  create table public.profile_content (id bigint generated always as identity primary key, profile_slug text, kind text, data jsonb, created_by uuid);
  create table public.site_repairs (id bigint generated always as identity primary key, kind text, target text, action text, detail jsonb);
  create table public.app_secrets (key text primary key, value text);
  insert into public.app_secrets values ('push_internal_key', 'test-internal');
  insert into public.follows (profile_slug, follower_id) values ('dj-host', '${YES}'), ('dj-host', '${NO}'), ('other-host', '${OTHER}');
`;
async function db() {
  const pg = new PGlite(); await pg.exec(STANDIN); await pg.exec(PREV);
  await pg.exec(`create trigger event_publish_fanout after insert or update of status, listing_review on public.events for each row execute function trg_event_publish_fanout();`);
  return pg;
}
const md5 = async (pg) => (await pg.query(`select md5(prosrc) m from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure`)).rows[0].m;
const publish = (pg, slug, host = 'dj-host') => pg.query(`insert into public.events (slug, title, venue, starts_at, tz, owner_handle, status) values ($1, 'Night', 'Hall', '2027-01-09T04:00:00Z', 'America/Los_Angeles', $2, 'published')`, [slug, host]);
const as = (pg, uid) => pg.exec(`select set_config('test.uid', '${uid || ''}', false)`);
const push = (pg, slug, on) => pg.query(`select public.kil_follow_push($1, $2) v`, [slug, on]).then((r) => r.rows[0].v);
const calls = async (pg) => (await pg.query(`select body from net.calls order by id`)).rows.map((r) => r.body);

test('before: the #752 body pushes to EVERY newly notified follower (Follow implied push)', { skip }, async () => {
  const pg = await db(); assert.equal(await md5(pg), OLD);
  await publish(pg, 'e1');
  assert.deepEqual([...(await calls(pg))[0].user_ids].sort(), [YES, NO].sort());
});
test('after: the bell still goes to every follower; push only to followers who said yes; nobody said yes = no push call at all', { skip }, async () => {
  const pg = await db(); await pg.exec(UP); assert.equal(await md5(pg), NEW);
  assert.equal((await pg.query(`select count(*)::int n from follows where notify_push`)).rows[0].n, 0, 'everyone starts at no');
  await publish(pg, 'e1');
  assert.equal((await pg.query(`select count(*)::int n from notifications where event_slug = 'e1'`)).rows[0].n, 2, 'bell for both followers');
  assert.deepEqual(await calls(pg), [], 'nobody opted in: push-send is not called');
  const rep = (await pg.query(`select detail from site_repairs order by id desc limit 1`)).rows[0].detail; assert.equal(rep.followers_notified, 2);
  await as(pg, YES); assert.equal(await push(pg, 'dj-host', true), true);
  await publish(pg, 'e2');
  const c = await calls(pg); assert.equal(c.length, 1); assert.deepEqual(c[0].user_ids, [YES]); assert.equal(c[0].url, '/event?e=e2');
  assert.equal((await pg.query(`select count(*)::int n from notifications where event_slug = 'e2'`)).rows[0].n, 2);
});
test('kil_follow_push: the caller\'s OWN row only; read with null; not following or signed out = null; nothing else changes', { skip }, async () => {
  const pg = await db(); await pg.exec(UP);
  await as(pg, null); assert.equal(await push(pg, 'dj-host', true), null, 'signed out');
  await as(pg, OTHER); assert.equal(await push(pg, 'dj-host', true), null, 'does not follow dj-host: no row is created');
  assert.equal((await pg.query(`select count(*)::int n from follows where profile_slug = 'dj-host' and follower_id = '${OTHER}'`)).rows[0].n, 0);
  await as(pg, NO); assert.equal(await push(pg, 'dj-host', null), false); assert.equal(await push(pg, 'dj-host', true), true); assert.equal(await push(pg, 'dj-host', null), true);
  const rows = (await pg.query(`select follower_id, notify_push from follows where profile_slug = 'dj-host' order by follower_id`)).rows;
  assert.deepEqual(rows.map((r) => [r.follower_id, r.notify_push]), [[YES, false], [NO, true]], 'only the caller\'s row moved');
  const acl = (await pg.query(`select proacl::text a, prosecdef from pg_proc where proname = 'kil_follow_push'`)).rows[0];
  assert.equal(acl.prosecdef, true); assert.match(acl.a, /authenticated=X/); assert.doesNotMatch(acl.a, /anon=X|(^|[{,])=X/);
});
test('prechecks: refuses a body that is not the #752 one and changes nothing; rollback restores f5225773… and drops the column + function; up/down/up', { skip }, async () => {
  const pg = await db(); await pg.exec(`create or replace function public.trg_event_publish_fanout() returns trigger language plpgsql as $f$ begin return new; end $f$;`);
  await assert.rejects(pg.exec(UP), /not the #752 escape body/); await pg.exec('rollback');
  assert.equal((await pg.query(`select count(*)::int n from information_schema.columns where table_name = 'follows' and column_name = 'notify_push'`)).rows[0].n, 0, 'no column added');
  const p2 = await db(); await p2.exec(UP); await p2.exec(RB); assert.equal(await md5(p2), OLD);
  assert.equal((await p2.query(`select count(*)::int n from information_schema.columns where table_name = 'follows' and column_name = 'notify_push'`)).rows[0].n, 0);
  assert.equal((await p2.query(`select count(*)::int n from pg_proc where proname = 'kil_follow_push'`)).rows[0].n, 0);
  await p2.exec(UP); assert.equal(await md5(p2), NEW);
  await assert.rejects((async () => { const p3 = await db(); await p3.exec(RB); })(), /not the 20261230180000 body/);
});
test('the trigger change is only the push recipients: every other line of the body is unchanged', () => {
  const body = (s) => { const a = s.indexOf('CREATE OR REPLACE FUNCTION public.trg_event_publish_fanout()'); return s.slice(a, s.indexOf('end $function$;', a)).split('\n'); };
  const a = body(UP), b = body(PREV + '\n');
  const added = a.filter((l) => !b.includes(l)), removed = b.filter((l) => !a.includes(l));
  assert.deepEqual(removed.map((l) => l.trim()), ["select coalesce(array_agg(user_id),'{}'), count(*) into v_uids, n_notified from ins;", '-- (e) web push to those same users (async; opt-in + pruning enforced inside push-send)', 'if n_notified > 0 then']);
  assert.equal(added.length, 5);
});
