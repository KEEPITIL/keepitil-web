// ADMIN_CONNECT_profiles.DRAFT.sql (+ rollback) run for real in PGlite against a stand-in of public.profile_meta and public.venues (columns/checks as read on keepitil-prod 2026-12-22, read-only).
// KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/admin-connect.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'docs', 'proposed', f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const UP = rd('ADMIN_CONNECT_profiles.DRAFT.sql'), DOWN = rd('ADMIN_CONNECT_profiles.DRAFT.rollback.sql');
const ADM = '44444444-4444-4444-8444-444444444444', USR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const STANDIN = `
  create role anon nologin; create role authenticated nologin; create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public to anon, authenticated; grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  create table public.app_admins (user_id uuid primary key);
  create function public.is_admin() returns boolean language sql stable security definer set search_path to 'public' as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
  insert into public.app_admins values ('${ADM}');
  create table public.profile_meta (slug text primary key, display_name text, handle text, location text, bio text, tagline text, about text, avatar_url text, account_type text, entity_category text, status text default 'review',
    sources jsonb not null default '[]', socials jsonb not null default '{}', links jsonb, last_reviewed_at timestamptz,
    plan_tier text not null default 'free', plan_paid_until timestamptz, updated_at timestamptz not null default now(),
    constraint profile_meta_account_type_check check (account_type is null or account_type = any (array['editorial_artist','editorial_venue','editorial_organizer','editorial_brand','subscriber_profile'])),
    constraint profile_meta_plan_tier_chk check (plan_tier = any (array['free','general'])));
  -- the three REAL triggers of prod's profile_meta, copied from pg_get_functiondef on 2026-12-22 (read only)
  create function public.kil_profile_meta_status_guard() returns trigger language plpgsql security definer set search_path to '' as $f$
  begin
    if auth.uid() is null or public.is_admin() then return new; end if;
    if tg_op = 'INSERT' then
      if new.status is null or new.status not in ('draft', 'review', 'published') then new.status := 'review'; end if;
    elsif new.status is distinct from old.status
          and (old.status is null or old.status not in ('draft', 'review', 'published')
               or new.status is null or new.status not in ('draft', 'review', 'published')) then
      new.status := old.status;
    end if;
    return new;
  end $f$;
  create function public.profile_meta_plan_guard() returns trigger language plpgsql set search_path to '' as $f$
  begin
    if current_user in ('anon','authenticated') and not coalesce(public.is_admin(), false) then
      if tg_op = 'INSERT' then new.plan_tier := 'free'; new.plan_paid_until := null;
      else new.plan_tier := old.plan_tier; new.plan_paid_until := old.plan_paid_until; end if;
    end if;
    return new;
  end $f$;
  create function public.profile_meta_publish_gate() returns trigger language plpgsql set search_path to '' as $f$
  declare extras int; missing text[] := '{}'; owner_pub boolean := (auth.uid() is not null and not public.is_admin());
  begin
    if new.status is distinct from 'published' then return new; end if;
    if tg_op = 'UPDATE' and old.status = 'published' then return new; end if;
    if nullif(btrim(coalesce(new.display_name,'')),'') is null then missing := missing || 'public name'::text; end if;
    if new.account_type is null then missing := missing || 'account_type (never NULL)'::text; end if;
    if nullif(btrim(coalesce(new.entity_category,'')),'') is null then missing := missing || 'entity category'::text; end if;
    if not owner_pub and (jsonb_typeof(new.sources) is distinct from 'array' or not exists (select 1 from jsonb_array_elements(new.sources) s where coalesce(s->>'url','') <> '' and (s->>'http_status') = '200')) then
      missing := missing || 'at least one verified source URL returning 200'::text; end if;
    if nullif(btrim(coalesce(new.about, new.bio, '')),'') is null then missing := missing || 'short description'::text; end if;
    if not owner_pub and new.last_reviewed_at is null then missing := missing || 'last_reviewed_at'::text; end if;
    if array_length(missing, 1) is not null then
      raise exception 'profile "%" cannot be published — missing: %', new.slug, array_to_string(missing, ', ') using errcode = 'check_violation'; end if;
    extras := (case when nullif(btrim(coalesce(new.avatar_url,'')),'') is not null then 1 else 0 end) + (case when nullif(btrim(coalesce(new.location,'')),'') is not null then 1 else 0 end)
            + (case when nullif(btrim(coalesce(new.entity_category,'')),'') is not null then 1 else 0 end)
            + (case when coalesce(jsonb_typeof(new.socials),'') = 'object' and (select count(*) from jsonb_object_keys(new.socials)) > 0 then 1 else 0 end)
            + (case when coalesce(jsonb_typeof(new.links),'') = 'array' and jsonb_array_length(new.links) > 0 then 1 else 0 end);
    if extras < 2 then raise exception 'profile "%" cannot be published — needs at least 2 of: image, location, genre/industry, relationship, working link (has %)', new.slug, extras using errcode = 'check_violation'; end if;
    return new;
  end $f$;
  create trigger kil_profile_meta_status_guard before insert or update on public.profile_meta for each row execute function public.kil_profile_meta_status_guard();
  create trigger profile_meta_plan_guard_trg before insert or update on public.profile_meta for each row execute function public.profile_meta_plan_guard();
  create trigger profile_meta_publish_gate_trg before insert or update on public.profile_meta for each row execute function public.profile_meta_publish_gate();
  create table public.venues (slug text primary key, name text not null, tagline text, city text, address text, about text, booking_note text, owner_handle text, created_at timestamptz not null default now(),
    status text not null check (status in ('published','draft')));
  set session_replication_role = replica;
  insert into public.profile_meta (slug, display_name, handle, location, account_type, entity_category, status, plan_tier) values
    ('nick-doe', 'Nick Doe', 'nick', 'LA', 'editorial_artist', 'artist', 'published', 'general'), ('brandy', 'Brandy', 'brandy', 'SF', 'editorial_brand', null, 'review', 'free'),
    ('sub1', 'Sub One', 'sub1', null, 'subscriber_profile', 'venue', 'published', 'free');
  update public.profile_meta set sources = '[{"url":"https://x.example","http_status":"200"}]', about = 'About text', last_reviewed_at = now(), avatar_url = 'a.png' where slug in ('nick-doe', 'brandy'); update public.profile_meta set entity_category = 'brand' where slug = 'brandy';
  set session_replication_role = origin;
  grant select, update on public.profile_meta to authenticated;
  insert into public.venues (slug, name, city, status) values ('the-room', 'The Room', 'Long Beach', 'published'), ('old-hall', 'Old Hall', 'Oakland', 'draft');
`;
async function fresh() { const db = new PGlite(); await db.exec(STANDIN); await db.exec(UP); return db; }
async function call(db, role, uid, sql) {
  await db.exec(`set role ${role}`); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`);
  try { return (await db.query(sql)).rows[0].j; } finally { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '', false)`); }
}
const A = (db, sql) => call(db, 'authenticated', ADM, sql);
const OWNER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const q1 = async (db, sql) => (await db.query(sql)).rows;

