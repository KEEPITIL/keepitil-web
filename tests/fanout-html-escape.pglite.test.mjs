// Fanout feed html escape (20261230160000, DRAFT): the host's auto "Tickets are live" post HTML-escapes the event title, venue and slug.
// Run for real in PGlite on a stand-in of the prod tables, starting from the body live on prod (20261230140000, md5 2e8b759c…).
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/fanout-html-escape.pglite.test.mjs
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
const UP = rd('20261230160000_fanout_html_escape.sql'), RB = rd('20261230160000_fanout_html_escape.rollback.sql');
const OLD = '2e8b759c46d2edbc94709f83862e4e17', NEW = 'f5225773d1a67bb8643ae982a5b2c7df';
// the live body today is the one 20261230140000 created: take it from that file, exactly
const PREV = (() => { const s = rd('20261230140000_follow_fanout_link.sql'); const a = s.indexOf('CREATE OR REPLACE FUNCTION public.trg_event_publish_fanout()'); return s.slice(a, s.indexOf('end $function$;', a) + 'end $function$;'.length); })();
const F1 = '11111111-1111-1111-1111-111111111111';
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
  insert into public.follows (profile_slug, follower_id) values ('dj-host', '${F1}');
`;
async function db() {
  const pg = new PGlite(); await pg.exec(STANDIN); await pg.exec(PREV);
  await pg.exec(`create trigger event_publish_fanout after insert or update of status, listing_review on public.events for each row execute function trg_event_publish_fanout();`);
  return pg;
}
const md5 = async (pg) => (await pg.query(`select md5(prosrc) m from pg_proc where oid = 'public.trg_event_publish_fanout()'::regprocedure`)).rows[0].m;
const publish = (pg, slug, title, venue) => pg.query(`insert into public.events (slug, title, venue, starts_at, tz, owner_handle, status) values ($1, $2, $3, '2027-01-09T04:00:00Z', 'America/Los_Angeles', 'dj-host', 'published')`, [slug, title, venue]);
const html = async (pg) => (await pg.query(`select data->>'html' h from public.profile_content order by id desc limit 1`)).rows[0].h;

test('the stand-in starts on the body live on prod (md5 2e8b759c…), which puts the title and venue in raw', { skip }, async () => {
  const pg = await db(); assert.equal(await md5(pg), OLD);
  await publish(pg, 'n1', '<img src=x onerror=alert(1)>', 'Bar & "Grill"');
  assert.match(await html(pg), /<img src=x onerror=alert\(1\)>/);
});
test('after the migration: title, venue and slug are HTML-escaped in the feed post; bell and push stay plain text with the same link', { skip }, async () => {
  const pg = await db(); await pg.exec(UP); assert.equal(await md5(pg), NEW);
  await publish(pg, 'n2', `<img src=x onerror=alert(1)> Rock & Roll's "Night"`, '<b>Bar</b> & Grill');
  const h = await html(pg);
  assert.ok(h.includes(`&lt;img src=x onerror=alert(1)&gt; Rock &amp; Roll&#39;s &quot;Night&quot; — &lt;b&gt;Bar&lt;/b&gt; &amp; Grill. Tickets are live.`), h);
  assert.doesNotMatch(h, /<img|<b>/); assert.match(h, /href="\/event\?e=n2"/);
  const n = (await pg.query(`select title, body, link from public.notifications`)).rows[0];
  assert.equal(n.title, `<img src=x onerror=alert(1)> Rock & Roll's "Night"`, 'the bell title is text, the page renders it as text'); assert.equal(n.link, '/event?e=n2');
  assert.equal((await pg.query(`select body from net.calls`)).rows[0].body.url, '/event?e=n2');
  // a null venue / title still builds the post
  await publish(pg, 'n3', null, null); assert.match(await html(pg), /intro-text"> — \. Tickets are live\./);
});
test('prechecks: refuses an unexpected body and leaves it untouched; rollback restores 2e8b759c… byte for byte; up / down / up works', { skip }, async () => {
  const pg = await db(); await pg.exec(`create or replace function public.trg_event_publish_fanout() returns trigger language plpgsql as $f$ begin return new; end $f$;`);
  const before = await md5(pg);
  await assert.rejects(pg.exec(UP), /not the expected 20261230140000 body/); await pg.exec('rollback');
  assert.equal(await md5(pg), before);
  const p2 = await db(); await p2.exec(UP); await p2.exec(RB); assert.equal(await md5(p2), OLD); await p2.exec(UP); assert.equal(await md5(p2), NEW);
  await assert.rejects((async () => { const p3 = await db(); await p3.exec(RB); })(), /not the 20261230160000 body/);
});
test('the draft is marked NOT APPLIED, has a rollback, sends no email and changes only the html line', () => {
  assert.match(UP, /DRAFT — NOT APPLIED/); assert.match(RB, /ROLLBACK for 20261230160000/);
  assert.doesNotMatch(UP + RB, /send-email|resend|sendgrid|mailgun|smtp|digest/i);
  const body = (s) => { const a = s.indexOf('CREATE OR REPLACE FUNCTION'); return s.slice(a, s.indexOf('end $function$;', a)).split('\n'); };
  const a = body(UP), b = body(PREV + '\n');
  assert.equal(a.length, b.length); const diff = a.filter((l, i) => l !== b[i]); assert.equal(diff.length, 1); assert.match(diff[0], /'html'/);
});
