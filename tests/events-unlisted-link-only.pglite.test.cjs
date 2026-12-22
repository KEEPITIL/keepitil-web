'use strict';
// DRAFT migration 20261129090000_events_unlisted_link_only, run in PGlite against a stand-in of keepitil-prod (the policies exactly as found 2026-11-29,
// bigint ids as on prod). BEFORE: anon can list unlisted published events (the hole). AFTER: lists show only listed events, an unlisted event still works by
// exact id or slug through get_public_event, drafts never do, owners/admins/ticket holders are unaffected, ticket tiers and the organizer's orders still
// read (no policy recursion), and the rollback restores the original definitions.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'supabase', 'migrations'), F = '20261129090000_events_unlisted_link_only';
const mig = (s) => fs.readFileSync(path.join(dir, F + s), 'utf8');
const ORG = '11111111-1111-4111-8111-111111111111', BUYER = '22222222-2222-4222-8222-222222222222', OTHER = '33333333-3333-4333-8333-333333333333', ADMIN = '44444444-4444-4444-8444-444444444444', ORG2 = '55555555-5555-4555-8555-555555555555';
const STANDIN = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text);
create table public.app_users (id uuid primary key, handle text);
create table public.profile_owners (profile_slug text, owner_id uuid, created_at timestamptz default now());
create table public.app_admins (user_id uuid primary key);
-- the SECURITY DEFINER bodies exactly as on keepitil-prod 2026-11-29 (read with pg_get_functiondef): my_handle and my_profile_slug read DIFFERENT tables
create function public.is_admin() returns boolean language sql stable security definer set search_path to 'public' as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()); $$;
create function public.my_email() returns text language sql stable security definer set search_path to 'public', 'auth' as $$ select email from auth.users where id = auth.uid(); $$;
create function public.my_handle() returns text language sql stable security definer set search_path to 'public' as $$ select handle from public.app_users where id = auth.uid(); $$;
create function public.my_profile_slug() returns text language sql security definer set search_path to 'public' as $$ select profile_slug from public.profile_owners where owner_id = auth.uid() limit 1; $$;
create table public.events (id bigint generated always as identity primary key, slug text unique, title text, status text default 'draft', owner_handle text, submitted_by uuid,
  show_on_explore boolean not null default true, tagline text, description text, venue text, city text, state text, county text, tz text, starts_at timestamptz, ends_at timestamptz, cover_url text, genres text);
create table public.ticket_tiers (id bigint generated always as identity primary key, event_id bigint references public.events(id), name text, price_cents int);
create table public.event_orders (id bigint generated always as identity primary key, event_id bigint references public.events(id), buyer_email text, buyer_handle text, qty int, status text);
alter table public.events enable row level security; alter table public.ticket_tiers enable row level security; alter table public.event_orders enable row level security;
-- the policies exactly as on keepitil-prod 2026-11-29
create policy events_public_read on public.events for select to anon, authenticated using (status = 'published');
create policy events_owner_read on public.events for select to public using ((submitted_by = auth.uid()) or (owner_handle = my_profile_slug()) or is_admin());
create policy tiers_public_read on public.ticket_tiers for select to anon, authenticated using (exists (select 1 from events e where e.id = ticket_tiers.event_id and e.status = 'published'));
create policy event_orders_organizer_read on public.event_orders for select to authenticated using (event_id in (select events.id from events where events.owner_handle = my_handle()));
create policy event_orders_owner_read on public.event_orders for select to authenticated using (buyer_email = my_email());
insert into auth.users values ('${ORG}', 'org@example.test'), ('${BUYER}', 'buyer@example.test'), ('${OTHER}', 'other@example.test'), ('${ADMIN}', 'boss@example.test'), ('${ORG2}', 'org2@example.test');
insert into public.app_users values ('${ORG}', 'org'), ('${BUYER}', 'buyer'), ('${OTHER}', 'other'), ('${ADMIN}', 'boss'), ('${ORG2}', 'orgtwo');
insert into public.profile_owners (profile_slug, owner_id) values ('org-profile', '${ORG}'), ('orgtwo-profile', '${ORG2}');
insert into public.app_admins values ('${ADMIN}');
insert into public.events (slug, title, status, owner_handle, show_on_explore, city) values
  ('listed-show', 'Listed Show', 'published', 'org', true, 'Los Angeles'),
  ('secret-show', 'Secret Show', 'published', 'org', false, 'Los Angeles'),
  ('draft-show', 'Draft Show', 'draft', 'org', true, 'Los Angeles'),
  ('draft-secret', 'Draft Secret', 'draft', 'org', false, 'Los Angeles'),
  ('old-null', 'Old Null', 'published', 'org', true, 'Los Angeles'),
  ('slug-owned-secret', 'Slug Owned Secret', 'published', 'orgtwo-profile', false, 'Los Angeles'),
  ('archived-show', 'Archived Show', 'archived', 'org', false, 'Los Angeles');
