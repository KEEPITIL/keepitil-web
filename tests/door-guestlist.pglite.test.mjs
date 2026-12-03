// Door + guest list RPCs, run for real in PGlite on a stand-in of the prod tables.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/door-guestlist.pglite.test.mjs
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
const UP = rd('20261202170000_door_guestlist.sql'), RB = rd('20261202170000_door_guestlist.rollback.sql');
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', C = '33333333-3333-3333-3333-333333333333';
const STANDIN = `
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table public.app_users (id uuid primary key, handle text);
  create table public.events (id bigint generated always as identity primary key, slug text unique, owner_handle text, submitted_by uuid, title text);
  create table public.ticket_tiers (id bigint generated always as identity primary key, event_id bigint, name text);
  create table public.event_orders (id bigint generated always as identity primary key, event_id bigint, tier_id bigint, qty int, status text, buyer_email text, buyer_handle text, qr_token text, checked_in_at timestamptz, created_at timestamptz default now());
  create table public.event_registrations (id bigint generated always as identity primary key, event_id bigint, buyer_name text, buyer_email text, created_at timestamptz default now());
  create function public.kil_err(p_code text, p_message text) returns jsonb language sql immutable as $$ select jsonb_build_object('error', p_code, 'message', p_message) $$;
  create function public.kil_event_id_for_slug(p_slug text) returns bigint language sql stable security definer as $$ select id from public.events where slug = p_slug limit 1 $$;
  -- same rule as prod kil_row_owned: submitter, or owner_handle equals the caller's handle
  create function public.kil_row_owned(p_id bigint) returns boolean language sql stable security definer as $$
    select coalesce((select e.submitted_by = auth.uid() or (e.owner_handle is not null and e.owner_handle = (select handle from public.app_users where id = auth.uid())) from public.events e where e.id = p_id), false) and auth.uid() is not null $$;
  insert into public.app_users values ('${A}', 'alice'), ('${B}', 'bob'), ('${C}', 'carol');
  -- alice's event is stored under a PROFILE SLUG ('alice-djs') and she is the submitter: the old handle test refused her
  insert into public.events (slug, owner_handle, submitted_by, title) values ('night', 'alice-djs', '${A}', 'Night'), ('bobs', 'bob', '${B}', 'Bobs');
  insert into public.ticket_tiers (event_id, name) values (1, 'GA'), (2, 'GA');
  insert into public.event_orders (event_id, tier_id, qty, status, buyer_email, buyer_handle, qr_token) values
    (1, 1, 2, 'paid', 'p@x.test', 'pat', 'tok-paid'), (1, 1, 1, 'pending', 'q@x.test', null, 'tok-pending'), (1, 1, 1, 'refunded', 'r@x.test', null, 'tok-refunded'), (2, 2, 1, 'paid', 's@x.test', 'sam', 'tok-bob');
  insert into public.event_registrations (event_id, buyer_name, buyer_email) values (1, 'Rae', 'rae@x.test');
  create role authenticated nologin; create role anon nologin; grant usage on schema public, auth to authenticated, anon; grant select on all tables in schema public to authenticated, anon;
`;
const OLD = `create function public.event_checkin_scan(p_qr_token text) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare o record; v_handle text;
begin select h.handle into v_handle from public.app_users h where h.id = auth.uid();
  select o2.id, e.owner_handle into o from public.event_orders o2 join public.events e on e.id = o2.event_id where o2.qr_token = btrim(p_qr_token);
  if not found then return jsonb_build_object('result', 'invalid'); end if;
  if v_handle is null or lower(v_handle) <> lower(o.owner_handle) then return jsonb_build_object('result', 'forbidden'); end if;
  return jsonb_build_object('result', 'admitted'); end $$;`;
