// G15 DRAFT migration 20261205120000_attendee_email, run for real in PGlite on a stand-in of the prod tables (same shapes as door-guestlist.pglite).
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/attendee-email.pglite.test.mjs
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
const UP = rd('20261205120000_attendee_email.sql'), RB = rd('20261205120000_attendee_email.rollback.sql'), PRE = rd('20261205120000_attendee_email.PRECHECK.sql');
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
const STANDIN = `
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table public.app_users (id uuid primary key, handle text);
  create table public.events (id bigint generated always as identity primary key, slug text unique, owner_handle text, submitted_by uuid, title text, starts_at timestamptz, tz text);
  create table public.event_orders (id bigint generated always as identity primary key, event_id bigint, qty int, status text, buyer_email text);
  create table public.event_registrations (id bigint generated always as identity primary key, event_id bigint, buyer_name text, buyer_email text, created_at timestamptz default now());
  create function public.kil_err(p_code text, p_message text) returns jsonb language sql immutable as $$ select jsonb_build_object('error', p_code, 'message', p_message) $$;
  create function public.kil_event_id_for_slug(p_slug text) returns bigint language sql stable security definer as $$ select id from public.events where slug = p_slug limit 1 $$;
  create function public.kil_row_owned(p_id bigint) returns boolean language sql stable security definer as $$
    select coalesce((select e.submitted_by = auth.uid() or (e.owner_handle is not null and e.owner_handle = (select handle from public.app_users where id = auth.uid())) from public.events e where e.id = p_id), false) and auth.uid() is not null $$;
  insert into public.app_users values ('${A}', 'alice'), ('${B}', 'bob');
  insert into public.events (slug, owner_handle, submitted_by, title, starts_at) values ('night', 'alice', '${A}', 'Night', now() + interval '7 days'), ('bobs', 'bob', '${B}', 'Bobs', now()), ('empty', 'alice', '${A}', 'Empty', now());
  insert into public.event_orders (event_id, qty, status, buyer_email) values
    (1, 2, 'paid', 'Pat@X.test'), (1, 1, 'paid', ' pat@x.test '), (1, 1, 'pending', 'pend@x.test'), (1, 1, 'refunded', 'ref@x.test'), (1, 1, 'paid', 'not-an-email'), (1, 1, 'paid', null),
    (2, 1, 'paid', 'sam@x.test');
  insert into public.event_registrations (event_id, buyer_name, buyer_email) values (1, 'Rae', 'rae@x.test'), (1, 'Anon', null), (2, 'Other', 'other@x.test');
  create role authenticated nologin; create role anon nologin; grant usage on schema public, auth to authenticated, anon; grant select on all tables in schema public to authenticated, anon;
  create role service_role nologin bypassrls; grant usage on schema public, auth to service_role;
  -- what Supabase does: every NEW table in public is granted to anon + authenticated (the migration must take that back)
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;   -- and every new function (the migration revokes what must not be public)
`;
async function fresh() { const db = new PGlite(); await db.exec(STANDIN); await db.exec(UP); await db.exec('grant all on all tables in schema public to service_role'); return db; }
async function call(db, who, fn, args) {
  await db.exec('reset role');
  await db.exec(`select set_config('request.jwt.claim.sub', '${who === 'anon' || who === 'service' ? '' : who || ''}', false)`);
  await db.exec(who === 'anon' ? 'set role anon' : who === 'service' ? 'set role service_role' : 'set role authenticated');
  try { const r = await db.query(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args); return r.rows[0].r; } finally { await db.exec('reset role'); }
}
const prep = (db, who, slug, s = 'Doors at 9', b = 'See you tonight, bring your ticket.') => call(db, who, 'kil_attendee_email_prepare', [slug, s, b]);