update public.events set show_on_explore = true where slug = 'old-null';
insert into public.ticket_tiers (event_id, name, price_cents) select id, 'GA', 2000 from public.events;
insert into public.event_orders (event_id, buyer_email, buyer_handle, qty, status) select id, 'buyer@example.test', 'buyer', 1, 'paid' from public.events where slug in ('secret-show', 'slug-owned-secret', 'draft-show', 'archived-show');`;
async function db() { const { PGlite } = await import('@electric-sql/pglite'); const d = new PGlite(); await d.exec(STANDIN); return d; }
async function as(d, role, uid, sql, params) {
  await d.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${uid || ''}', false);`);
  try { return await d.query(sql, params || []); } finally { await d.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
}
const slugs = async (d, role, uid, sql) => (await as(d, role, uid, sql)).rows.map((r) => r.slug).sort();
const LIST = 'select slug from public.events order by slug';
const idOf = async (d, slug) => (await d.query('select id from public.events where slug = $1', [slug])).rows[0].id;

test('BEFORE: anon lists the unlisted published event straight from the table (the hole, reproduced)', async () => {
  const d = await db();
  assert.deepEqual(await slugs(d, 'anon', null, LIST), ['listed-show', 'old-null', 'secret-show', 'slug-owned-secret']);
});

test('PRECHECK is read-only SELECTs, and on the stand-in every row says OK', async () => {
  const d = await db(); const sql = mig('.PRECHECK.sql');
  assert.doesNotMatch(sql.replace(/^\s*--.*$/gm, ''), /\b(insert|update|delete|create|drop|alter|grant|revoke|truncate)\b/i);
  const rows = (await d.query(sql)).rows;
  const bad = rows.filter((r) => r.result === 'MISMATCH');
  // the stand-in uses bigint ids and the same policies, so the only non-OK rows allowed are the information row
  assert.deepEqual(bad.map((r) => r.check), [], JSON.stringify(rows));
  assert.ok(rows.some((r) => /unlisted right now/.test(r.check) && r.result === '2'));
});

test('guard: the draft refuses to run when the live policy is not the one it was written against, and when it was already applied', async () => {
  const d = await db();
  await d.exec(`drop policy events_public_read on public.events; create policy events_public_read on public.events for select to anon, authenticated using (status in ('published','cancelled'))`);
  await assert.rejects(d.exec(mig('.sql')), /events_public_read is not the expected definition/);
  await d.exec('rollback');
  const o = await db();
  await o.exec(`drop policy event_orders_organizer_read on public.event_orders; create policy event_orders_organizer_read on public.event_orders for select to authenticated using (event_id in (select events.id from events where events.owner_handle = my_profile_slug()))`);
  await assert.rejects(o.exec(mig('.sql')), /event_orders_organizer_read is not the expected definition/);
  await o.exec('rollback');
  const e = await db(); await e.exec(mig('.sql'));
  await assert.rejects(e.exec(mig('.sql')), /already applied|not the expected definition/);
});

test('AFTER: anon and signed-in strangers list only listed events; Explore/Scene/sitemap lists are unchanged', async () => {
  const d = await db(); await d.exec(mig('.sql'));
  assert.deepEqual(await slugs(d, 'anon', null, LIST), ['listed-show', 'old-null']);
  assert.deepEqual(await slugs(d, 'authenticated', OTHER, LIST), ['listed-show', 'old-null']);
  // the exact queries the site makes: Explore filter, homepage calendar filter, sitemap list (status published + show_on_explore)
  const explore = `select slug from public.events where status = 'published' and (show_on_explore is null or show_on_explore = true) order by slug`;
  const sitemap = `select slug from public.events where status = 'published' order by slug`;
  assert.deepEqual(await slugs(d, 'anon', null, explore), ['listed-show', 'old-null']);
  const before = await db();
  assert.deepEqual(await slugs(before, 'anon', null, explore), ['listed-show', 'old-null'], 'same rows as before the migration');
  assert.deepEqual(await slugs(d, 'anon', null, sitemap), ['listed-show', 'old-null'], 'the sitemap list can no longer even see the unlisted slug');
  assert.deepEqual(await slugs(d, 'anon', null, `select slug from public.events where id = ${await idOf(d, 'secret-show')}`), [], 'a direct table read by id returns nothing');
});