test('non-admins get forbidden from every function; anon cannot execute', { skip }, async () => {
  const db = await fresh();
  for (const sql of ["select public.admin_list_profiles() j", "select public.admin_set_profile_status('nick-doe','hidden') j", `select public.admin_edit_profile('nick-doe', '{"tagline":"x"}') j`,
    "select public.admin_list_venues() j", "select public.admin_get_profile('nick-doe') j", "select public.admin_get_venue('the-room') j", "select public.admin_set_venue_status('the-room','draft') j", `select public.admin_edit_venue('the-room', '{"city":"x"}') j`]) {
    assert.equal((await call(db, 'authenticated', USR, sql)).error, 'forbidden', sql);
    await assert.rejects(() => call(db, 'anon', null, sql), /permission denied/, sql);
  }
  assert.equal((await q1(db, 'select count(*)::int n from public.admin_connect_audit'))[0].n, 0);
});

test('list: filters by category/status, counts, search', { skip }, async () => {
  const db = await fresh();
  const all = await A(db, 'select public.admin_list_profiles() j');
  assert.equal(all.rows.length, 3); assert.deepEqual([all.counts.all, all.counts.artists, all.counts.brands, all.counts.venues, all.counts.review, all.counts.hidden], [3, 1, 1, 1, 1, 0]);
  assert.deepEqual((await A(db, "select public.admin_list_profiles('brands') j")).rows.map((r) => r.slug), ['brandy']);
  assert.deepEqual((await A(db, "select public.admin_list_profiles('venues') j")).rows.map((r) => r.slug), ['sub1']);
  assert.deepEqual((await A(db, "select public.admin_list_profiles('review') j")).rows.map((r) => r.slug), ['brandy']);
  assert.deepEqual((await A(db, "select public.admin_list_profiles('all','nick') j")).rows.map((r) => r.slug), ['nick-doe']);
  assert.equal((await A(db, "select public.admin_list_profiles('bogus') j")).error, 'bad filter');
  assert.deepEqual((await A(db, "select public.admin_list_venues('draft') j")).rows.map((r) => r.slug), ['old-hall']);
});

