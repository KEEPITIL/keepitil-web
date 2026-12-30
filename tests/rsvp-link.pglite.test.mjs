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
  create table public.events (id bigint generated always as identity primary key, slug text unique, owner_handle text, submitted_by uuid, title text,
    status text default 'published', listing_review text, password_protected boolean default false, event_password_hash text,
    starts_at timestamptz default now() + interval '2 days', ends_at timestamptz);
  create table public.ticket_tiers (id bigint generated always as identity primary key, event_id bigint, name text);
  create table public.event_orders (id bigint generated always as identity primary key, event_id bigint, tier_id bigint, qty int, status text, buyer_email text, buyer_handle text, checked_in_at timestamptz, created_at timestamptz default now());
  create table public.event_registrations (id bigint generated always as identity primary key, event_id bigint, event_slug text, buyer_email text, buyer_name text, answers jsonb, created_at timestamptz not null default now());
  create function public.kil_event_id_for_slug(p_slug text) returns bigint language sql stable security definer as $$ select id from public.events where slug = p_slug limit 1 $$;
  create function public.kil_row_owned(p_id bigint) returns boolean language sql stable security definer as $$
    select coalesce((select e.submitted_by = auth.uid() from public.events e where e.id = p_id), false) $$;
  insert into public.app_users values ('${A}', 'alice'), ('${B}', 'bob');
  insert into public.events (slug, submitted_by, title) values ('night', '${A}', 'Night'), ('bobs', '${B}', 'Bobs'), ('busy', '${A}', 'Busy');
  insert into public.events (slug, submitted_by, title, password_protected, event_password_hash) values ('secret', '${A}', 'Secret', true, 'x');
  insert into public.events (slug, submitted_by, title, status) values ('draft-one', '${A}', 'Draft', 'review'), ('gone', '${A}', 'Gone', 'cancelled');
  insert into public.events (slug, submitted_by, title, listing_review) values ('held', '${A}', 'Held', 'pending');
  insert into public.events (slug, submitted_by, title, starts_at, ends_at) values ('over', '${A}', 'Over', now() - interval '3 days', now() - interval '2 days');
  insert into public.events (slug, submitted_by, title) select 'e' || g, '${A}', 'E' || g from generate_series(1, 14) g;
  create role authenticated nologin; create role anon nologin;
  grant usage on schema public, auth to authenticated, anon;
  alter table public.event_registrations enable row level security;
  create policy event_registrations_insert on public.event_registrations for insert to anon, authenticated with check (true);
  grant insert on public.event_registrations to anon, authenticated; grant usage on all sequences in schema public to anon, authenticated;
  grant select on public.events to anon, authenticated;
`;
async function fresh(up = true) { const db = new PGlite(); await db.exec(STANDIN); if (up) await db.exec(UP); return db; }
const asRole = async (db, role, uid, fn) => { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`); await db.exec(`set role ${role}`); try { return await fn(); } finally { await db.exec('reset role'); } };
// a direct insert, as an old page or the ticket flow does it; `id` lets a test pass a WRONG event_id
const ins = (db, slug, o) => db.query('insert into public.event_registrations (event_id, event_slug, buyer_email, buyer_name, answers) values (coalesce($5, (select id from public.events where slug = $1)), $1, $2, $3, $4::jsonb)', [slug, o.email ?? null, o.name ?? null, JSON.stringify('answers' in o ? o.answers : { rsvp: true }), o.id ?? null]);
// the RSVP button's call
const rsvp = async (db, a) => (await db.query('select public.kil_rsvp($1, $2, $3, $4, $5, $6, $7, $8) as r', [a.slug ?? 'night', a.device ?? null, a.name ?? null, a.email ?? null, a.phone ?? null, a.show ?? null, a.source ?? 'one_tap', a.hp ?? null])).rows[0].r;
const count = async (db, slug) => (await db.query('select count(*)::int c from public.event_registrations where event_slug = $1', [slug])).rows[0].c;
const names = async (db, slug) => [...(await asRole(db, 'anon', '', async () => (await db.query('select public.get_event_going_names($1) as n', [slug])).rows[0].n))];
const dev = (n) => 'dev-' + String(n).padStart(8, '0');
const fails = async (p, re) => { await assert.rejects(p, (e) => re.test(String(e.message))); };


