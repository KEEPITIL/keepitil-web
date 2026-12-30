// RSVP by link (migration 20261230120000_rsvp_link.sql) run for real in PGlite on a stand-in of the prod tables.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/rsvp-link.pglite.test.mjs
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
const UP = rd('20261230120000_rsvp_link.sql'), RB = rd('20261230120000_rsvp_link.rollback.sql');
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
const STANDIN = `
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table public.app_users (id uuid primary key, handle text);
  create table public.events (id bigint generated always as identity primary key, slug text unique, owner_handle text, submitted_by uuid, title text);
  create table public.ticket_tiers (id bigint generated always as identity primary key, event_id bigint, name text);
  create table public.event_orders (id bigint generated always as identity primary key, event_id bigint, tier_id bigint, qty int, status text, buyer_email text, buyer_handle text, checked_in_at timestamptz, created_at timestamptz default now());
  create table public.event_registrations (id bigint generated always as identity primary key, event_id bigint, event_slug text, buyer_email text, buyer_name text, answers jsonb, created_at timestamptz not null default now());
  create function public.kil_event_id_for_slug(p_slug text) returns bigint language sql stable security definer as $$ select id from public.events where slug = p_slug limit 1 $$;
  create function public.kil_row_owned(p_id bigint) returns boolean language sql stable security definer as $$
    select coalesce((select e.submitted_by = auth.uid() from public.events e where e.id = p_id), false) $$;
  insert into public.app_users values ('${A}', 'alice'), ('${B}', 'bob');
  insert into public.events (slug, submitted_by, title) values ('night', '${A}', 'Night'), ('bobs', '${B}', 'Bobs');
  create role authenticated nologin; create role anon nologin;
  grant usage on schema public, auth to authenticated, anon;
  alter table public.event_registrations enable row level security;
  create policy event_registrations_insert on public.event_registrations for insert to anon, authenticated with check (true);
  grant insert on public.event_registrations to anon, authenticated; grant usage on all sequences in schema public to anon, authenticated;
  grant select on public.events to anon, authenticated;
`;
async function fresh(up = true) { const db = new PGlite(); await db.exec(STANDIN); if (up) await db.exec(UP); return db; }
const asRole = async (db, role, uid, fn) => { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`); await db.exec(`set role ${role}`); try { return await fn(); } finally { await db.exec('reset role'); } };
const ins = (db, slug, o) => db.query('insert into public.event_registrations (event_id, event_slug, buyer_email, buyer_name, answers) values ((select id from public.events where slug = $1), $1, $2, $3, $4::jsonb)', [slug, o.email ?? null, o.name ?? null, JSON.stringify(o.answers ?? { rsvp: true })]);
const dev = (n) => 'dev-' + String(n).padStart(8, '0');
const fails = async (p, re) => { await assert.rejects(p, (e) => re.test(String(e.message))); };

test('going names: only guests who ticked "show my name", first name only, no email or phone, public can call it but cannot read the table', { skip }, async () => {
  const db = await fresh();
  await ins(db, 'night', { email: 'maya@x.test', name: 'Maya Lopez', answers: { rsvp: true, source: 'link_rsvp', device: dev(1), phone: '555-010-2000', show_name: 'true' } });
  await ins(db, 'night', { email: 'jo@x.test', name: 'Jo', answers: { rsvp: true, source: 'link_rsvp', device: dev(2), show_name: 'false' } });
  await ins(db, 'night', { name: 'Sam', answers: { rsvp: true, device: dev(3) } });
  await ins(db, 'night', { email: 'x@x.test', name: '<script>alert(1)</script>', answers: { rsvp: true, show_name: 'true', device: dev(4) } });
  await ins(db, 'night', { email: 'dup@x.test', name: 'maya', answers: { rsvp: true, show_name: 'true', device: dev(5) } });
  await ins(db, 'bobs', { email: 'o@x.test', name: 'Other', answers: { rsvp: true, show_name: 'true', device: dev(6) } });
  const names = await asRole(db, 'anon', '', async () => (await db.query("select public.get_event_going_names('night') as n")).rows[0].n);
  assert.deepEqual([...names], ['maya'], 'a duplicate first name collapses to one (newest wins), the script-ish name and the unticked guests are absent');
  assert.equal(JSON.stringify(names).includes('@'), false); assert.equal(JSON.stringify(names).includes('555'), false); assert.equal(JSON.stringify(names).includes('Lopez'), false);
  await asRole(db, 'anon', '', async () => { await fails(db.query('select * from public.event_registrations'), /permission denied/i); });
  assert.deepEqual(await asRole(db, 'anon', '', async () => (await db.query("select public.get_event_going_names('nope; drop') as n")).rows[0].n), []);
});
test('going names: at most 12, newest first', { skip }, async () => {
  const db = await fresh();
  for (let i = 1; i <= 15; i++) { await ins(db, 'night', { email: `g${i}@x.test`, name: 'Guest' + String.fromCharCode(96 + i), answers: { rsvp: true, show_name: 'true', device: dev(i) } }); await db.query("update public.event_registrations set created_at = now() - make_interval(mins => $1) where buyer_email = $2", [20 - i, `g${i}@x.test`]); }
  const names = (await db.query("select public.get_event_going_names('night') as n")).rows[0].n;
  assert.equal(names.length, 12); assert.equal(names[0], 'Guesto'); assert.equal(names[11], 'Guestd');
});
test('guard: anon rows with a bad email, phone, show_name or device are refused; a good link RSVP passes and the name is clamped', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => {
    await fails(ins(db, 'night', { email: 'not-an-email', answers: { rsvp: true } }), /bad_email/);
    await fails(ins(db, 'night', { email: 'a@x.test', answers: { rsvp: true, phone: '12' } }), /bad_phone/);
    await fails(ins(db, 'night', { email: 'a@x.test', answers: { rsvp: true, phone: '555-abc-0000' } }), /bad_phone/);
    await fails(ins(db, 'night', { email: 'a@x.test', answers: { rsvp: true, show_name: 'maybe' } }), /bad_show_name/);
    await fails(ins(db, 'night', { email: 'a@x.test', answers: { rsvp: true, device: 'BAD DEVICE!' } }), /bad_device/);
    await ins(db, 'night', { email: 'ok@x.test', name: 'N'.repeat(400), answers: { rsvp: true, source: 'link_rsvp', device: dev(9), phone: '+1 (555) 010-2000', show_name: 'true' } });
  });
  const r = (await db.query("select length(buyer_name) l from public.event_registrations where buyer_email = 'ok@x.test'")).rows[0];
  assert.equal(r.l, 120);
});
test('guard: rate limits per device (6 / 10 min), per event (120 / min) and per email (12 / hour); service-side inserts are not limited; a bare one-tap with no email still works', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => {
    for (let i = 0; i < 6; i++) await ins(db, 'night', { answers: { rsvp: true, device: dev(50) } });
    await fails(ins(db, 'night', { answers: { rsvp: true, device: dev(50) } }), /rate_limited/);
    await ins(db, 'night', { answers: { rsvp: true, device: dev(51) } });            // another device is fine
    await ins(db, 'bobs', { answers: { rsvp: true, device: dev(50) } });              // the same device on another event is fine
    for (let i = 0; i < 12; i++) await ins(db, 'bobs', { email: 'spam@x.test', answers: { rsvp: true, device: dev(100 + i) } });
    await fails(ins(db, 'bobs', { email: 'SPAM@x.test', answers: { rsvp: true, device: dev(200) } }), /rate_limited/);
  });
  await db.exec("insert into public.event_registrations (event_slug, buyer_email, answers) select 'busy', null, '{\"rsvp\":true}'::jsonb from generate_series(1, 120)");
  await asRole(db, 'anon', '', async () => { await fails(ins(db, 'busy', { answers: { rsvp: true } }), /rate_limited/); });
  await db.exec("insert into public.event_registrations (event_slug, buyer_email, answers) values ('busy', 'svc@x.test', '{\"rsvp\":true}')");   // postgres role: not limited
});
test('organizer list: one row per person with the phone, owner only, paid tickets unchanged', { skip }, async () => {
  const db = await fresh();
  await db.exec("insert into public.ticket_tiers (event_id, name) values (1, 'GA'); insert into public.event_orders (event_id, tier_id, qty, status, buyer_email, buyer_handle) values (1, 1, 2, 'paid', 'p@x.test', 'pat')");
  await ins(db, 'night', { answers: { rsvp: true, source: 'one_tap', device: dev(1) } });
  await db.query("update public.event_registrations set created_at = now() - interval '5 minutes'");
  await ins(db, 'night', { email: 'maya@x.test', name: 'Maya', answers: { rsvp: true, source: 'link_rsvp', device: dev(1), phone: '555-010-2000', show_name: 'true' } });
  await ins(db, 'night', { name: 'Tiny', answers: { rsvp: true, source: 'one_tap', device: dev(2), phone: '555-010-3000' } });
  await ins(db, 'night', { answers: { rsvp: true, source: 'one_tap' } });
  const rows = await asRole(db, 'authenticated', A, async () => (await db.query("select public.kil_event_customers('night') as r")).rows[0].r);
  const rsvps = rows.filter((x) => x.tier === 'RSVP');
  assert.equal(rsvps.length, 3, 'the tap and the details of device 1 are ONE person, not two');
  const maya = rsvps.find((x) => x.name === 'Maya'); assert.deepEqual([maya.email, maya.phone, maya.shows_name], ['maya@x.test', '555-010-2000', true]);
  assert.equal(rsvps.find((x) => x.name === 'Tiny').phone, '555-010-3000');
  assert.equal(rows.filter((x) => x.tier === 'GA').length, 1); assert.equal(rows.find((x) => x.tier === 'GA').quantity, 2);
  assert.equal((await asRole(db, 'authenticated', B, async () => (await db.query("select public.kil_event_customers('night') as r")).rows[0].r)).error, 'forbidden');
  assert.equal((await asRole(db, 'authenticated', '', async () => (await db.query("select public.kil_event_customers('night') as r")).rows[0].r)).error, 'not_authenticated');
  await asRole(db, 'anon', '', async () => { await fails(db.query("select public.kil_event_customers('night')"), /permission denied/i); });
});
test('rollback restores the old behaviour: no guard, no names RPC, one row per registration', { skip }, async () => {
  const db = await fresh();
  await ins(db, 'night', { email: 'maya@x.test', name: 'Maya', answers: { rsvp: true, device: dev(1), show_name: 'true' } });
  await ins(db, 'night', { answers: { rsvp: true, device: dev(1) } });
  await db.exec(RB);
  await asRole(db, 'anon', '', async () => { await ins(db, 'night', { email: 'not-an-email', answers: { rsvp: true } }); await fails(db.query("select public.get_event_going_names('night')"), /does not exist/i); });
  const rows = await asRole(db, 'authenticated', A, async () => (await db.query("select public.kil_event_customers('night') as r")).rows[0].r);
  assert.equal(rows.length, 3); assert.equal(Object.hasOwn(rows[0], 'phone'), false);
  const again = new PGlite(); await again.exec(STANDIN); await again.exec(UP); await again.exec(RB); await again.exec(UP);   // up, down, up applies cleanly
});
test('draft header says NOT APPLIED and the rollback exists', () => {
  assert.match(UP, /NOT APPLIED/); assert.match(RB, /Rollback of 20261230120000_rsvp_link/);
});