test('status: hide, show, publish from review; no-ops and bad input refused; audited; rows never removed', { skip }, async () => {
  const db = await fresh();
  assert.equal((await A(db, "select public.admin_set_profile_status('nick-doe','hidden','spam') j")).ok, true);
  assert.equal((await q1(db, "select status s from public.profile_meta where slug='nick-doe'"))[0].s, 'hidden');
  assert.equal((await A(db, "select public.admin_set_profile_status('nick-doe','hidden') j")).error, 'already hidden');
  assert.equal((await A(db, "select public.admin_set_profile_status('nick-doe','published') j")).ok, true);
  assert.equal((await A(db, "select public.admin_set_profile_status('brandy','published') j")).ok, true);
  assert.equal((await A(db, "select public.admin_set_profile_status('nope','hidden') j")).error, 'no such profile');
  assert.equal((await A(db, "select public.admin_set_profile_status('nick-doe','deleted') j")).error, 'bad input');
  assert.equal((await A(db, "select public.admin_set_venue_status('the-room','draft') j")).ok, true);
  assert.equal((await A(db, "select public.admin_set_venue_status('the-room','draft') j")).error, 'already draft');
  assert.equal((await A(db, "select public.admin_set_venue_status('the-room','hidden') j")).error, 'bad input');
  assert.deepEqual((await q1(db, 'select kind, action from public.admin_connect_audit order by id')).map((r) => r.kind + ':' + r.action), ['profile:status', 'profile:status', 'profile:status', 'venue:status']);
  assert.equal((await q1(db, 'select count(*)::int n from public.profile_meta'))[0].n, 3);
  assert.equal((await q1(db, 'select count(*)::int n from public.venues'))[0].n, 2);
});

test('edit: whitelist only, category checked, before/after audited, plan/account_type/owner never touched', { skip }, async () => {
  const db = await fresh();
  const r = await A(db, `select public.admin_edit_profile('nick-doe', '{"display_name":"Nick D.","tagline":"House DJ","entity_category":"brand","location":null}', 'fix') j`);
  assert.equal(r.ok, true);
  const p = (await q1(db, "select * from public.profile_meta where slug='nick-doe'"))[0];
  assert.deepEqual([p.display_name, p.tagline, p.entity_category, p.location, p.account_type, p.plan_tier], ['Nick D.', 'House DJ', 'brand', null, 'editorial_artist', 'general']);
  const au = (await q1(db, "select before, after from public.admin_connect_audit where action='edit'"))[0];
  assert.equal(au.before.display_name, 'Nick Doe'); assert.equal(au.before.location, 'LA'); assert.equal(au.after.display_name, 'Nick D.');
  for (const [f, e] of [['{"plan_tier":"general"}', /field not editable/], ['{"account_type":"editorial_brand"}', /field not editable/], ['{"entity_category":"cannabis"}', /bad category/], ['{"display_name":"  "}', /name required/], ['{"tagline":5}', /bad value/], ['{}', /bad input/]])
    assert.match((await A(db, `select public.admin_edit_profile('nick-doe', '${f}') j`)).error, e, f);
  assert.match((await A(db, `select public.admin_edit_profile('nick-doe', '{"tagline":"${'x'.repeat(201)}"}') j`)).error, /too long/);
  assert.equal((await A(db, `select public.admin_edit_profile('zzz', '{"tagline":"x"}') j`)).error, 'no such profile');
  assert.equal((await A(db, `select public.admin_edit_venue('the-room', '{"name":"The Room 2","booking_note":"call us"}') j`)).ok, true);
  assert.equal((await A(db, `select public.admin_edit_venue('the-room', '{"owner_handle":"x"}') j`)).error, 'field not editable: owner_handle');
  assert.deepEqual((await q1(db, "select name, booking_note, owner_handle from public.venues where slug='the-room'"))[0], { name: 'The Room 2', booking_note: 'call us', owner_handle: null });
});