test('get_public_event: an unlisted event works by exact id or exact slug; drafts, unknown, fuzzy and empty calls return nothing; it never lists', async () => {
  const d = await db(); await d.exec(mig('.sql'));
  const secret = await idOf(d, 'secret-show'), draft = await idOf(d, 'draft-secret');
  for (const [role, uid] of [['anon', null], ['authenticated', OTHER]]) {
    const byId = (await as(d, role, uid, `select * from public.get_public_event(${secret})`)).rows;
    assert.equal(byId.length, 1); assert.equal(byId[0].slug, 'secret-show'); assert.equal(byId[0].listed, false);
    const bySlug = (await as(d, role, uid, `select * from public.get_public_event(p_slug => 'secret-show')`)).rows;
    assert.equal(bySlug.length, 1); assert.equal(bySlug[0].slug, 'secret-show'); assert.equal(String(bySlug[0].id), String(secret));
    assert.equal((await as(d, role, uid, `select * from public.get_public_event(${draft})`)).rows.length, 0, 'a draft is never returned (NEGATIVE CONTROL)');
    assert.equal((await as(d, role, uid, `select * from public.get_public_event(p_slug => 'draft-show')`)).rows.length, 0);
    assert.equal((await as(d, role, uid, `select * from public.get_public_event(999999)`)).rows.length, 0);
    assert.equal((await as(d, role, uid, `select * from public.get_public_event(p_slug => 'secret')`)).rows.length, 0, 'exact only: a partial slug finds nothing');
    assert.equal((await as(d, role, uid, `select * from public.get_public_event(p_slug => 'SECRET-SHOW')`)).rows.length, 0, 'exact only: no case folding');
    assert.equal((await as(d, role, uid, `select * from public.get_public_event()`)).rows.length, 0, 'no argument is not "list everything"');
    assert.equal((await as(d, role, uid, `select * from public.get_public_event(null, null)`)).rows.length, 0);
  }
  const listed = (await as(d, 'anon', null, `select * from public.get_public_event(p_slug => 'listed-show')`)).rows[0];
  assert.equal(listed.listed, true);
});

test('get_public_event is SECURITY DEFINER with a fixed empty search_path, granted to anon and authenticated, not to public', async () => {
  const d = await db(); await d.exec(mig('.sql'));
  const r = (await d.query(`select p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u,
    exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee = 0) pub
    from pg_proc p where proname = 'get_public_event'`)).rows[0];
  assert.equal(r.prosecdef, true); assert.match(String(r.proconfig), /search_path=""/); assert.equal(r.a, true); assert.equal(r.u, true); assert.equal(r.pub, false);
  for (const fn of ['kil_event_is_published', 'kil_ticket_holder_of']) {
    const h = (await d.query(`select prosecdef, proconfig from pg_proc where proname = '${fn}'`)).rows[0];
    assert.equal(h.prosecdef, true, fn); assert.match(String(h.proconfig), /search_path=""/, fn);
  }
});

