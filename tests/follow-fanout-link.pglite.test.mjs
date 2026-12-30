// Follower fanout link (20261230140000, DRAFT): run for real in PGlite on a stand-in of the prod tables. A follower of the host gets ONE
// bell notification linking /event?e=<slug> (was /v31/event.html), the push body carries the same link, nothing reaches non-followers,
// the md5 prechecks refuse a body that is not the expected one, and the rollback restores the old body byte for byte.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/follow-fanout-link.pglite.test.mjs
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
const UP = rd('20261230140000_follow_fanout_link.sql'), RB = rd('20261230140000_follow_fanout_link.rollback.sql');
// the live body today is the one 20261205160000 created: take it from that file, exactly
const PREV = (() => { const s = rd('20261205160000_event_listing_review.sql'); const a = s.indexOf('CREATE OR REPLACE FUNCTION public.trg_event_publish_fanout()'); return s.slice(a, s.indexOf('end $function$;', a) + 'end $function$;'.length); })();
const F1 = '11111111-1111-1111-1111-111111111111', F2 = '22222222-2222-2222-2222-222222222222', X = '33333333-3333-3333-3333-333333333333';
const STANDIN = `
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
  insert into public.follows (profile_slug, follower_id) values ('dj-host', '${F1}'), ('dj-host', '${F2}'), ('someone-else', '${X}');
`;
async function db() {
  const pg = new PGlite(); await pg.exec(STANDIN); await pg.exec(PREV);
  await pg.exec(`create trigger event_publish_fanout after insert or update of status, listing_review on public.events for each row execute function trg_event_publish_fanout();`);
  return pg;
}
const md5 = async (pg) => (await pg.query(`select md5(prosrc) m from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure`)).rows[0].m;
const publish = (pg, slug) => pg.query(`insert into public.events (slug, title, venue, starts_at, tz, owner_handle, status) values ($1, 'Night', 'The Club', '2027-01-09T04:00:00Z', 'America/Los_Angeles', 'dj-host', 'published')`, [slug]);

test('the stand-in starts on the prod body (md5 70ffbcb7…), which still links /v31/event.html', { skip }, async () => {
  const pg = await db(); assert.equal(await md5(pg), '70ffbcb7fa3da32f04799617f35cdfa7');
  await publish(pg, 'old-night');
  assert.deepEqual((await pg.query(`select distinct link from public.notifications`)).rows.map((r) => r.link), ['/v31/event.html?e=old-night']);
});
test('after the migration: each follower of the host gets one bell linking /event?e=<slug>; push uses the same link; non-followers get nothing', { skip }, async () => {
  const pg = await db(); await pg.exec(UP); assert.equal(await md5(pg), '2e8b759c46d2edbc94709f83862e4e17');
  await publish(pg, 'new-night');
  const n = (await pg.query(`select user_id, kind, link from public.notifications order by user_id`)).rows;
  assert.deepEqual(n.map((r) => [r.user_id, r.kind, r.link]), [[F1, 'event_published', '/event?e=new-night'], [F2, 'event_published', '/event?e=new-night']]);
  const calls = (await pg.query(`select body from net.calls`)).rows;
  assert.equal(calls.length, 1); assert.equal(calls[0].body.url, '/event?e=new-night'); assert.deepEqual(calls[0].body.user_ids.sort(), [F1, F2]);
  assert.match((await pg.query(`select data->>'html' h from public.profile_content`)).rows[0].h, /href="\/event\?e=new-night"/);
  // idempotent: re-publishing (status flip) adds no second bell
  await pg.exec(`update public.events set status = 'draft' where slug = 'new-night'; update public.events set status = 'published' where slug = 'new-night';`);
  assert.equal((await pg.query(`select count(*)::int c from public.notifications`)).rows[0].c, 2);
  assert.doesNotMatch(UP, /v31\/event\.html\?e='\|\|new\.slug/, 'no old link left in the new body');
});
test('prechecks: the migration refuses to run over an unexpected body, and leaves it untouched', { skip }, async () => {
  const pg = await db(); await pg.exec(`create or replace function public.trg_event_publish_fanout() returns trigger language plpgsql as $f$ begin return new; end $f$;`);
  const before = await md5(pg);
  await assert.rejects(pg.exec(UP), /not the expected 20261205160000 body/); await pg.exec('rollback');   // the script's own transaction is left aborted, as in psql
  assert.equal(await md5(pg), before);
});
test('rollback: restores the 20261205160000 body byte for byte (md5 70ffbcb7…); up / down / up works', { skip }, async () => {
  const pg = await db(); await pg.exec(UP); await pg.exec(RB); assert.equal(await md5(pg), '70ffbcb7fa3da32f04799617f35cdfa7');
  await pg.exec(UP); assert.equal(await md5(pg), '2e8b759c46d2edbc94709f83862e4e17');
  await assert.rejects((async () => { const p2 = await db(); await p2.exec(RB); })(), /not the 20261230140000 body/, 'rollback refuses to run before the migration');
});
test('the draft is marked NOT APPLIED, has a rollback, and sends no email', () => {
  assert.match(UP, /DRAFT — NOT APPLIED/); assert.match(RB, /ROLLBACK for 20261230140000/);
  assert.doesNotMatch(UP + RB, /send-email|resend|sendgrid|mailgun|smtp|digest/i);
  assert.equal((UP.match(/\/event\?e='\|\|new\.slug/g) || []).length, 3);
});