test('owner gets exactly the attendees: paid orders + RSVPs, lower-cased, de-duplicated; no pending/refunded/invalid/other events', { skip }, async () => {
  const db = await fresh();
  const r = await prep(db, A, 'night');
  assert.equal(r.ok, true); assert.deepEqual(r.recipients, ['pat@x.test', 'rae@x.test']);
  assert.equal(r.event.title, 'Night'); assert.equal(r.event.owner_handle, 'alice'); assert.equal(r.event.tz, 'America/Los_Angeles');
  const row = (await db.query('select recipients, status, sender::text from public.organizer_email_sends')).rows[0];
  assert.deepEqual(row, { recipients: 2, status: 'queued', sender: A });
  assert.deepEqual(await call(db, A, 'kil_attendee_email_count', ['night']), { ok: true, recipients: 2 });
});
test('another organizer, signed-out and anon are refused; anon cannot even execute', { skip }, async () => {
  const db = await fresh();
  assert.equal((await prep(db, B, 'night')).error, 'forbidden');
  assert.equal((await prep(db, '', 'night')).error, 'not_authenticated');
  assert.equal((await call(db, B, 'kil_attendee_email_count', ['night'])).error, 'forbidden');
  await assert.rejects(prep(db, 'anon', 'night'), /permission denied/);
  assert.equal((await db.query('select count(*)::int n from public.organizer_email_sends')).rows[0].n, 0);
});
test('subject and message limits; a header-injection subject is refused', { skip }, async () => {
  const db = await fresh();
  assert.equal((await prep(db, A, 'night', 'Hi')).error, 'bad_subject');
  assert.equal((await prep(db, A, 'night', 'Doors\r\nBcc: x@y.z')).error, 'bad_subject');
  assert.equal((await prep(db, A, 'night', 'x'.repeat(121))).error, 'bad_subject');
  assert.equal((await prep(db, A, 'night', 'Doors at 9', 'short')).error, 'bad_body');
  assert.equal((await prep(db, A, 'night', 'Doors at 9', 'x'.repeat(5001))).error, 'bad_body');
  assert.equal((await prep(db, A, 'empty')).error, 'no_recipients');
});
test('rate limit: 3 sends per event per 24 h, 10 per organizer; older sends do not count', { skip }, async () => {
  const db = await fresh();
  for (let i = 0; i < 3; i++) assert.equal((await prep(db, A, 'night')).ok, true);
  assert.equal((await prep(db, A, 'night')).error, 'rate_limited');
  await db.exec(`update public.organizer_email_sends set created_at = now() - interval '25 hours'`);
  assert.equal((await prep(db, A, 'night')).ok, true);
  await db.exec(`insert into public.organizer_email_sends (event_id, sender, owner_handle, subject, body) select 3, '${A}', 'alice', 's', 'b' from generate_series(1, 9)`);
  const r = await prep(db, A, 'night'); assert.equal(r.error, 'rate_limited'); assert.match(r.message, /10 attendee emails a day/);
});
test('opt-out: only the service role can write it; the address leaves THIS organizer\'s list only', { skip }, async () => {
  const db = await fresh();
  await assert.rejects(call(db, A, 'kil_email_optout', ['pat@x.test', 'alice']), /permission denied/);
  assert.equal((await call(db, 'service', 'kil_email_optout', [' PAT@x.test', 'alice'])).ok, true);
  assert.equal((await call(db, 'service', 'kil_email_optout', ['pat@x.test', 'alice'])).ok, true);   // idempotent
  assert.equal((await call(db, 'service', 'kil_email_optout', ['nope', 'alice'])).error, 'bad_request');
  assert.deepEqual((await prep(db, A, 'night')).recipients, ['rae@x.test']);
  await db.exec(`insert into public.event_orders (event_id, qty, status, buyer_email) values (2, 1, 'paid', 'pat@x.test')`);
  assert.ok((await prep(db, B, 'bobs')).recipients.includes('pat@x.test'), 'bob still reaches pat: the opt-out was from alice');
});
test('finish: service role only; status sent / partial / failed; a finished send cannot be rewritten', { skip }, async () => {
  const db = await fresh();
  const id = (await prep(db, A, 'night')).send_id;
  await assert.rejects(call(db, A, 'kil_attendee_email_finish', [id, 2, 0]), /permission denied/);
  assert.equal((await call(db, 'service', 'kil_attendee_email_finish', [id, 1, 1])).ok, true);
  assert.equal((await call(db, 'service', 'kil_attendee_email_finish', [id, 2, 0])).ok, false);
  assert.deepEqual((await db.query('select status, sent, failed from public.organizer_email_sends')).rows[0], { status: 'partial', sent: 1, failed: 1 });
});
test('the browser cannot read or write either table, even though Supabase grants new tables by default', { skip }, async () => {
  const db = await fresh();
  await prep(db, A, 'night'); await call(db, 'service', 'kil_email_optout', ['rae@x.test', 'alice']);
  await db.exec(`select set_config('request.jwt.claim.sub', '${A}', false)`); await db.exec('set role authenticated');
  try {
    await assert.rejects(db.query('select * from public.organizer_email_sends'), /permission denied/);
    await assert.rejects(db.query('select * from public.organizer_email_optouts'), /permission denied/);
    await assert.rejects(db.query(`delete from public.organizer_email_optouts`), /permission denied/);
    await assert.rejects(db.query(`insert into public.organizer_email_sends (event_id, sender, owner_handle, subject, body) values (1, '${A}', 'alice', 's', 'b')`), /permission denied/);
  } finally { await db.exec('reset role'); }
});
test('NEGATIVE CONTROL: without the revokes the default grant would let the browser read who unsubscribed (RLS on, no policies, hides rows only)', { skip }, async () => {
  const db = new PGlite(); await db.exec(STANDIN); await db.exec(UP.replace(/^revoke all on public\.organizer_email_\w+ from anon, authenticated;.*$/gm, ''));
  await db.exec('set role authenticated');
  try { assert.equal((await db.query('select count(*)::int n from public.organizer_email_optouts')).rows[0].n, 0); } finally { await db.exec('reset role'); }
});
test('rollback removes every table and function the migration added', { skip }, async () => {
  const db = await fresh(); await db.exec(RB);
  const left = (await db.query(`select count(*)::int n from pg_proc where proname in ('kil_attendee_email_list','kil_attendee_email_count','kil_attendee_email_prepare','kil_attendee_email_finish','kil_email_optout')`)).rows[0].n;
  const tables = (await db.query(`select count(*)::int n from pg_tables where tablename in ('organizer_email_sends','organizer_email_optouts')`)).rows[0].n;
  assert.equal(left, 0); assert.equal(tables, 0);
});
test('NEGATIVE CONTROL: without the migration there is no send path at all', { skip }, async () => {
  const db = new PGlite(); await db.exec(STANDIN);
  await assert.rejects(prep(db, A, 'night'), /does not exist/);
});