test('AFTER: ticket holders and admins are unaffected; a stranger is not; owner_read behaves exactly as before (it matches profile slug / submitter, NOT the handle)', async () => {
  const d = await db();
  const before = await slugs(d, 'authenticated', ORG, LIST);
  await d.exec(mig('.sql'));
  const ALL = ['archived-show', 'draft-secret', 'draft-show', 'listed-show', 'old-null', 'secret-show', 'slug-owned-secret'];
  assert.deepEqual(await slugs(d, 'authenticated', ADMIN, LIST), ALL, 'admin sees everything');
  assert.deepEqual(await slugs(d, 'authenticated', BUYER, LIST), ['listed-show', 'old-null', 'secret-show', 'slug-owned-secret'], 'the buyer also sees the unlisted events they hold a ticket for (and no draft/archived)');
  assert.deepEqual(await slugs(d, 'authenticated', OTHER, LIST), ['listed-show', 'old-null'], 'NEGATIVE CONTROL: a stranger does not');
  // events_owner_read is untouched: with the prod bodies, ORG (handle org, slug org-profile) matches none of its own rows by owner_handle, ORG2 matches the slug-owned one
  assert.deepEqual(await slugs(d, 'authenticated', ORG2, LIST), ['listed-show', 'old-null', 'slug-owned-secret']);
  assert.deepEqual(await slugs(d, 'authenticated', ORG, LIST), before.filter((s) => ['listed-show', 'old-null'].includes(s)).sort(), 'ORG: same as a stranger on the table, as before for rows the owner_read policy does not match');
  const mine = (await as(d, 'authenticated', BUYER, `select o.id, e.slug from public.event_orders o left join public.events e on e.id = o.event_id order by e.slug`)).rows;
  assert.deepEqual(mine.map((r) => r.slug), ['archived-show', 'draft-show', 'secret-show', 'slug-owned-secret'].map((s) => (['archived-show', 'draft-show'].includes(s) ? null : s)).sort((x, y) => (x === null) - (y === null) || String(x).localeCompare(String(y))), 'My tickets embed: unlisted events resolve, draft/archived do not (they never did)');
});

test('ORGANIZER ORDERS (Grok must-fix): my_handle() and my_profile_slug() differ; the organizer of a published+unlisted event keeps its orders with owner_handle = handle AND with owner_handle = slug, with null submitted_by', async () => {
  const d = await db();
  // prod reality: handle != slug for both organizers, submitted_by is null everywhere
  assert.equal((await d.query(`select count(*)::int n from public.events where submitted_by is not null`)).rows[0].n, 0);
  const handle = (await as(d, 'authenticated', ORG, `select public.my_handle() h, public.my_profile_slug() s`)).rows[0];
  assert.notEqual(handle.h, handle.s);
  // BEFORE the migration the policy only matches owner_handle = my_handle(): ORG sees its handle-owned orders, ORG2 (event stored under the slug) sees none
  const beforeOrg = (await as(d, 'authenticated', ORG, `select count(*)::int n from public.event_orders`)).rows[0].n;
  assert.equal(beforeOrg, 1, 'TODAY on prod-shaped data: the old policy\'s events subquery runs as the caller, so only the published event (public_read) resolves; the organizer\'s draft and archived orders are already invisible');
  await d.exec(mig('.sql'));
  const org = (await as(d, 'authenticated', ORG, `select o.id, e.slug from public.event_orders o left join public.events e on e.id = o.event_id order by o.id`)).rows;
  assert.equal(org.length, 3, 'owner_handle = handle: the published+unlisted event, the draft and the archived one: the organizer sees all three (the old policy showed 1 of 3)');
  assert.equal((await as(d, 'authenticated', ORG2, `select count(*)::int n from public.event_orders`)).rows[0].n, 1, 'owner_handle = profile slug: the organizer of slug-owned-secret sees it (the old policy would not)');
  assert.equal((await as(d, 'authenticated', OTHER, `select count(*)::int n from public.event_orders`)).rows[0].n, 0, 'NEGATIVE CONTROL: a stranger sees 0');
  assert.equal((await as(d, 'authenticated', ADMIN, `select count(*)::int n from public.event_orders`)).rows[0].n, 0, 'admin is NOT added by this policy (no is_admin in the predicate)');
  assert.equal((await as(d, 'authenticated', BUYER, `select count(*)::int n from public.event_orders`)).rows[0].n, 4, 'the buyer still sees every order of their own');
  assert.equal((await as(d, 'anon', null, `select count(*)::int n from public.event_orders`)).rows[0].n, 0, 'anon sees nothing');
  });

test('submitted_by also counts as organizer (events_owner_read\'s rule), and an event with neither match stays hidden', async () => {
  const d = await db(); await d.exec(mig('.sql'));
  await d.exec(`update public.events set owner_handle = 'someone-else', submitted_by = '${OTHER}' where slug = 'secret-show'`);
  assert.equal((await as(d, 'authenticated', OTHER, `select count(*)::int n from public.event_orders`)).rows[0].n, 1, 'the submitter sees the orders');
  assert.equal((await as(d, 'authenticated', ORG, `select count(*)::int n from public.event_orders`)).rows[0].n, 2, 'ORG lost secret-show once it stopped being theirs');
});