// ---------- kil_rsvp: the RSVP button's write (Duet #750 must-fix 1) ----------
test('kil_rsvp: anon can call it; it finds the event from the slug and sets event_id itself; private, password, unpublished, cancelled, held or over events are refused', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => {
    assert.deepEqual(await rsvp(db, { slug: 'night', device: dev(1) }), { ok: true });
    for (const slug of ['secret', 'draft-one', 'gone', 'held', 'over', 'nope', "night'; drop table x; --"]) assert.deepEqual(await rsvp(db, { slug, device: dev(2) }), { error: 'event_closed' }, slug);
    await fails(db.query('select * from public.event_registrations'), /permission denied/i);
  });
  const r = (await db.query("select event_id, event_slug, contact_key, answers from public.event_registrations")).rows;
  assert.equal(r.length, 1); assert.equal(r[0].event_id, (await db.query("select id from public.events where slug = 'night'")).rows[0].id);
  assert.equal(r[0].contact_key, 'd:' + dev(1)); assert.deepEqual(r[0].answers, { rsvp: true, source: 'one_tap', device: dev(1) });
});
test('kil_rsvp: field checks (device, email, phone, show-name needs a name) answer an error code and write nothing', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => {
    assert.deepEqual(await rsvp(db, { device: null }), { error: 'bad_device' });
    assert.deepEqual(await rsvp(db, { device: 'BAD DEVICE!' }), { error: 'bad_device' });
    assert.deepEqual(await rsvp(db, { device: dev(1), email: 'not-an-email' }), { error: 'bad_email' });
    assert.deepEqual(await rsvp(db, { device: dev(1), phone: '12' }), { error: 'bad_phone' });
    assert.deepEqual(await rsvp(db, { device: dev(1), phone: '555-abc-0000' }), { error: 'bad_phone' });
    assert.deepEqual(await rsvp(db, { device: dev(1), email: 'a@x.test', show: true }), { error: 'name_needed' });
  });
  assert.equal(await count(db, 'night'), 0);
});
test('kil_rsvp: SERVER-side honeypot: a filled p_hp answers ok and writes nothing', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => { assert.deepEqual(await rsvp(db, { device: dev(1), name: 'Bot', email: 'bot@x.test', show: true, hp: 'http://spam.example' }), { ok: true }); });
  assert.equal(await count(db, 'night'), 0);
});
// ---------- dedupe per event + contact (must-fix 3) ----------
test('dedupe: the tap and the later details form are ONE row; the same email or phone (any case / punctuation, any device) updates that row instead of adding one', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => {
    await rsvp(db, { device: dev(1) });                                                                    // tap
    await rsvp(db, { device: dev(1), name: 'Maya', email: 'Maya@X.test ', show: true, source: 'link_rsvp' }); // details from the same browser
    await rsvp(db, { device: dev(9), name: 'Maya', email: 'maya@x.test', show: true, source: 'link_rsvp' });  // the same email from another phone
    await rsvp(db, { device: dev(1) });                                                                    // a second tap
    await rsvp(db, { device: dev(2), name: 'Jo', phone: '+1 (555) 010-2000', source: 'link_rsvp' });
    await rsvp(db, { device: dev(3), phone: '15550102000' });                                              // same digits
  });
  const r = (await db.query("select contact_key, buyer_email, buyer_name, answers from public.event_registrations order by id")).rows;
  assert.deepEqual(r.map((x) => x.contact_key), ['e:maya@x.test', 'p:15550102000']);
  assert.deepEqual([r[0].buyer_name, r[0].answers.show_name, r[0].answers.source], ['Maya', 'true', 'link_rsvp']);
  assert.equal((await db.query("select count(*)::int c from pg_indexes where indexname = 'event_registrations_rsvp_contact_uq'")).rows[0].c, 1);
  // the same person on ANOTHER event is a separate RSVP
  await asRole(db, 'anon', '', async () => { await rsvp(db, { slug: 'bobs', device: dev(1), email: 'maya@x.test' }); });
  assert.equal(await count(db, 'bobs'), 1);
});
test('dedupe: junk cannot flood the 12 public name slots or the organizer list with one person', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => { for (let i = 0; i < 20; i++) await rsvp(db, { device: dev(1), name: 'Spam' + 'abcdefghijklmnopqrst'[i], email: 'spam@x.test', show: true, source: 'link_rsvp' }); });
  assert.equal(await count(db, 'night'), 1); assert.deepEqual(await names(db, 'night'), ['Spamt'], 'one person, one slot (latest name)');
});
// ---------- the guard trigger: direct inserts get the same rules (old pages, the ticket flow) ----------
test('guard: a direct anon RSVP insert follows the RPC rules: event_id is taken from the slug (a wrong id is overwritten), non-public events refused, a repeat contact is skipped, honeypot skipped', { skip }, async () => {
  const db = await fresh();
  const bobsId = (await db.query("select id from public.events where slug = 'bobs'")).rows[0].id;
  await asRole(db, 'anon', '', async () => {
    await ins(db, 'night', { email: 'a@x.test', id: bobsId, answers: { rsvp: true, device: dev(1) } });
    for (const slug of ['secret', 'draft-one', 'gone', 'held', 'over', 'nope']) await fails(ins(db, slug, { answers: { rsvp: true, device: dev(2) } }), /event_closed/);
    await ins(db, 'night', { email: 'A@x.test', answers: { rsvp: true, device: dev(3) } });         // the same email again: skipped, no error
    await ins(db, 'night', { email: 'b@x.test', answers: { rsvp: true, device: dev(4), hp: 'spam' } });   // honeypot field: skipped
  });
  const r = (await db.query("select event_id, event_slug, contact_key from public.event_registrations")).rows;
  assert.equal(r.length, 1); assert.equal(r[0].event_slug, 'night'); assert.notEqual(r[0].event_id, bobsId, 'event_id comes from the slug, never the caller'); assert.equal(r[0].contact_key, 'e:a@x.test');
});
test('guard: the ticket-flow attendee capture still works (also on a password event its buyers can open); it needs a published event; it is not deduped', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => {
    await ins(db, 'secret', { email: 'buyer@x.test', name: 'Buyer One', answers: { 'T-shirt size': 'M' } });
    await ins(db, 'secret', { email: 'buyer@x.test', name: 'Buyer One', answers: null });   // a second ticket purchase: a second row, as before
    await ins(db, 'night', { email: 'b2@x.test', name: 'B Two', answers: null });
    await fails(ins(db, 'gone', { email: 'x@x.test', name: 'X', answers: null }), /event_closed/);
    await fails(ins(db, 'draft-one', { email: 'x@x.test', name: 'X', answers: null }), /event_closed/);
  });
  assert.equal(await count(db, 'secret'), 2); assert.equal((await db.query('select count(*)::int c from public.event_registrations where contact_key is not null')).rows[0].c, 0);
});
test('guard: shape checks and the name clamp still apply to direct inserts', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => {
    await fails(ins(db, 'night', { email: 'not-an-email', answers: { rsvp: true } }), /bad_email/);
    await fails(ins(db, 'night', { email: 'a@x.test', answers: { rsvp: true, phone: '12' } }), /bad_phone/);
    await fails(ins(db, 'night', { email: 'a@x.test', answers: { rsvp: true, show_name: 'maybe' } }), /bad_show_name/);
    await fails(ins(db, 'night', { email: 'a@x.test', answers: { rsvp: true, device: 'BAD DEVICE!' } }), /bad_device/);
    await ins(db, 'night', { email: 'ok@x.test', name: 'N'.repeat(400), answers: { rsvp: true, source: 'link_rsvp', device: dev(9), phone: '+1 (555) 010-2000', show_name: 'true' } });
  });
  assert.equal((await db.query("select length(buyer_name) l from public.event_registrations where buyer_email = 'ok@x.test'")).rows[0].l, 120);
});
test('rate limits (API roles only): per device 6 / 10 min, per event 120 / min, per email 12 / hour across events; the RPC path is limited too; server-side inserts are not', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => {
    // through the RPC one device is always ONE row (it updates), so a device flood can only come as direct inserts with fresh emails
    for (let i = 0; i < 6; i++) await rsvp(db, { device: dev(50), email: `p${i}@x.test` });
    for (let i = 0; i < 5; i++) await ins(db, 'night', { email: `q${i}@x.test`, answers: { rsvp: true, device: dev(50) } });
    await fails(ins(db, 'night', { email: 'q9@x.test', answers: { rsvp: true, device: dev(50) } }), /rate_limited/);
    assert.deepEqual(await rsvp(db, { device: dev(51) }), { ok: true });                       // another device is fine
    for (let i = 1; i <= 12; i++) await rsvp(db, { slug: 'e' + i, device: dev(100 + i), email: 'spam@x.test' });
    await fails(rsvp(db, { slug: 'e13', device: dev(200), email: 'SPAM@x.test' }), /rate_limited/);
  });
  const busy = (await db.query("select id from public.events where slug = 'busy'")).rows[0].id;
  await db.query("insert into public.event_registrations (event_id, event_slug, answers) select $1, 'busy', '{}'::jsonb from generate_series(1, 120)", [busy]);
  await asRole(db, 'anon', '', async () => { await fails(rsvp(db, { slug: 'busy', device: dev(300) }), /rate_limited/); });
  await db.exec("insert into public.event_registrations (event_slug, buyer_email, answers) values ('busy', 'svc@x.test', '{\"rsvp\":true}')");   // postgres role: not limited
});
// ---------- going names (must-fix 2) ----------
test('going names: only for a public, published, not password-protected event; first names only, opted in, one per contact, no email or phone', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => {
    await rsvp(db, { device: dev(1), name: 'Maya Lopez', email: 'maya@x.test', phone: '555-010-2000', show: true, source: 'link_rsvp' });
    await rsvp(db, { device: dev(2), name: 'Jo', email: 'jo@x.test', show: false, source: 'link_rsvp' });
    await rsvp(db, { device: dev(3), name: 'Sam' });
    await rsvp(db, { device: dev(4), name: '<script>alert(1)</script>', email: 'x@x.test', show: true });
  });
  const n = await names(db, 'night');
  assert.deepEqual(n, ['Maya']); assert.ok(!JSON.stringify(n).includes('@') && !JSON.stringify(n).includes('555') && !JSON.stringify(n).includes('Lopez'));
  // opted-in names stored on events that are not public never come back
  for (const slug of ['secret', 'draft-one', 'gone', 'held', 'over']) {
    await db.query("insert into public.event_registrations (event_id, event_slug, buyer_name, answers) values ((select id from public.events where slug = $1), $1, 'Hidden', '{\"rsvp\":true,\"show_name\":\"true\"}')", [slug]);
    assert.deepEqual(await names(db, slug), [], slug);
  }
  assert.deepEqual(await names(db, 'nope; drop'), []);
});
test('going names: at most 12, newest first', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => { for (let i = 1; i <= 15; i++) await rsvp(db, { device: dev(i), name: 'Guest' + String.fromCharCode(96 + i), email: `g${i}@x.test`, show: true }); });
  for (let i = 1; i <= 15; i++) await db.query('update public.event_registrations set created_at = now() - make_interval(mins => $1) where buyer_email = $2', [20 - i, `g${i}@x.test`]);
  const n = await names(db, 'night');
  assert.equal(n.length, 12); assert.equal(n[0], 'Guesto'); assert.equal(n[11], 'Guestd');
});
// ---------- organizer list ----------
test('organizer list: one row per person with the phone, owner only, paid tickets unchanged', { skip }, async () => {
  const db = await fresh();
  await db.exec("insert into public.ticket_tiers (event_id, name) values (1, 'GA'); insert into public.event_orders (event_id, tier_id, qty, status, buyer_email, buyer_handle) values (1, 1, 2, 'paid', 'p@x.test', 'pat')");
  await asRole(db, 'anon', '', async () => {
    await rsvp(db, { device: dev(1) });
    await rsvp(db, { device: dev(1), name: 'Maya', email: 'maya@x.test', phone: '555-010-2000', show: true, source: 'link_rsvp' });
    await rsvp(db, { device: dev(2), name: 'Tiny', phone: '555-010-3000' });
    await rsvp(db, { device: dev(3) });
  });
  const rows = await asRole(db, 'authenticated', A, async () => (await db.query("select public.kil_event_customers('night') as r")).rows[0].r);
  const rsvps = rows.filter((x) => x.tier === 'RSVP');
  assert.equal(rsvps.length, 3, 'the tap and the details of device 1 are ONE person');
  const maya = rsvps.find((x) => x.name === 'Maya'); assert.deepEqual([maya.email, maya.phone, maya.shows_name], ['maya@x.test', '555-010-2000', true]);
  assert.equal(rsvps.find((x) => x.name === 'Tiny').phone, '555-010-3000');
  assert.equal(rows.filter((x) => x.tier === 'GA').length, 1); assert.equal(rows.find((x) => x.tier === 'GA').quantity, 2);
  assert.equal((await asRole(db, 'authenticated', B, async () => (await db.query("select public.kil_event_customers('night') as r")).rows[0].r)).error, 'forbidden');
  assert.equal((await asRole(db, 'authenticated', '', async () => (await db.query("select public.kil_event_customers('night') as r")).rows[0].r)).error, 'not_authenticated');
  await asRole(db, 'anon', '', async () => { await fails(db.query("select public.kil_event_customers('night')"), /permission denied/i); });
});
test('helpers are not callable by the public; kil_rsvp and the names RPC are', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => {
    for (const q of ["select public.kil_rsvp_public_event('night')", "select public.kil_reg_open_event('night')", "select public.kil_rsvp_contact_key('a', 'b', 'c')"]) await fails(db.query(q), /permission denied/i);
  });
});
// ---------- rollback ----------
test('rollback: no guard, no kil_rsvp, no names RPC, no contact_key; existing rows stay; up / down / up applies cleanly', { skip }, async () => {
  const db = await fresh();
  await asRole(db, 'anon', '', async () => { await rsvp(db, { device: dev(1), name: 'Maya', email: 'maya@x.test', show: true }); await rsvp(db, { device: dev(2) }); });
  await db.exec(RB);
  await asRole(db, 'anon', '', async () => {
    await ins(db, 'night', { email: 'not-an-email', answers: { rsvp: true } });
    await fails(db.query("select public.get_event_going_names('night')"), /does not exist/i);
    await fails(db.query("select public.kil_rsvp('night', 'dev-00000001')"), /does not exist/i);
  });
  assert.equal((await db.query("select count(*)::int c from information_schema.columns where table_name = 'event_registrations' and column_name = 'contact_key'")).rows[0].c, 0);
  const rows = await asRole(db, 'authenticated', A, async () => (await db.query("select public.kil_event_customers('night') as r")).rows[0].r);
  assert.equal(rows.length, 3); assert.equal(Object.hasOwn(rows[0], 'phone'), false);
  const again = new PGlite(); await again.exec(STANDIN); await again.exec(UP); await again.exec(RB); await again.exec(UP);
});
test('draft header says NOT APPLIED, lists the writers it checked, and the rollback exists', () => {
  assert.match(UP, /NOT APPLIED/); assert.match(UP, /WRITERS OF event_registrations/); assert.match(UP, /WHY THE INSERT POLICY STAYS/); assert.match(RB, /Rollback of 20261230120000_rsvp_link/);
});