/* PRECHECK (added 2026-12-05 for Muse's PASS). It ran on keepitil-prod read-only the same day: 9/9 match = true.
   Here: it only reads, and its shape checks hold on the stand-in. The three md5 rows pin the PROD helper bodies, which the stand-in does
   not copy, so they are excluded on the stand-in and were checked on prod instead. */
const MD5_ROWS = /^kil_(err|event_id_for_slug|row_owned)\(/;
async function precheck(db) { return (await db.query(PRE)).rows; }
test('PRECHECK is read-only: no write, DDL or grant statement anywhere in it', () => {
  const code = PRE.replace(/--[^\n]*/g, '');
  assert.doesNotMatch(code, /\b(insert|update|delete|truncate|create|drop|alter|grant|revoke|copy|vacuum|comment\s+on|set\s+role)\b/i);
  assert.match(code.trim(), /^select\b/i);
});
test('PRECHECK: every structural row is true on the pre-migration stand-in', { skip }, async () => {
  const db = new PGlite(); await db.exec(STANDIN);
  await db.exec(`alter table public.event_orders add constraint event_orders_status_check check (status = any (array['pending'::text, 'paid'::text, 'checked_in'::text, 'refunded'::text, 'cancelled'::text]))`);
  const rows = await precheck(db);
  assert.equal(rows.length, 9);
  assert.deepEqual(rows.filter((r) => !MD5_ROWS.test(r.check_name) && r.match !== true).map((r) => r.check_name), []);
});
test('NEGATIVE CONTROL: after the migration, or with a checked_in order, the PRECHECK says no', { skip }, async () => {
  const db = new PGlite(); await db.exec(STANDIN); await db.exec(UP);
  const after = Object.fromEntries((await precheck(db)).map((r) => [r.check_name, r.match]));
  assert.equal(after['no organizer_email_sends / organizer_email_optouts tables yet'], false);
  assert.equal(after['none of the five new functions exist yet'], false);
  await db.exec(`insert into public.event_orders (event_id, qty, status, buyer_email) values (1, 1, 'checked_in', 'in@x.test')`);
  assert.equal(Object.fromEntries((await precheck(db)).map((r) => [r.check_name, r.match]))['no order uses status checked_in (check-in keeps status paid)'], false);
});
