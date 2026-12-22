// G4 draft-paid-tiers: a host without payouts can SAVE and EDIT a draft that has paid tiers; publishing still needs payouts. Real PGlite, prod function bodies.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/draft-paid-tiers.pglite.test.mjs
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
const MY_EVENTS = rd('20261202180000_my_events.sql');                 // kil_insert_event (draft-capable) + kil_publish_draft
const PROD = rd('20261205100000_draft_paid_tiers.rollback.sql');      // the two keepitil-prod bodies as read on 2026-12-05
const UP = rd('20261205100000_draft_paid_tiers.sql');
const PROD_MD5 = { kil_publish_own_event: 'cbd7d4d639977d4819463feeb28510c1', kil_update_own_event: 'e7252729a23a6863a21a4cfa912c95e4' };
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
// keepitil-prod bodies of the three helpers the two functions call (pg_get_functiondef, 2026-12-05)
const PROD_HELPERS = `
CREATE OR REPLACE FUNCTION public.kil_bad_link(v text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $function$
  select coalesce(btrim(v), '') <> '' and btrim(v) !~* '^https://\\S+$';
$function$;
CREATE OR REPLACE FUNCTION public.kil_caller_handle() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  select a.handle from public.app_users a where a.id = auth.uid() limit 1;
$function$;
CREATE OR REPLACE FUNCTION public.kil_tiers_problem(p_tiers jsonb) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
declare
  t jsonb;
  priced boolean := false;
  n int := 0;
  price numeric;
begin
  if p_tiers is null or jsonb_typeof(p_tiers) <> 'array' then
    return null;
  end if;
  for t in select * from jsonb_array_elements(p_tiers) loop
    n := n + 1;
    if n > 10 then return 'too_many_tiers'; end if;
    if coalesce(t->>'price_cents', '') !~ '^[0-9]{1,7}$' and coalesce(t->>'price_cents', '') <> '' then return 'bad_price'; end if;
    price := coalesce(nullif(t->>'price_cents', ''), '0')::numeric;
    if price > 0 then priced := true; end if;
    if coalesce(t->>'qty_total', '') <> '' and t->>'qty_total' !~ '^[0-9]{1,6}$' then return 'bad_quantity'; end if;
  end loop;
  if priced and not (public.is_admin() or coalesce((select a.payouts_enabled from public.app_users a where a.id = auth.uid()), false)) then
    return 'payouts_required';
  end if;
  return null;
end;
$function$;`;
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
  create function public.is_admin() returns boolean language sql stable as $$ select false $$;
  create function public.events_apply_extras(p_id bigint, p_ev jsonb) returns void language sql as $$ select 1 $$;
  create function public.kil_event_has_sales(p_id bigint) returns boolean language sql stable as $$ select exists (select 1 from public.event_orders where event_id = p_id and status = 'paid') $$;
  create function public.kil_err(p_code text, p_message text) returns jsonb language sql immutable as $$ select jsonb_build_object('error', p_code, 'message', p_message) $$;
  create function public.kil_event_id_for_slug(p_slug text) returns bigint language sql stable security definer as $$ select id from public.events where slug = p_slug limit 1 $$;
  create function public.kil_row_owned(p_id bigint) returns boolean language sql stable security definer as $$
    select coalesce((select e.submitted_by = auth.uid() from public.events e where e.id = p_id), false) and auth.uid() is not null $$;
  create function public.kil_publish_room(p_adding int) returns boolean language sql as $$ select true $$;
  ${PROD_HELPERS}
  insert into auth.users values ('${A}', 'a@x.test', now()), ('${B}', 'b@x.test', now());
  insert into public.app_users values ('${A}', 'alice', 'acct_1', true), ('${B}', 'bob', null, false);
  insert into public.events (slug, owner_handle, submitted_by, title, status, source, starts_at, cover_url, venue, city) values
    ('bob-live', 'bob', '${B}', 'Bob Live', 'published', 'organizer', now() + interval '5 days', 'https://x/c.jpg', 'Hall', 'LA');
  insert into public.ticket_tiers (event_id, name, price_cents) values (1, 'Free', 0);
  create role authenticated nologin; create role anon nologin; grant usage on schema public, auth to authenticated, anon; grant select on all tables in schema public to authenticated, anon;
`;
async function fresh(up = true) { const db = new PGlite(); await db.exec(STANDIN); await db.exec(MY_EVENTS); await db.exec(PROD); if (up) await db.exec(UP); return db; }
const call = async (db, uid, fn, args) => { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`); await db.exec('set role authenticated');
  try { const r = await db.query(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args); return r.rows[0].r; } finally { await db.exec('reset role'); } };