test('kil_is_event_organizer: SECURITY DEFINER, empty search_path, granted to authenticated only, bigint argument, null-safe', async () => {
  const d = await db(); await d.exec(mig('.sql'));
  const r = (await d.query(`select p.prosecdef, p.proconfig, pg_get_function_identity_arguments(p.oid) args,
      has_function_privilege('authenticated', p.oid, 'execute') u, has_function_privilege('anon', p.oid, 'execute') a,
      exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee = 0) pub
    from pg_proc p where proname = 'kil_is_event_organizer'`)).rows[0];
  assert.equal(r.prosecdef, true); assert.match(String(r.proconfig), /search_path=""/); assert.equal(r.args, 'p_event_id bigint');
  assert.equal(r.u, true); assert.equal(r.a, false); assert.equal(r.pub, false);
  assert.equal((await as(d, 'authenticated', ORG, `select public.kil_is_event_organizer(null) v`)).rows[0].v, false);
  await assert.rejects(as(d, 'anon', null, `select public.kil_is_event_organizer(1)`), /permission denied/);
  const src = (await d.query(`select pg_get_functiondef(oid) d from pg_proc where proname = 'kil_is_event_organizer'`)).rows[0].d;
  assert.doesNotMatch(src, /is_admin/);
});

test('AFTER: no policy recursion: organizer, buyer and stranger all read event_orders; events and tiers reads still work in the same session', async () => {
  const d = await db(); await d.exec(mig('.sql'));
  for (const [uid, n] of [[ORG, 3], [ORG2, 1], [BUYER, 4], [OTHER, 0]]) assert.equal((await as(d, 'authenticated', uid, `select count(*)::int n from public.event_orders`)).rows[0].n, n);
  assert.ok((await as(d, 'authenticated', BUYER, `select count(*)::int n from public.events`)).rows[0].n > 0);
});

test('AFTER: ticket tiers of a published unlisted event stay readable (the link can still sell tickets); a draft event\'s tiers do not', async () => {
  const d = await db(); await d.exec(mig('.sql'));
  const byEvent = async (slug, role, uid) => (await as(d, role, uid, `select count(*)::int n from public.ticket_tiers where event_id = ${await idOf(d, slug)}`)).rows[0].n;
  assert.equal(await byEvent('secret-show', 'anon', null), 1, 'unlisted but published: tiers readable');
  assert.equal(await byEvent('listed-show', 'anon', null), 1);
  assert.equal(await byEvent('draft-show', 'anon', null), 0, 'NEGATIVE CONTROL: a draft event has no public tiers');
  assert.equal(await byEvent('draft-secret', 'authenticated', OTHER), 0);
});

test('ROLLBACK restores the exact original definitions and the hole reopens', async () => {
  const d = await db();
  const snap = async () => (await d.query(`select tablename, policyname, cmd, roles::text r, qual from pg_policies where tablename in ('events','ticket_tiers','event_orders') order by 1,2`)).rows;
  const orig = await snap();
  await d.exec(mig('.sql'));
  assert.notDeepEqual(await snap(), orig);
  await d.exec(mig('.rollback.sql'));
  assert.deepEqual(await snap(), orig, 'policies are byte-identical to before');
  assert.equal((await d.query(`select count(*)::int n from pg_proc where proname in ('get_public_event','kil_ticket_holder_of','kil_event_is_published','kil_is_event_organizer')`)).rows[0].n, 0);
  assert.match((await d.query(`select regexp_replace(qual, '\\s+', ' ', 'g') q from pg_policies where policyname = 'event_orders_organizer_read'`)).rows[0].q, /^\(event_id IN \( SELECT events\.id FROM events WHERE \(events\.owner_handle = my_handle\(\)\)\)\)$/, 'the organizer policy qual is the pinned original');
  assert.deepEqual(await slugs(d, 'anon', null, LIST), ['listed-show', 'old-null', 'secret-show', 'slug-owned-secret'], 'back to the original behaviour');
});

test('the draft is one transaction and the files state they are DRAFT / NOT APPLIED', () => {
  const sql = mig('.sql'), rb = mig('.rollback.sql');
  assert.match(sql, /^-- DRAFT: NOT APPLIED/); assert.match(sql, /\nbegin;\n/); assert.match(sql, /\ncommit;\n$/);
  assert.match(rb, /\nbegin;\n/); assert.match(rb, /\ncommit;\n$/);
  assert.doesNotMatch(sql.replace(/^\s*--.*$/gm, ''), /\bservice_role\b/);
});