async function fresh(up = true) { const db = new PGlite(); await db.exec(STANDIN); await db.exec(OLD); if (up) await db.exec(UP); return db; }
const call = async (db, uid, fn, args) => { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`); await db.exec(uid === 'anon' ? 'set role anon' : 'set role authenticated');
  try { const r = await db.query(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args); return r.rows[0].r; } finally { await db.exec('reset role'); } };
test('BEFORE: the handle-only test refuses a host whose event is stored under their profile slug', { skip }, async () => {
  const db = await fresh(false); assert.equal((await call(db, A, 'event_checkin_scan', ['tok-paid'])).result, 'forbidden');
});
test('AFTER: the host (submitter) admits a paid ticket once; the second scan is already_used', { skip }, async () => {
  const db = await fresh(); const r = await call(db, A, 'event_checkin_scan', ['tok-paid']); assert.equal(r.result, 'admitted'); assert.equal(r.qty, 2);
  const r2 = await call(db, A, 'event_checkin_scan', [' tok-paid ']); assert.equal(r2.result, 'already_used'); assert.ok(r2.checked_in_at);
});
test('AFTER: another host, signed-out, unknown, empty, pending and refunded codes are refused; anon cannot execute', { skip }, async () => {
  const db = await fresh();
  assert.equal((await call(db, B, 'event_checkin_scan', ['tok-paid'])).result, 'forbidden'); assert.equal((await call(db, '', 'event_checkin_scan', ['tok-paid'])).result, 'forbidden');
  assert.equal((await call(db, A, 'event_checkin_scan', ['nope'])).result, 'invalid'); assert.equal((await call(db, A, 'event_checkin_scan', ['  '])).result, 'empty');
  assert.equal((await call(db, A, 'event_checkin_scan', ['tok-pending'])).result, 'unpaid'); assert.equal((await call(db, A, 'event_checkin_scan', ['tok-refunded'])).result, 'unpaid');
  assert.equal((await call(db, A, 'event_checkin_scan', ['tok-bob'])).result, 'forbidden');
  await assert.rejects(() => call(db, 'anon', 'event_checkin_scan', ['tok-paid']), /permission denied/);
});
test('guest list: owner sees PAID orders + RSVPs only; others and signed-out are refused; bad slug refused', { skip }, async () => {
  const db = await fresh(); const r = await call(db, A, 'kil_event_guestlist', ['night']);
  assert.equal(r.ok, true); assert.equal(r.guests.length, 2); const o = r.guests.find((g) => g.kind === 'order'); assert.deepEqual([o.name, o.email, o.tier, o.qty, o.checked_in_at], ['pat', 'p@x.test', 'GA', 2, null]);
  assert.equal(r.guests.find((g) => g.kind === 'rsvp').email, 'rae@x.test'); assert.ok(!JSON.stringify(r).includes('tok-'), 'no ticket code in the list');
  assert.equal((await call(db, B, 'kil_event_guestlist', ['night'])).error, 'forbidden'); assert.equal((await call(db, '', 'kil_event_guestlist', ['night'])).error, 'not_authenticated');
  assert.equal((await call(db, A, 'kil_event_guestlist', ['Bad Slug'])).error, 'bad_slug'); assert.equal((await call(db, A, 'kil_event_guestlist', ['nope'])).error, 'forbidden');
});
test('manual check-in: owner checks in and undoes a paid order; other events, pending, other owners, signed-out refused; scan then agrees', { skip }, async () => {
  const db = await fresh(); const id = (await call(db, A, 'kil_event_guestlist', ['night'])).guests.find((g) => g.kind === 'order').id;
  const r = await call(db, A, 'kil_event_set_checkin', ['night', id, true]); assert.equal(r.ok, true); assert.ok(r.checked_in_at);
  assert.equal((await call(db, A, 'event_checkin_scan', ['tok-paid'])).result, 'already_used', 'scanner sees the manual check-in');
  assert.equal((await call(db, A, 'kil_event_set_checkin', ['night', id, true])).checked_in_at, r.checked_in_at, 'checking in twice keeps the first time');
  assert.equal((await call(db, A, 'kil_event_set_checkin', ['night', id, false])).checked_in_at, null);
  assert.equal((await call(db, A, 'event_checkin_scan', ['tok-paid'])).result, 'admitted', 'after undo the code works again');
  assert.equal((await call(db, B, 'kil_event_set_checkin', ['night', id, true])).error, 'forbidden'); assert.equal((await call(db, '', 'kil_event_set_checkin', ['night', id, true])).error, 'not_authenticated');
  assert.equal((await call(db, A, 'kil_event_set_checkin', ['night', 2, true])).error, 'not_found', 'pending order'); assert.equal((await call(db, A, 'kil_event_set_checkin', ['night', 4, true])).error, 'not_found', 'order of another event');
  await assert.rejects(() => call(db, 'anon', 'kil_event_set_checkin', ['night', id, true]), /permission denied/);
});
test('ROLLBACK restores the handle-only scan and drops the two RPCs; the migration applies again', { skip }, async () => {
  const db = await fresh(); await db.exec(RB);
  assert.equal((await call(db, A, 'event_checkin_scan', ['tok-paid'])).result, 'forbidden', 'old behaviour back');
  assert.equal((await db.query(`select to_regprocedure('public.kil_event_guestlist(text)') a, to_regprocedure('public.kil_event_set_checkin(text,bigint,boolean)') b`)).rows[0].a, null);
  await db.exec(UP); assert.equal((await call(db, A, 'event_checkin_scan', ['tok-paid'])).result, 'admitted');
});