test('PROD TRIGGERS (copied from prod): admin hide with status hidden sticks (status guard passes admins); an owner can neither set nor clear it', { skip }, async () => {
  const db = await fresh();
  assert.equal((await A(db, "select public.admin_set_profile_status('nick-doe','hidden') j")).ok, true);
  assert.equal((await q1(db, "select status s from public.profile_meta where slug='nick-doe'"))[0].s, 'hidden');
  await db.exec(`set role authenticated`); await db.exec(`select set_config('request.jwt.claim.sub', '${OWNER}', false)`);
  await db.exec("update public.profile_meta set status = 'published' where slug = 'nick-doe'");     // an owner tries to un-hide: the guard keeps 'hidden'
  await db.exec(`reset role`); await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
  assert.equal((await q1(db, "select status s from public.profile_meta where slug='nick-doe'"))[0].s, 'hidden', 'owner cannot clear hidden');
  assert.equal((await A(db, "select public.admin_set_profile_status('nick-doe','hidden') j")).error, 'already hidden');
});

test('PROD PUBLISH GATE: showing a profile that fails the gate returns the gate text, changes nothing, audits nothing; once complete it publishes', { skip }, async () => {
  const db = await fresh();
  await db.exec("update public.profile_meta set sources = '[]', about = null, last_reviewed_at = null where slug = 'nick-doe'");
  await A(db, "select public.admin_set_profile_status('nick-doe','hidden') j");
  const n0 = (await q1(db, 'select count(*)::int n from public.admin_connect_audit'))[0].n;
  let r = await A(db, "select public.admin_set_profile_status('nick-doe','published') j");        // no sources, no description, no review date in the stand-in row
  assert.equal(r.ok, false); assert.equal(r.gate, true);
  assert.match(r.error, /cannot be published — missing: .*about|short description/); assert.match(r.error, /verified source URL/); assert.match(r.error, /last_reviewed_at/);
  assert.equal((await q1(db, "select status s from public.profile_meta where slug='nick-doe'"))[0].s, 'hidden', 'unchanged');
  assert.equal((await q1(db, 'select count(*)::int n from public.admin_connect_audit'))[0].n, n0, 'nothing audited');
  await db.exec(`update public.profile_meta set sources = '[{"url":"https://x.example","http_status":"200"}]', about = 'A DJ', last_reviewed_at = now(), avatar_url = 'a.png' where slug = 'nick-doe'`);
  r = await A(db, "select public.admin_set_profile_status('nick-doe','published') j");
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal((await q1(db, "select status s from public.profile_meta where slug='nick-doe'"))[0].s, 'published');
  // an edit that is refused by the gate path also comes back as text (published -> edit is fine; a review row cannot be force-published by an edit)
  assert.equal((await A(db, `select public.admin_edit_profile('nick-doe', '{"tagline":"ok"}') j`)).ok, true);
});

