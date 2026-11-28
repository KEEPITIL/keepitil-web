// Event flow audit fixes (20261128150000), run for real in PGlite against stand-ins of the prod tables/functions read 2026-11-28.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/event-flow-audit-fixes.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'supabase', 'migrations', f), 'utf8');
const noGuard = (f) => rd(f).replace(/do \$guard\$[\s\S]*?\$guard\$;/, '');
const FWD = '20261128150000_event_flow_audit_fixes.sql', BACK = '20261128150000_event_flow_audit_fixes.rollback.sql';
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
const STANDIN = `
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table public.app_users (id uuid primary key, handle text);
  create table public.events (
    id bigint generated always as identity primary key, slug text not null unique, owner_handle text, submitted_by uuid, title text not null, tagline text, description text, venue text,
    city text, state text, county text, starts_at timestamptz, ends_at timestamptz, cover_url text, genres text, status text not null default 'draft', review_reason text,
    reg_questions jsonb, show_lineup boolean not null default true, show_gallery boolean not null default true, show_feed boolean not null default true,
    tz text not null default 'America/Los_Angeles', source text not null default 'organizer', end_time_public boolean not null default true,
    waitlist_enabled boolean not null default false, hide_guest_count boolean not null default false, show_on_explore boolean not null default true,
    event_password_hash text, password_protected boolean generated always as (event_password_hash is not null) stored,
    spotify_url text, youtube_url text, title_font text, accent_color text, features jsonb, gallery jsonb, extra_links jsonb);
  create table public.ticket_tiers (id bigint generated always as identity primary key, event_id bigint references public.events(id), name text, price_cents int, currency text default 'usd',
    qty_total int, qty_sold int default 0, sales_start timestamptz, sales_end timestamptz, sort int, description text, show_qty boolean default false);
  create table public.event_orders (id bigint generated always as identity primary key, event_id bigint, tier_id bigint, buyer_email text, buyer_handle text, qty int, status text,
    amount_cents int, stripe_session_id text, stripe_payment_intent text, application_fee_cents int, organizer_acct text, qr_token text default md5(random()::text), checked_in_at timestamptz);
  create table public.event_registrations (id bigint generated always as identity primary key, event_id bigint, event_slug text, buyer_email text, buyer_name text, answers jsonb, created_at timestamptz default now());
  create unique index on public.event_orders (stripe_session_id, tier_id) where stripe_session_id is not null;
  create table auth.users (id uuid primary key, email text);
  -- the prod helpers these functions call, same bodies / behaviour as read from keepitil-prod
  create function public.kil_caller_handle() returns text language sql stable security definer set search_path to '' as $$ select a.handle from public.app_users a where a.id = auth.uid() limit 1 $$;
  create function public.kil_row_owned(p_id bigint) returns boolean language sql stable security definer set search_path to '' as $$
    select coalesce((select e.submitted_by = auth.uid() or (e.submitted_by is null and e.owner_handle is not null and e.owner_handle = public.kil_caller_handle())
                     from public.events e where e.id = p_id), false) and auth.uid() is not null $$;
  create table public.profile_meta (slug text primary key, display_name text, handle text);
  create table public.profile_owners (profile_slug text primary key, owner_id uuid);
  create function public.is_reserved(h text) returns boolean language sql as $$ select lower(h) in ('admin','keepitil') $$;
  create function public.kil_publish_room(p_adding int) returns boolean language sql stable security definer set search_path to '' as $$ select (select count(*) from public.events e where e.submitted_by = auth.uid()) + greatest(coalesce(p_adding,1),1) <= 7 $$;
  create function public.is_admin() returns boolean language sql stable as $$ select false $$;
  create function public.kil_err(c text, m text) returns jsonb language sql as $$ select jsonb_build_object('error', c, 'message', m) $$;
  create function public.kil_bad_link(u text) returns boolean language sql as $$ select u is not null and u <> '' and u !~ '^https://' $$;
  create function public.kil_tiers_problem(t jsonb) returns text language sql as $$ select null::text $$;
  create function public.events_apply_extras(i bigint, e jsonb) returns void language sql as $$ select 1 $$;
  create function public.kil_event_has_sales(i bigint) returns boolean language sql as $$ select false $$;
  create function public.get_event_for_edit(p_slug text) returns jsonb language sql stable security definer set search_path to 'public' as $$ select '{}'::jsonb $$;
  create function public.get_event_view(p_slug text) returns jsonb language sql stable security definer set search_path to 'public' as $$ select '{}'::jsonb $$;
  create function public.events_integrity_guard() returns trigger language plpgsql set search_path to '' as $$ begin
    if NEW.status = 'published' then
      if coalesce(btrim(NEW.venue), '') = '' then NEW.status := 'review'; NEW.review_reason := 'missing venue'; else NEW.review_reason := null; end if;
    end if; return NEW; end $$;
  create trigger events_integrity before insert or update on public.events for each row execute function public.events_integrity_guard();
  grant execute on all functions in schema public to public;
  create role authenticated nologin; create role anon nologin; create role service_role nologin;
  grant usage on schema public to authenticated, anon, service_role; grant all on all tables in schema public to authenticated, service_role; grant usage on schema auth to authenticated, anon, service_role;
  grant all on all sequences in schema public to authenticated, service_role;
  insert into public.app_users values ('${A}', 'alice'), ('${B}', 'bob');
  insert into public.events (slug, owner_handle, submitted_by, title, venue, city, tz, starts_at, status, event_password_hash, reg_questions)
  values ('mine-pub', 'alice', '${A}', 'Mine', 'Terminal 5', 'New York', 'America/New_York', '2027-03-05T03:00:00Z', 'published', 'hash', '[]'),
         ('mine-review', 'alice', '${A}', 'Held', null, 'New York', 'America/New_York', '2027-03-05T03:00:00Z', 'review', null, '[]'),
         ('mine-cancelled', 'alice', '${A}', 'Gone', 'X', 'LA', 'America/Los_Angeles', '2027-03-05T03:00:00Z', 'cancelled', null, '[]'),
         ('mine-draft', 'alice', '${A}', 'Draft', 'X', 'LA', 'America/Los_Angeles', '2027-03-05T03:00:00Z', 'draft', null, '[]'),
         ('theirs', 'bob', '${B}', 'Theirs', 'X', 'LA', 'America/Los_Angeles', '2027-03-05T03:00:00Z', 'published', null, '[]');
  insert into public.ticket_tiers (event_id, name, price_cents, qty_total) values (1, 'GA', 2500, 100), (2, 'GA', 0, 10), (3, 'GA', 2500, 10), (4, 'GA', 2500, 10);
`;
const as = async (db, role, uid) => { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`); if (role) await db.exec(`set role ${role}`); };
async function fresh(file) {
  const db = new PGlite(); await db.exec(STANDIN);
  // the prod functions as they are today (the rollback file restores exactly those), so BEFORE tests reproduce the defects
  await db.exec(noGuard(BACK));
  if (file) await db.exec(file === FWD ? rd(file).replace(/do \$guard\$[\s\S]*?\$guard\$;/, '') : rd(file));   // the md5 guard only fits the real prod functions: tested on its own below
  await db.exec('grant execute on all functions in schema public to service_role');   // prod: the service key holds its own direct grant on every function (ACLs read 2026-11-28)
  return db;
}
const q = async (db, role, uid, sql, args) => { await as(db, role, uid); try { return (await db.query(sql, args)).rows; } finally { await db.exec('reset role'); } };

test('BEFORE: duplicate_event fails with 428C9 on the generated password_protected column (the defect Grok saw)', { skip }, async () => {
  const db = await fresh();
  await assert.rejects(q(db, 'authenticated', A, 'select public.duplicate_event(1)'), (e) => /password_protected|generated|non-DEFAULT/i.test(String(e && e.message)) );
});
test('AFTER: duplicate_event copies the event (hash and generated flag included) as a private review row owned by the caller, tiers copied', { skip }, async () => {
  const db = await fresh(FWD);
  const [{ r }] = await q(db, 'authenticated', A, 'select public.duplicate_event(1) as r');
  assert.ok(r.event_id && r.slug, JSON.stringify(r));
  const [e] = await q(db, null, '', 'select * from public.events where id = $1', [r.event_id]);
  assert.equal(e.status, 'review'); assert.equal(e.owner_handle, 'alice'); assert.equal(e.submitted_by, A); assert.equal(e.title, 'Mine (copy)');
  assert.equal(e.event_password_hash, 'hash'); assert.equal(e.password_protected, true); assert.equal(e.tz, 'America/New_York');
  const t = await q(db, null, '', 'select name, price_cents from public.ticket_tiers where event_id = $1', [r.event_id]);
  assert.deepEqual(t, [{ name: 'GA', price_cents: 2500 }]);
});
test('AFTER: someone else, a missing id and a signed-out caller get an error object, never a copy; anon cannot even call it', { skip }, async () => {
  const db = await fresh(FWD);
  assert.deepEqual((await q(db, 'authenticated', B, 'select public.duplicate_event(1) as r'))[0].r, { error: 'notyours' });
  assert.deepEqual((await q(db, 'authenticated', A, 'select public.duplicate_event(999) as r'))[0].r, { error: 'notyours' });
  assert.deepEqual((await q(db, 'authenticated', '', 'select public.duplicate_event(1) as r'))[0].r, { error: 'unauth' });
  await assert.rejects(q(db, 'anon', '', 'select public.duplicate_event(1)'), /permission denied/i);
  assert.equal((await q(db, null, '', 'select count(*)::int n from public.events'))[0].n, 5);
});
test('AFTER: search_path is empty on the four functions; anon lost EXECUTE on three, keeps get_event_view; authenticated + service_role keep it', { skip }, async () => {
  const db = await fresh(FWD);
  const cfg = await q(db, null, '', `select proname, proconfig::text c from pg_proc where proname in ('duplicate_event','organizer_dashboard','get_event_for_edit','get_event_view') order by 1`);
  for (const r of cfg) assert.ok(/search_path=/.test(r.c) && !/search_path=public/.test(r.c), r.proname + ' ' + r.c);
  const can = async (role, fn) => (await q(db, null, '', `select has_function_privilege('${role}', '${fn}', 'execute') b`))[0].b;
  for (const fn of ['public.duplicate_event(bigint)', 'public.organizer_dashboard()', 'public.get_event_for_edit(text)']) {
    assert.equal(await can('anon', fn), false, 'anon ' + fn); assert.equal(await can('authenticated', fn), true, 'auth ' + fn); assert.equal(await can('service_role', fn), true, 'svc ' + fn);
  }
  assert.equal(await can('anon', 'public.get_event_view(text)'), true);
});
test('AFTER: organizer_dashboard also returns review_reason (so the dashboard card can say why an event is held); BEFORE it did not', { skip }, async () => {
  const before = await fresh();
  await before.exec(`update public.events set review_reason = 'missing venue' where slug = 'mine-review'`);
  const rows0 = (await q(before, 'authenticated', A, 'select public.organizer_dashboard() as r'))[0].r;
  assert.ok(!('review_reason' in rows0.find((e) => e.slug === 'mine-review')));
  const db = await fresh(FWD);
  await db.exec(`update public.events set review_reason = 'missing venue' where slug = 'mine-review'`);
  const rows = (await q(db, 'authenticated', A, 'select public.organizer_dashboard() as r'))[0].r;
  assert.equal(rows.length, 4); assert.equal(rows.find((e) => e.slug === 'mine-review').review_reason, 'missing venue'); assert.equal(rows.find((e) => e.slug === 'mine-pub').review_reason, null);
  assert.deepEqual((await q(db, 'authenticated', B, 'select public.organizer_dashboard() as r'))[0].r.map((e) => e.slug), ['theirs']);
});
test('BEFORE/AFTER: an owner cannot edit an event in review today; after the change they can, and cancelled stays locked, strangers stay out', { skip }, async () => {
  const before = await fresh();
  assert.equal((await q(before, 'authenticated', A, `select public.kil_update_own_event('mine-review', '{"venue":"The Roxy"}'::jsonb) as r`))[0].r.error, 'not_editable');
  const db = await fresh(FWD);
  const r = (await q(db, 'authenticated', A, `select public.kil_update_own_event('mine-review', '{"venue":"The Roxy"}'::jsonb) as r`))[0].r;
  assert.equal(r.error, undefined, JSON.stringify(r)); assert.equal(r.status, 'published', 'the missing venue was the only reason: the event is released'); assert.equal(r.review_reason, null);
  assert.equal((await q(db, null, '', `select venue from public.events where slug = 'mine-review'`))[0].venue, 'The Roxy');
  await db.exec(`update public.events set status = 'review', venue = null where slug = 'mine-review'`);
  const still = (await q(db, 'authenticated', A, `select public.kil_update_own_event('mine-review', '{"tagline":"x"}'::jsonb) as r`))[0].r;
  assert.equal(still.status, 'review'); assert.equal(still.review_reason, 'missing venue', 'edited but still no venue: it stays held, with the reason');
  assert.equal((await q(db, 'authenticated', A, `select public.kil_update_own_event('mine-cancelled', '{"venue":"Y"}'::jsonb) as r`))[0].r.error, 'not_editable');
  assert.equal((await q(db, 'authenticated', B, `select public.kil_update_own_event('mine-review', '{"venue":"Z"}'::jsonb) as r`))[0].r.error, 'forbidden');
});
test('fulfill_ticket_order never drops a paid order: every existing event records it and reports event_status; only a missing event row is refused', { skip }, async () => {
  const call = (db, ev, sess, tier) => q(db, 'service_role', '', 'select public.fulfill_ticket_order($1, $2, $3, $4::jsonb, $5) as r', ['cs_' + sess, 'pi_' + sess, ev, JSON.stringify([{ t: tier, q: 2, u: 2500 }]), 'b@x.com']);
  const db = await fresh(FWD);
  const want = { 1: 'published', 2: 'review', 3: 'cancelled', 4: 'draft' };
  for (const [ev, st] of Object.entries(want)) {
    const r = (await call(db, +ev, 's' + ev, +ev))[0].r;
    assert.equal(r.ok, true, st); assert.equal(r.inserted, 1, st); assert.equal(r.event_status, st, 'the webhook can alert on a status that is not published');
  }
  await db.exec(`update public.events set status = 'archived' where id = 1`);
  assert.equal((await call(db, 1, 'arch', 1))[0].r.event_status, 'archived');
  const nx = (await call(db, 999, 'nx', 1))[0].r; assert.equal(nx.ok, false); assert.equal(nx.error, 'event_not_found');
  assert.equal((await q(db, null, '', 'select count(*)::int n from public.event_orders'))[0].n, 5);
  assert.equal((await call(db, 3, 's3', 3))[0].r.skipped_duplicate, 1, 'a webhook retry stays idempotent');
  const before = await fresh(); assert.equal((await call(before, 4, 'd', 4))[0].r.event_status, undefined, 'control: the old function reports no status');
});
test('the md5 guard: refuses to run unless every function it replaces is byte-for-byte the prod version; lists the seven hashes Grok gave', { skip }, async () => {
  const sql = rd(FWD);
  for (const h of ['64e1633bb72b14f34175c3a7fff64892', '0288cbdeb6b55d7fb523e4665af2a233', '2fd14662e3219e3a1fdea34ad266c508', 'bf1926543c21f1f5f303ca1745748047', '9c85cfd39cc9b709e4bea0a318fdaf04', 'd90d8f00d7d0c54c131073fd35c574ad', '3a0856cb4085eeb18053526473ab5fd6']) assert.ok(sql.includes(h), h);
  assert.ok(sql.indexOf('$guard$') < sql.indexOf('create or replace function'), 'the guard is the first statement');
  const db = await fresh();   // stand-ins are not the prod bodies: the full file must refuse
  await assert.rejects(db.exec(sql), /is not the version this migration was written against/);
});
test('duplicate_event is rate-limited like publishing; claim_profile is no longer callable by anon and has an empty search_path', { skip }, async () => {
  const db = await fresh(FWD);
  for (let i = 0; i < 2; i++) assert.ok((await q(db, 'authenticated', A, 'select public.duplicate_event(1) as r'))[0].r.event_id);
  let r; for (let i = 0; i < 6; i++) r = (await q(db, 'authenticated', A, 'select public.duplicate_event(1) as r'))[0].r;
  assert.deepEqual(r, { error: 'publish_limit' });
  const can = async (role) => (await q(db, null, '', `select has_function_privilege('${role}', 'public.claim_profile(text,text)', 'execute') b`))[0].b;
  assert.equal(await can('anon'), false); assert.equal(await can('authenticated'), true);
  assert.ok(!/search_path=public/.test((await q(db, null, '', `select proconfig::text c from pg_proc where proname = 'claim_profile'`))[0].c));
});
test('ROLLBACK puts the old behaviour back (review not editable, anon can call duplicate_event, search_path public)', { skip }, async () => {
  const db = await fresh(FWD); await db.exec(noGuard(BACK));
  assert.equal((await q(db, 'authenticated', A, `select public.kil_update_own_event('mine-review', '{}'::jsonb) as r`))[0].r.error, 'not_editable');
  const can = (await q(db, null, '', `select has_function_privilege('anon', 'public.duplicate_event(bigint)', 'execute') b`))[0].b;
  assert.equal(can, true);
  assert.match((await q(db, null, '', `select proconfig::text c from pg_proc where proname = 'organizer_dashboard'`))[0].c, /search_path=public/);
});

test('claim_profile: a second call by the same person returns the first slug (no 409, no second profile); the per-user advisory lock is in the function; ROLLBACK removes it', { skip }, async () => {
  const db = await fresh(FWD);
  const claim = async (uid, h) => (await q(db, 'authenticated', uid, 'select public.claim_profile($1, $2) as r', [h, ''])).map((r) => r.r)[0];
  assert.equal(await claim(A, 'alice rave'), 'alice-rave');
  assert.equal(await claim(A, 'alice-rave'), 'alice-rave', 'the racing second call (same handle) gets the existing slug');
  assert.equal(await claim(A, 'alice-rave-1'), 'alice-rave', 'and a suffix retry can never mint a second profile');
  assert.equal((await q(db, null, '', 'select count(*)::int n from public.profile_owners where owner_id = $1', [A]))[0].n, 1);
  await assert.rejects(claim(B, 'alice-rave'), /handle taken/);
  await assert.rejects(claim(B, 'admin'), /handle taken/);
  const src = (await q(db, null, '', `select pg_get_functiondef(p.oid) d from pg_proc p where proname = 'claim_profile'`))[0].d;
  assert.match(src, /pg_advisory_xact_lock\(hashtextextended\('claim_profile:'/);
  await db.exec(noGuard(BACK));
  assert.doesNotMatch((await q(db, null, '', `select pg_get_functiondef(p.oid) d from pg_proc p where proname = 'claim_profile'`))[0].d, /advisory/);
});

test('installed bodies hash to exactly the md5s the rollback guard expects (Grok computed the same in PGlite); the two alter-only functions keep their old md5', { skip }, async () => {
  const db = await fresh(FWD);
  const got = Object.fromEntries((await q(db, null, '', `select proname, md5(prosrc) m from pg_proc where proname in ('duplicate_event','organizer_dashboard','kil_update_own_event','fulfill_ticket_order','claim_profile')`)).map((r) => [r.proname, r.m]));
  const want = { duplicate_event: '5f523524a3b323f7c7bf78c65248f5aa', organizer_dashboard: '42e203faf14f447a2666d86d389032ff', kil_update_own_event: 'e7252729a23a6863a21a4cfa912c95e4', fulfill_ticket_order: '04f093fb5744ed050ea7f18b78e97785', claim_profile: '03de93c366a2bc4cc28edb3d2e84edea' };
  assert.deepEqual(got, want);
  const back = rd(BACK); for (const h of Object.values(want)) assert.ok(back.includes(h), h);
  for (const h of ['d90d8f00d7d0c54c131073fd35c574ad', '3a0856cb4085eeb18053526473ab5fd6']) assert.ok(back.includes(h), 'unchanged-body hash ' + h);
});
test('the rollback guard refuses when a body was changed after the migration; both files are one transaction', { skip }, async () => {
  const db = await fresh(FWD);
  await db.exec(`create or replace function public.claim_profile(p_handle text, p_display text) returns text language sql as $$ select 'x'::text $$`);
  await assert.rejects(db.exec(rd(BACK)), /someone changed it since/);
  for (const f of [FWD, BACK]) { const s = rd(f); assert.match(s, /^begin;$/m); assert.match(s.trimEnd(), /commit;$/); assert.ok(s.indexOf('begin;') < s.indexOf('$guard$')); }
});
