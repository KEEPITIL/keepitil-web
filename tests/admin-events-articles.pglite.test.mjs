// ADMIN_EVENTS_ARTICLES.DRAFT.sql (+ rollback) run for real in PGlite against a stand-in of public.events (constraints + the 3 BEFORE triggers that matter, copied from prod with pg_get_functiondef on 2026-12-22, read only)
// and public.blog_articles. KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/admin-events-articles.pglite.test.mjs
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
const UP = rd('ADMIN_EVENTS_ARTICLES.DRAFT.sql'), DOWN = rd('ADMIN_EVENTS_ARTICLES.DRAFT.rollback.sql');
const ADM = '44444444-4444-4444-8444-444444444444', USR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const STANDIN = `
  create role anon nologin; create role authenticated nologin; create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public to anon, authenticated; grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  create table public.app_admins (user_id uuid primary key);
  create function public.is_admin() returns boolean language sql stable security definer set search_path to 'public' as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
  insert into public.app_admins values ('${ADM}');
  create table public.events (id bigint generated always as identity primary key, slug text not null unique, owner_handle text, title text not null, tagline text, description text, venue text, city text default 'Los Angeles',
    starts_at timestamptz, ends_at timestamptz, cover_url text, genres text, status text not null default 'draft', featured boolean not null default false, created_at timestamptz not null default now(),
    tz text not null default 'America/Los_Angeles', source text not null default 'organizer', source_url text, dedupe_key text, review_reason text, show_on_explore boolean not null default true,
    event_password_hash text, youtube_url text, submitted_by uuid, age_policy text, refund_policy text, online_url text, listing_review text, listing_note text, listing_reviewed_at timestamptz, listing_reviewed_by uuid,
    constraint events_status_check check (status = any (array['draft','review','published','sold_out','cancelled','past','archived'])),
    constraint events_title_check check (char_length(title) >= 1 and char_length(title) <= 160),
    constraint events_age_policy_chk check (age_policy is null or age_policy = any (array['all_ages','18_plus','21_plus'])),
    constraint events_online_url_chk check (online_url is null or (online_url ~ '^https://[^\\s]+$' and char_length(online_url) <= 500)),
    constraint events_listing_review_chk check (listing_review is null or listing_review = any (array['pending','approved','rejected'])));
  -- REAL prod trigger functions (copied), so the draft is proven against what will actually run:
  create function public.events_integrity_guard() returns trigger language plpgsql set search_path to '' as $f$
  declare v_reasons text[] := '{}'; v_local_date date;
  begin
    if coalesce(NEW.tz,'') = '' then NEW.tz := 'America/Los_Angeles'; end if;
    if NEW.starts_at is not null then v_local_date := (NEW.starts_at at time zone NEW.tz)::date; end if;
    NEW.dedupe_key := md5(lower(coalesce(NEW.title,'')) || '|' || lower(coalesce(NEW.venue,'')) || '|' || coalesce(v_local_date::text,'') || '|' || lower(coalesce(NEW.source,'organizer')));
    if NEW.status = 'published' then
      if NEW.starts_at is null then v_reasons := array_append(v_reasons, 'missing date');
      else
        if v_local_date < (now() at time zone NEW.tz)::date then v_reasons := array_append(v_reasons, 'date is in the past'); end if;
        if NEW.starts_at > now() + interval '18 months' then v_reasons := array_append(v_reasons, 'more than 18 months out'); end if;
      end if;
      if coalesce(btrim(NEW.venue),'') = '' then v_reasons := array_append(v_reasons, 'missing venue'); end if;
      if exists (select 1 from public.events e where e.dedupe_key = NEW.dedupe_key and e.id is distinct from NEW.id and e.status = 'published') then v_reasons := array_append(v_reasons, 'duplicate of an existing published event'); end if;
      if array_length(v_reasons,1) > 0 then NEW.status := 'review'; NEW.review_reason := array_to_string(v_reasons, '; '); else NEW.review_reason := null; end if;
    end if;
    return NEW;
  end $f$;
  create function public.events_require_media() returns trigger language plpgsql set search_path to '' as $f$
  begin
    if new.status='published' and coalesce(new.cover_url,'')='' and coalesce(new.youtube_url,'')='' then
      raise exception 'event "%" cannot be published without a cover image or video', coalesce(new.slug,new.title) using errcode='check_violation';
    end if;
    return new;
  end $f$;
  create function public.events_listing_gate() returns trigger language plpgsql set search_path to '' as $f$
  begin
    if TG_OP = 'INSERT' then
      if (NEW.listing_review, NEW.listing_note, NEW.listing_reviewed_at, NEW.listing_reviewed_by) is distinct from (null::text, null::text, null::timestamptz, null::uuid) and not public.is_admin() then
        NEW.listing_review := null; NEW.listing_note := null; NEW.listing_reviewed_at := null; NEW.listing_reviewed_by := null; end if;
    elsif (NEW.listing_review, NEW.listing_note, NEW.listing_reviewed_at, NEW.listing_reviewed_by) is distinct from (OLD.listing_review, OLD.listing_note, OLD.listing_reviewed_at, OLD.listing_reviewed_by) and not public.is_admin() then
      if not (NEW.listing_review = 'pending' and OLD.listing_review = 'rejected') then NEW.listing_review := OLD.listing_review; end if;
      NEW.listing_note := OLD.listing_note; NEW.listing_reviewed_at := OLD.listing_reviewed_at; NEW.listing_reviewed_by := OLD.listing_reviewed_by;
    end if;
    if coalesce(NEW.source, 'organizer') = 'organizer' and NEW.status = 'published' and NEW.listing_review is distinct from 'approved' and NEW.listing_review is distinct from 'pending'
       and (TG_OP = 'INSERT' or OLD.status is distinct from 'published') then
      if public.is_admin() then NEW.listing_review := 'approved'; NEW.listing_reviewed_at := now(); NEW.listing_reviewed_by := auth.uid(); NEW.listing_note := null; else NEW.listing_review := 'pending'; end if;
    end if;
    return NEW;
  end $f$;
  create trigger events_integrity before insert or update on public.events for each row execute function public.events_integrity_guard();
  create trigger events_listing_gate before insert or update on public.events for each row execute function public.events_listing_gate();
  create trigger trg_events_require_media before insert or update on public.events for each row execute function public.events_require_media();

  create table public.blog_articles (id uuid primary key default gen_random_uuid(), slug text not null unique, title text not null, meta_desc text, hero_image text, body_html text, author text default 'Keep It IL', category text,
    tags text[] default '{}', status text not null default 'draft', featured boolean not null default false, views int not null default 0, published_at timestamptz, created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(), published boolean default false, excerpt text, content text, image_url text, seo_title text, seo_description text, url text, artist_name text,
    constraint blog_articles_category_check check (category = any (array['Music','Culture','Production','Tips','Events'])),
    constraint blog_articles_status_check check (status = any (array['draft','published','archived'])));

  -- seed with triggers off so every state can exist; times are relative to now()
  set session_replication_role = replica;
  insert into public.events (slug, title, description, venue, city, starts_at, cover_url, status, owner_handle, event_password_hash, listing_review) values
   ('e-pub', 'Pub Night', 'Line one' || chr(10) || 'Line "two" caf\u00e9', 'The Room', 'Long Beach', now() + interval '30 days', 'https://img.example/a.png', 'published', 'nick', 'SECRET-HASH', 'approved'),
   ('e-past', 'Old Show', 'old', 'Hall', 'Oakland', now() - interval '10 days', 'https://img.example/b.png', 'past', 'nick', null, null),
   ('e-review', 'Review Me', 'r', 'Bar', 'LA', now() + interval '5 days', null, 'review', null, null, null),
   ('e-canc', 'Was Cancelled', 'c', 'Club', 'SF', now() + interval '9 days', 'https://img.example/c.png', 'cancelled', null, null, null),
   ('e-draft', 'Draft Thing', null, null, 'LA', null, null, 'draft', null, null, null),
   ('e-nocover', 'No Cover', 'n', 'Spot', 'LA', now() + interval '12 days', null, 'review', null, null, null);
  insert into public.blog_articles (slug, title, category, status, published, featured, artist_name, image_url, url, tags, published_at) values
   ('a-live', 'Live Story', 'Music', 'published', true, true, 'DJ X', 'https://img.example/x.png', 'https://example.com/x', array['a','b'], now() - interval '3 days'),
   ('a-draft', 'Draft Story', 'Culture', 'draft', false, false, null, null, null, '{}', null),
   ('a-arch', 'Old Story', 'Tips', 'archived', false, false, null, null, null, '{}', now() - interval '90 days');
  set session_replication_role = origin;
`;
async function fresh() { const db = new PGlite(); await db.exec(STANDIN); await db.exec(UP); return db; }
async function call(db, role, uid, sql) {
  await db.exec(`set role ${role}`); await db.exec(`select set_config('request.jwt.claim.sub', '${uid || ''}', false)`);
  try { return (await db.query(sql)).rows[0].j; } finally { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '', false)`); }
}
const A = (db, sql) => call(db, 'authenticated', ADM, sql);
const q1 = async (db, sql) => (await db.query(sql)).rows;
const ev = async (db, slug) => (await q1(db, `select * from public.events where slug='${slug}'`))[0];
const ar = async (db, slug) => (await q1(db, `select * from public.blog_articles where slug='${slug}'`))[0];
const audits = async (db) => (await q1(db, 'select kind, slug, action from public.admin_content_audit order by id')).map((r) => `${r.kind}:${r.slug}:${r.action}`);

test('non-admins get forbidden from every function; anon cannot execute', { skip }, async () => {
  const db = await fresh();
  for (const sql of ["select public.admin_list_events() j", "select public.admin_get_event('e-pub') j", `select public.admin_edit_event('e-pub', '{"title":"x"}') j`, "select public.admin_set_event_status('e-pub','cancel') j",
    "select public.admin_list_articles() j", "select public.admin_get_article('a-live') j", `select public.admin_edit_article('a-live', '{"title":"x"}') j`, "select public.admin_set_article_status('a-live','draft') j"]) {
    assert.equal((await call(db, 'authenticated', USR, sql)).error, 'forbidden', sql);
    await assert.rejects(() => call(db, 'anon', null, sql), /permission denied/, sql);
  }
  assert.equal((await ev(db, 'e-pub')).status, 'published'); assert.equal((await audits(db)).length, 0);
});

test('events list: filters, counts, search, never the password hash; keyset paging 51 = 50 + 1 with no row twice', { skip }, async () => {
  const db = await fresh();
  const all = await A(db, 'select public.admin_list_events() j');
  assert.equal(all.rows.length, 6); assert.deepEqual(all.counts, { all: 6, upcoming: 4, past: 1, review: 2, cancelled: 1 });
  assert.equal(JSON.stringify(all).includes('SECRET-HASH'), false); assert.equal('event_password_hash' in all.rows[0] || 'description' in all.rows[0], false);
  assert.deepEqual((await A(db, "select public.admin_list_events('cancelled') j")).rows.map((r) => r.slug), ['e-canc']);
  assert.deepEqual((await A(db, "select public.admin_list_events('past') j")).rows.map((r) => r.slug), ['e-past']);
  assert.deepEqual((await A(db, "select public.admin_list_events('all', 'long beach') j")).rows.map((r) => r.slug), ['e-pub']);
  assert.equal((await A(db, "select public.admin_list_events('nope') j")).error, 'bad filter');
  await db.query("set session_replication_role = replica");
  await db.query("insert into public.events (slug, title, status, starts_at) select 'bulk' || g, 'Bulk ' || g, 'review', '2030-01-01'::timestamptz + (g / 4) * interval '1 hour' from generate_series(1, 45) g");
  await db.query("set session_replication_role = origin");
  const p1 = await A(db, 'select public.admin_list_events() j'); assert.equal(p1.rows.length, 50); assert.equal(p1.has_more, true); assert.equal(p1.counts.all, 51);
  const l = p1.rows[49]; const p2 = await A(db, `select public.admin_list_events('all', null, 50, '${l.sort_at}', ${l.id}) j`);
  assert.equal(p2.rows.length, 1); assert.equal(p2.has_more, false); assert.equal(new Set([...p1.rows, ...p2.rows].map((r) => r.slug)).size, 51);
});

test('get returns the FULL text (no hash); edit of one field leaves the rest byte-identical; audited before/after', { skip }, async () => {
  const db = await fresh(); const before = await ev(db, 'e-pub');
  const g = await A(db, "select public.admin_get_event('e-pub') j");
  assert.equal(g.row.description, before.description); assert.equal(JSON.stringify(g).includes('SECRET'), false);
  const r = await A(db, `select public.admin_edit_event('e-pub', '{"tagline":"New tag","genres":"house"}', 'fix') j`);
  assert.equal(r.ok, true); assert.equal(r.status, 'published'); assert.equal(r.demoted, false);
  const after = await ev(db, 'e-pub');
  assert.deepEqual([after.tagline, after.genres, after.description, after.title, after.venue, after.event_password_hash, after.owner_handle, after.status], ['New tag', 'house', before.description, 'Pub Night', 'The Room', 'SECRET-HASH', 'nick', 'published']);
  const au = (await q1(db, "select before, after, note from public.admin_content_audit where action='edit'"))[0];
  assert.equal(au.before.tagline, null); assert.equal(au.after.tagline, 'New tag'); assert.equal(au.note, 'fix');
  assert.equal((await A(db, `select public.admin_edit_event('e-pub', '{"show_on_explore":false,"featured":true}') j`)).ok, true);
  assert.deepEqual([(await ev(db, 'e-pub')).show_on_explore, (await ev(db, 'e-pub')).featured], [false, true]);
});

test('edit refusals: not editable (status, slug, owner, password, refund policy), bad values, bad links, ends before start; nothing changes or is audited', { skip }, async () => {
  const db = await fresh(); const n0 = (await audits(db)).length;
  for (const [f, e] of [['{"status":"cancelled"}', /field not editable: status/], ['{"slug":"x"}', /field not editable/], ['{"owner_handle":"x"}', /field not editable/], ['{"event_password_hash":"x"}', /field not editable/],
    ['{"refund_policy":"none"}', /field not editable: refund_policy/], ['{"title":"  "}', /title required/], ['{"title":5}', /bad value/], ['{"featured":"yes"}', /bad value/], ['{}', /bad input/],
    ['{"age_policy":"13_plus"}', /bad age policy/], ['{"cover_url":"javascript:alert(1)"}', /bad link/], ['{"online_url":"http://x.example"}', /bad link/], ['{"starts_at":"not a date"}', /bad date/],
    ['{"starts_at":"2031-05-02T20:00:00Z","ends_at":"2031-05-02T19:00:00Z"}', /ends before it starts/]])
    assert.match((await A(db, `select public.admin_edit_event('e-pub', '${f}') j`)).error, e, f);
  assert.match((await A(db, `select public.admin_edit_event('e-pub', '{"title":"${'x'.repeat(161)}"}') j`)).error, /too long/);
  assert.equal((await A(db, `select public.admin_edit_event('zzz', '{"tagline":"x"}') j`)).error, 'no such event');
  assert.equal((await ev(db, 'e-pub')).title, 'Pub Night'); assert.equal((await audits(db)).length, n0);
});

test('PROD TRIGGERS: moving a published event into the past comes back ok + demoted (review, with the reason); clearing the cover of a published event is refused as text and changes nothing', { skip }, async () => {
  const db = await fresh();
  const r = await A(db, `select public.admin_edit_event('e-pub', '{"starts_at":"2020-01-01T20:00:00Z"}') j`);
  assert.equal(r.ok, true); assert.equal(r.demoted, true); assert.equal(r.status, 'review'); assert.match(r.review_reason, /date is in the past/);
  assert.equal((await ev(db, 'e-pub')).status, 'review');
  const au = (await q1(db, "select before, after from public.admin_content_audit order by id desc limit 1"))[0]; assert.equal(au.before.status, 'published'); assert.equal(au.after.status, 'review');
  await db.query("update public.events set status = 'published', starts_at = now() + interval '20 days', review_reason = null where slug = 'e-pub'");
  const n0 = (await audits(db)).length;
  const g = await A(db, `select public.admin_edit_event('e-pub', '{"cover_url":null,"tagline":"changed too"}') j`);
  assert.equal(g.ok, false); assert.equal(g.gate, true); assert.match(g.error, /cannot be published without a cover image or video/);
  const row = await ev(db, 'e-pub'); assert.equal(row.cover_url, 'https://img.example/a.png'); assert.equal(row.tagline, null, 'the whole edit rolled back'); assert.equal((await audits(db)).length, n0, 'nothing audited');
});

test('cancel and reopen: audited, no delete; reopen restores the status before the cancel, runs the gates, and says so when integrity demotes it', { skip }, async () => {
  const db = await fresh();
  let r = await A(db, "select public.admin_set_event_status('e-pub','cancel', null, 'rain') j");
  assert.deepEqual([r.ok, r.status], [true, 'cancelled']); assert.equal((await ev(db, 'e-pub')).status, 'cancelled');
  assert.equal((await A(db, "select public.admin_set_event_status('e-pub','cancel') j")).error, 'already cancelled');
  assert.equal((await A(db, "select public.admin_set_event_status('e-past','cancel') j")).error, 'cannot cancel a past event');
  assert.equal((await A(db, "select public.admin_set_event_status('e-pub','delete') j")).error, 'bad input'); assert.equal((await A(db, "select public.admin_set_event_status('e-pub','reopen','sold_out') j")).error, 'bad input');
  assert.equal((await A(db, "select public.admin_set_event_status('e-review','reopen') j")).error, 'not cancelled');
  r = await A(db, "select public.admin_set_event_status('e-pub','reopen') j");           // back to what it was: published (still in the future, has a cover)
  assert.deepEqual([r.ok, r.status, r.demoted], [true, 'published', false]);
  await A(db, "select public.admin_set_event_status('e-pub','cancel') j");
  await db.query("update public.events set starts_at = now() - interval '2 days' where slug = 'e-pub'");   // the date passed while it was cancelled
  r = await A(db, "select public.admin_set_event_status('e-pub','reopen') j");
  assert.deepEqual([r.ok, r.status, r.demoted], [true, 'review', true]); assert.match(r.review_reason, /date is in the past/);
  r = await A(db, "select public.admin_set_event_status('e-canc','reopen') j");           // no admin cancel on record: safe default is review, never published
  assert.deepEqual([r.ok, r.status], [true, 'review']);
  await A(db, "select public.admin_set_event_status('e-nocover','cancel') j");
  r = await A(db, "select public.admin_set_event_status('e-nocover','reopen','published') j");   // asked to publish, but no cover image or video
  assert.equal(r.ok, false); assert.equal(r.gate, true); assert.match(r.error, /without a cover image or video/); assert.equal((await ev(db, 'e-nocover')).status, 'cancelled', 'unchanged');
  assert.equal((await A(db, "select public.admin_set_event_status('e-nocover','reopen','draft') j")).status, 'draft');
  assert.equal((await q1(db, 'select count(*)::int n from public.events'))[0].n, 6, 'no event was ever deleted');
  assert.ok((await audits(db)).includes('event:e-pub:cancel') && (await audits(db)).includes('event:e-pub:reopen'));
});

test('articles: list/filters/paging, full get, edit whitelist (tags, category, links), publish keeps the legacy boolean + stamps published_at, archive, no delete', { skip }, async () => {
  const db = await fresh();
  const all = await A(db, 'select public.admin_list_articles() j'); assert.equal(all.rows.length, 3); assert.deepEqual(all.counts, { all: 3, published: 1, draft: 1, archived: 1, featured: 1 });
  assert.equal('body_html' in all.rows[0] || 'content' in all.rows[0], false);
  assert.deepEqual((await A(db, "select public.admin_list_articles('draft') j")).rows.map((r) => r.slug), ['a-draft']);
  assert.deepEqual((await A(db, "select public.admin_list_articles('all', 'dj x') j")).rows.map((r) => r.slug), ['a-live']);
  await db.query("set session_replication_role = replica");
  await db.query("insert into public.blog_articles (slug, title, status, published_at) select 'bulk' || g, 'Bulk ' || g, 'draft', '2025-01-01'::timestamptz + (g / 4) * interval '1 hour' from generate_series(1, 48) g");
  await db.query("set session_replication_role = origin");
  const p1 = await A(db, 'select public.admin_list_articles() j'); assert.equal(p1.rows.length, 50); assert.equal(p1.has_more, true);
  const l = p1.rows[49]; const p2 = await A(db, `select public.admin_list_articles('all', null, 50, '${l.sort_at}', '${l.id}') j`);
  assert.equal(p2.rows.length, 1); assert.equal(new Set([...p1.rows, ...p2.rows].map((r) => r.slug)).size, 51);
  const g = await A(db, "select public.admin_get_article('a-live') j"); assert.deepEqual([g.row.tags, g.row.artist_name, g.row.status], [['a', 'b'], 'DJ X', 'published']);
  assert.equal((await A(db, `select public.admin_edit_article('a-live', '{"title":"Live Story 2","tags":["x","y z"],"category":"Events","featured":false,"image_url":"/img/a.png"}') j`)).ok, true);
  const a1 = await ar(db, 'a-live'); assert.deepEqual([a1.title, a1.tags, a1.category, a1.featured, a1.image_url, a1.url, a1.artist_name], ['Live Story 2', ['x', 'y z'], 'Events', false, '/img/a.png', 'https://example.com/x', 'DJ X']);
  const n0 = (await audits(db)).length;
  for (const [f, e] of [['{"status":"published"}', /field not editable/], ['{"slug":"x"}', /field not editable/], ['{"views":9}', /field not editable/], ['{"title":" "}', /title required/], ['{"category":"Gossip"}', /bad category/],
    ['{"url":"javascript:alert(1)"}', /bad link: url/], ['{"image_url":"//evil.example/x.png"}', /bad link: image_url/], ['{"tags":"a"}', /bad value: tags/], ['{"tags":[1]}', /bad value: tags/], ['{"tags":[""]}', /bad value: tags/], ['{"featured":"x"}', /bad value/]])
    assert.match((await A(db, `select public.admin_edit_article('a-live', '${f}') j`)).error, e, f);
  assert.equal((await audits(db)).length, n0);
  let r = await A(db, "select public.admin_set_article_status('a-draft','published') j"); assert.deepEqual([r.ok, r.status], [true, 'published']);
  const a2 = await ar(db, 'a-draft'); assert.deepEqual([a2.status, a2.published], ['published', true]); assert.ok(a2.published_at, 'stamped');
  const stamp = a2.published_at; await A(db, "select public.admin_set_article_status('a-draft','archived') j");
  const a3 = await ar(db, 'a-draft'); assert.deepEqual([a3.status, a3.published], ['archived', false]);
  await A(db, "select public.admin_set_article_status('a-draft','published') j"); assert.equal((await ar(db, 'a-draft')).published_at.toISOString(), stamp.toISOString(), 'published_at kept on re-publish');
  assert.equal((await A(db, "select public.admin_set_article_status('a-draft','published') j")).error, 'already published');
  assert.equal((await A(db, "select public.admin_set_article_status('a-draft','deleted') j")).error, 'bad input'); assert.equal((await A(db, "select public.admin_set_article_status('zzz','draft') j")).error, 'no such article');
  assert.equal((await q1(db, 'select count(*)::int n from public.blog_articles'))[0].n, 51, 'no article deleted');
});

test('rollback drops only what the draft created', { skip }, async () => {
  const db = await fresh(); await A(db, "select public.admin_set_event_status('e-pub','cancel') j");
  await db.exec(DOWN);
  assert.equal((await q1(db, "select count(*)::int n from pg_proc where proname like 'admin\\_%event%' or proname like 'admin\\_%article%'"))[0].n, 0);
  assert.equal((await q1(db, "select count(*)::int n from pg_class where relname = 'admin_content_audit'"))[0].n, 0);
  assert.equal((await ev(db, 'e-pub')).status, 'cancelled', 'data stays'); assert.equal((await q1(db, 'select count(*)::int n from public.events'))[0].n, 6);
  await db.exec(UP);   // and the draft can be applied again
});

test('static guard: every function checks is_admin first; no delete; anon revoked', () => {
  const fns = UP.split(/create or replace function /i).slice(1); assert.equal(fns.length, 8);
  for (const f of fns) assert.match(f, /if not public\.is_admin\(\)/, f.slice(0, 40));
  assert.doesNotMatch(UP, /delete\s+from|drop\s+table/i); assert.match(UP, /revoke all on function[\s\S]*from public, anon;/);
});