test('get_* return the FULL editable text the lists only preview; an edit of one field leaves bio/about/booking_note byte-identical', { skip }, async () => {
  const db = await fresh();
  const long = 'x'.repeat(500), about = 'About line one, "quotes" and unicode: n\u00e4\u00efve';
  const u = await db.query("select set_config('session_replication_role', 'replica', false)");
  await db.query('update public.profile_meta set tagline = $1, bio = $2, about = $3 where slug = $4', [long, 'Real bio', about, 'nick-doe']);
  await db.query('update public.venues set about = $1, booking_note = $2 where slug = $3', ['Venue about', 'Call us', 'the-room']);
  await db.query("select set_config('session_replication_role', 'origin', false)");
  const list = await A(db, "select public.admin_list_profiles('all','nick') j");
  assert.equal(list.rows[0].tagline.length, 120, 'the list only previews the tagline');
  assert.equal('bio' in list.rows[0] || 'about' in list.rows[0], false, 'and omits bio/about');
  const g = await A(db, "select public.admin_get_profile('nick-doe') j");
  assert.deepEqual([g.row.tagline, g.row.bio, g.row.about], [long, 'Real bio', about]);
  assert.equal((await A(db, `select public.admin_edit_profile('nick-doe', '{"display_name":"Nick R."}') j`)).ok, true);
  const p = (await q1(db, "select tagline, bio, about, display_name from public.profile_meta where slug='nick-doe'"))[0];
  assert.deepEqual([p.tagline, p.bio, p.about, p.display_name], [long, 'Real bio', about, 'Nick R.']);
  const gv = await A(db, "select public.admin_get_venue('the-room') j");
  assert.deepEqual([gv.row.about, gv.row.booking_note], ['Venue about', 'Call us']);
  assert.equal('about' in (await A(db, "select public.admin_list_venues() j")).rows[0], false);
  assert.equal((await A(db, "select public.admin_get_profile('nope') j")).error, 'no such profile');
  assert.equal((await A(db, "select public.admin_get_venue('nope') j")).error, 'no such venue');
});

test('keyset paging: 51 profiles = 50 + has_more then 1; 51 venues too; no row twice or missed even with equal timestamps', { skip }, async () => {
  const db = await fresh();   // 3 profiles + 2 venues are seeded: add 48 and 49 to reach 51 each
  await db.query("select set_config('session_replication_role', 'replica', false)");
  await db.query("insert into public.profile_meta (slug, display_name, status, updated_at) select 'p' || lpad(g::text, 3, '0'), 'P' || g, 'published', '2026-12-01'::timestamptz + (g / 4) * interval '1 minute' from generate_series(1, 48) g");
  await db.query("insert into public.venues (slug, name, status, created_at) select 'v' || lpad(g::text, 3, '0'), 'V' || g, 'published', '2026-12-01'::timestamptz + (g / 4) * interval '1 minute' from generate_series(1, 49) g");
  await db.query("select set_config('session_replication_role', 'origin', false)");
  const p1 = await A(db, 'select public.admin_list_profiles() j');
  assert.equal(p1.rows.length, 50); assert.equal(p1.has_more, true); assert.equal(p1.counts.all, 51);
  const l = p1.rows[49];
  const p2 = await A(db, `select public.admin_list_profiles('all', null, 50, '${l.updated_at}', '${l.slug}') j`);
  assert.equal(p2.rows.length, 1); assert.equal(p2.has_more, false);
  assert.equal(new Set([...p1.rows, ...p2.rows].map((r) => r.slug)).size, 51);
  const v1 = await A(db, 'select public.admin_list_venues() j'); assert.equal(v1.rows.length, 50); assert.equal(v1.has_more, true);
  const lv = v1.rows[49];
  const v2 = await A(db, `select public.admin_list_venues('all', null, 50, '${lv.created_at}', '${lv.slug}') j`);
  assert.equal(v2.rows.length, 1); assert.equal(new Set([...v1.rows, ...v2.rows].map((r) => r.slug)).size, 51);
});

test('rollback drops only what the draft created', { skip }, async () => {
  const db = await fresh(); await A(db, "select public.admin_set_profile_status('nick-doe','hidden') j"); await db.exec(DOWN);
  assert.deepEqual(await q1(db, "select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (proname like 'admin_%profile%' or proname like 'admin_%venue%')"), []);
  assert.equal((await q1(db, "select to_regclass('public.admin_connect_audit') t"))[0].t, null);
  assert.equal((await q1(db, 'select count(*)::int n from public.profile_meta'))[0].n, 3);
});

test('static guard: every function checks is_admin; no delete; anon revoked', () => {
  const fns = UP.split(/create or replace function /i).slice(1); assert.equal(fns.length, 8);
  for (const f of fns) assert.match(f, /if not public\.is_admin\(\)/, f.slice(0, 40));
  assert.doesNotMatch(UP, /delete\s+from|drop\s+table/i); assert.match(UP, /revoke all on function[\s\S]*from public, anon;/);
});
