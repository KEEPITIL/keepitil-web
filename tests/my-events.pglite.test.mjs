// My events: get_my_organizer_events metrics, draft-capable kil_insert_event, kil_publish_draft; real PGlite on stand-ins of the prod tables.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/my-events.pglite.test.mjs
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
const UP = rd('20261202180000_my_events.sql'), RB = rd('20261202180000_my_events.rollback.sql');
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
const STANDIN = `
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create table public.app_users (id uuid primary key, handle text, stripe_account_id text, payouts_enabled boolean);
  create table public.profile_owners (owner_id uuid, profile_slug text);
  create table public.connect_submissions (email text, status text);
  create table public.events (id bigint generated always as identity primary key, slug text unique, owner_handle text, submitted_by uuid, title text, tagline text, description text, venue text, city text,
    starts_at timestamptz, ends_at timestamptz, tz text, cover_url text, genres text, reg_questions jsonb, show_lineup boolean, show_gallery boolean, show_feed boolean, series_id uuid,
    status text, review_reason text, source text);
  create table public.ticket_tiers (id bigint generated always as identity primary key, event_id bigint, name text, description text, price_cents int default 0, qty_total int, sales_start timestamptz, sales_end timestamptz, show_qty boolean, sort int);
  create table public.event_orders (id bigint generated always as identity primary key, event_id bigint, tier_id bigint, qty int, status text, checked_in_at timestamptz);
  create table public.event_registrations (id bigint generated always as identity primary key, event_id bigint, buyer_email text, answers jsonb);
  create function public.events_apply_extras(p_id bigint, p_ev jsonb) returns void language sql as $$ select 1 $$;
  create function public.kil_err(p_code text, p_message text) returns jsonb language sql immutable as $$ select jsonb_build_object('error', p_code, 'message', p_message) $$;
  create function public.kil_event_id_for_slug(p_slug text) returns bigint language sql stable security definer as $$ select id from public.events where slug = p_slug limit 1 $$;
  create function public.kil_row_owned(p_id bigint) returns boolean language sql stable security definer as $$
    select coalesce((select e.submitted_by = auth.uid() from public.events e where e.id = p_id), false) and auth.uid() is not null $$;
  -- payouts rule stand-in: a paid tier with no payouts account is a problem
  create function public.kil_tiers_problem(p_tiers jsonb) returns text language sql stable as $$
    select case when exists (select 1 from jsonb_array_elements(p_tiers) t where coalesce((t->>'price_cents')::int, 0) > 0)
                 and not coalesce((select payouts_enabled from public.app_users where id = auth.uid()), false) then 'payouts_required' else null end $$;
  create table public.pub_log (n int);
  create function public.kil_publish_room(p_adding int) returns boolean language plpgsql security definer as $$ begin if (select count(*) from public.pub_log) >= 2 then return false; end if; insert into public.pub_log values (1); return true; end $$;
  insert into auth.users values ('${A}', 'a@x.test', now()), ('${B}', 'b@x.test', now());
  insert into public.app_users values ('${A}', 'alice', 'acct_1', true), ('${B}', 'bob', null, false);
  insert into public.events (slug, owner_handle, submitted_by, title, status, source, starts_at, cover_url, venue, city) values
    ('live-one', 'alice', '${A}', 'Live One', 'published', 'organizer', now() + interval '5 days', 'c.jpg', 'Hall', 'LA'),
    ('bobs', 'bob', '${B}', 'Bobs', 'published', 'organizer', now() + interval '5 days', null, 'Hall', 'LA');
  insert into public.ticket_tiers (event_id, name, price_cents, qty_total) values (1, 'GA', 2500, 100), (1, 'VIP', 10000, 20), (2, 'GA', 500, null);
  insert into public.event_orders (event_id, tier_id, qty, status, checked_in_at) values (1, 1, 3, 'paid', now()), (1, 1, 2, 'paid', null), (1, 2, 1, 'paid', null), (1, 1, 4, 'pending', null), (1, 1, 1, 'refunded', null), (2, 3, 1, 'paid', null);
  create role authenticated nologin; create role anon nologin; grant usage on schema public, auth to authenticated, anon; grant select on all tables in schema public to authenticated, anon;
`;
async function fresh(up = true) { const db = new PGlite(); await db.exec(STANDIN); if (up) await db.exec(UP); return db; }
const call = async (db, uid, fn, args) => { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`); await db.exec(uid === 'anon' ? 'set role anon' : 'set role authenticated');
  try { const r = await db.query(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args); return r.rows[0].r; } finally { await db.exec('reset role'); } };
const mk = (db, uid, ev, tiers) => call(db, uid, 'kil_insert_event', [uid, 'alice', JSON.stringify(ev), JSON.stringify(tiers || [{ name: 'Free', price_cents: 0 }]), '2027-03-01T20:00:00Z', null]);
test('dashboard rows: sales, capacity, checked-in count only PAID orders; keys the old UI reads are kept', { skip }, async () => {
  const db = await fresh(); const r = await call(db, A, 'get_my_organizer_events', []); assert.equal(r.events.length, 1);
  const e = r.events[0]; assert.equal(e.paid_tickets, 6); assert.equal(e.checked_in, 3); assert.equal(e.sales_cents, 3 * 2500 + 2 * 2500 + 10000); assert.equal(e.capacity, 120); assert.equal(e.tier_count, 2);
  for (const k of ['id', 'slug', 'title', 'starts_at', 'status', 'city', 'venue', 'rsvp_count', 'ends_at', 'tz', 'cover_url']) assert.ok(k in e, k);
  assert.equal(r.connect, 'connected');
});
test('capacity is null when any tier is unlimited; another host sees only their own; signed-out refused', { skip }, async () => {
  const db = await fresh(); const r = await call(db, B, 'get_my_organizer_events', []); assert.deepEqual(r.events.map((x) => x.slug), ['bobs']); assert.equal(r.events[0].capacity, null); assert.equal(r.events[0].sales_cents, 500);
  assert.equal((await call(db, '', 'get_my_organizer_events', [])).error, 'not_authenticated');
});
test('insert: status draft is stored as draft (never published); anything else still publishes', { skip }, async () => {
  const db = await fresh(); const d = await mk(db, A, { title: 'Soon', status: 'draft' }); assert.equal(d.status, 'draft');
  const p = await mk(db, A, { title: 'Now' }); assert.equal(p.status, 'published'); const q = await mk(db, A, { title: 'Odd', status: 'weird' }); assert.equal(q.status, 'published');
  const mine = (await call(db, A, 'get_my_organizer_events', [])).events; assert.equal(mine.find((x) => x.slug === d.slug).status, 'draft');
});
test('publish draft: owner only, draft only, payouts + daily limit enforced, then it is published', { skip }, async () => {
  const db = await fresh(); const d = await mk(db, A, { title: 'Soon', status: 'draft' });
  assert.equal((await call(db, B, 'kil_publish_draft', [d.slug])).error, 'forbidden'); assert.equal((await call(db, '', 'kil_publish_draft', [d.slug])).error, 'not_authenticated');
  assert.equal((await call(db, A, 'kil_publish_draft', ['Bad Slug'])).error, 'bad_slug'); assert.equal((await call(db, A, 'kil_publish_draft', ['live-one'])).error, 'not_a_draft');
  const r = await call(db, A, 'kil_publish_draft', [d.slug]); assert.equal(r.status, 'published');
  assert.equal((await call(db, A, 'kil_publish_draft', [d.slug])).error, 'not_a_draft', 'second call');
  await assert.rejects(() => call(db, 'anon', 'kil_publish_draft', [d.slug]), /permission denied/);
});
test('publish draft: paid tier without payouts is refused and the draft stays a draft; the daily limit blocks', { skip }, async () => {
  const db = await fresh(); await db.exec(`update public.app_users set payouts_enabled = false where id = '${A}'`);
  const d = await mk(db, A, { title: 'Paid', status: 'draft' }, [{ name: 'GA', price_cents: 1500, qty_total: 10 }]);
  assert.equal((await call(db, A, 'kil_publish_draft', [d.slug])).error, 'payouts_required');
  assert.equal((await db.query(`select status from public.events where slug = $1`, [d.slug])).rows[0].status, 'draft');
  await db.exec(`update public.app_users set payouts_enabled = true where id = '${A}'; insert into public.pub_log values (1), (1)`);
  assert.equal((await call(db, A, 'kil_publish_draft', [d.slug])).error, 'publish_limit');
});
test('ROLLBACK: dashboard back to the old keys, drafts no longer stored, kil_publish_draft dropped; applies again', { skip }, async () => {
  const db = await fresh(); await db.exec(RB);
  const e = (await call(db, A, 'get_my_organizer_events', [])).events[0]; assert.ok(!('sales_cents' in e)); assert.equal(e.paid_tickets, 6);
  assert.equal((await mk(db, A, { title: 'X', status: 'draft' })).status, 'published', 'old behaviour back');
  assert.equal((await db.query(`select to_regprocedure('public.kil_publish_draft(text)') a`)).rows[0].a, null);
  await db.exec(UP); assert.equal((await mk(db, A, { title: 'Y', status: 'draft' })).status, 'draft');
});