const EV = (o) => JSON.stringify(Object.assign({ title: 'Bob Night', starts_at: '2027-03-01T20:00:00Z', venue: 'Hall', city: 'LA', cover_url: 'https://x/c.jpg' }, o));
const PAID = JSON.stringify([{ name: 'GA', price_cents: 2500, qty_total: 100 }]);
const md5s = async (db) => Object.fromEntries((await db.query(`select p.proname, md5(p.prosrc) m from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('kil_publish_own_event','kil_update_own_event')`)).rows.map((r) => [r.proname, r.m]));

test('the rollback file is byte-for-byte the keepitil-prod bodies (md5 of prosrc matches what prod reported)', { skip }, async () => {
  const db = await fresh(false); assert.deepEqual(await md5s(db), PROD_MD5);
  await db.exec(UP); const after = await md5s(db); for (const k of Object.keys(PROD_MD5)) assert.notEqual(after[k], PROD_MD5[k], k + ' changes when applied');
  await db.exec(PROD); assert.deepEqual(await md5s(db), PROD_MD5, 'applying the rollback restores prod exactly');
});

test('G4: a host WITHOUT payouts saves a draft with a paid tier, and can edit that draft with paid tiers', { skip }, async () => {
  const db = await fresh(); const r = await call(db, B, 'kil_publish_own_event', [EV({ status: 'draft' }), PAID]);
  assert.equal(r.error, undefined, JSON.stringify(r)); const slug = r.slug; assert.ok(slug);
  const row = (await db.query('select status from public.events where slug = $1', [slug])).rows[0]; assert.equal(row.status, 'draft');
  assert.deepEqual((await db.query('select price_cents from public.ticket_tiers t join public.events e on e.id = t.event_id where e.slug = $1', [slug])).rows.map((x) => x.price_cents), [2500]);
  const u = await call(db, B, 'kil_update_own_event', [slug, EV({ title: 'Bob Night 2' }), JSON.stringify([{ name: 'GA', price_cents: 3000 }, { name: 'VIP', price_cents: 9000 }])]);
  assert.equal(u.error, undefined, JSON.stringify(u)); assert.equal(u.status, 'draft'); assert.equal(u.tiers_updated, true);
});

test('G4: publishing still needs payouts: kil_publish_draft refuses the paid draft, and it stays a draft', { skip }, async () => {
  const db = await fresh(); const r = await call(db, B, 'kil_publish_own_event', [EV({ status: 'draft' }), PAID]);
  const p = await call(db, B, 'kil_publish_draft', [r.slug]); assert.equal(p.error, 'payouts_required');
  assert.equal((await db.query('select status from public.events where slug = $1', [r.slug])).rows[0].status, 'draft');
});

test('NEGATIVE CONTROLS: a non-draft create, an edit of a published event, and the old prod bodies all still refuse paid tiers without payouts', { skip }, async () => {
  const db = await fresh();
  assert.equal((await call(db, B, 'kil_publish_own_event', [EV({}), PAID])).error, 'payouts_required', 'publish straight away');
  assert.equal((await call(db, B, 'kil_publish_own_event', [EV({ status: 'published' }), PAID])).error, 'payouts_required');
  assert.equal((await call(db, B, 'kil_update_own_event', ['bob-live', EV({}), PAID])).error, 'payouts_required', 'a live event cannot gain paid tiers');
  const old = await fresh(false); assert.equal((await call(old, B, 'kil_publish_own_event', [EV({ status: 'draft' }), PAID])).error, 'payouts_required', 'the bug, on the prod bodies');
});

test('drafts still get every other tier check (price, quantity, count), and a host WITH payouts is unaffected', { skip }, async () => {
  const db = await fresh();
  assert.equal((await call(db, B, 'kil_publish_own_event', [EV({ status: 'draft' }), JSON.stringify([{ name: 'GA', price_cents: '12.50' }])])).error, 'bad_price');
  assert.equal((await call(db, B, 'kil_publish_own_event', [EV({ status: 'draft' }), JSON.stringify([{ name: 'GA', price_cents: 100, qty_total: 'lots' }])])).error, 'bad_quantity');
  assert.equal((await call(db, B, 'kil_publish_own_event', [EV({ status: 'draft' }), JSON.stringify(Array.from({ length: 11 }, (_, i) => ({ name: 'T' + i, price_cents: 100 })))])).error, 'too_many_tiers');
  const a = await call(db, A, 'kil_publish_own_event', [EV({ title: 'Alice Night' }), PAID]); assert.equal(a.error, undefined, JSON.stringify(a));
});
