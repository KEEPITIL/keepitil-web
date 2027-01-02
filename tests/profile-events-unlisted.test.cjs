'use strict';
// Public profile lists show published events only. Runs the draft SQL and its rollback on PGlite.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20270102090000_profile_events_hide_unlisted' + f), 'utf8');
const PG = process.env.KIL_PGLITE;
test('strangers see listed published events only; owners see all; rollback restores', { skip: !PG }, async () => {
  const { PGlite } = require(PG), db = new PGlite();
  await db.exec(`create schema auth; create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
    create table public.app_users(id uuid, handle text); create table public.profile_owners(profile_slug text, owner_id uuid);
    create table public.events(id bigint generated always as identity, slug text, owner_handle text, submitted_by uuid, title text, cover_url text, starts_at timestamptz, venue text, city text, status text, genres text, listing_review text, show_on_explore boolean);`);
  const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b', S = '00000000-0000-0000-0000-00000000000c';
  await db.exec(`insert into app_users values ('${A}','acct-a'),('${B}','acct-b'),('${S}','sub'); insert into profile_owners values ('crew','${B}');
    insert into events(slug,owner_handle,submitted_by,status,show_on_explore,listing_review) values
    ('pub','crew','${S}','published',true,null),('nul','crew','${S}','published',null,'approved'),('unl','crew','${S}','published',false,null),('dr','crew','${S}','draft',true,null),('rev','crew','${S}','published',true,'pending'),
    ('mine','acct-a','${A}','published',false,null);`);
  const list = async (uid, h = 'crew') => { await db.exec(`select set_config('t.uid','${uid}',false)`); return (await db.query(`select slug from get_profile_events('${h}') order by slug`)).rows.map((r) => r.slug); };
  await db.exec(read('.sql'));
  assert.deepEqual(await list(''), ['nul', 'pub']);
  assert.deepEqual(await list(A), ['nul', 'pub']);
  assert.deepEqual(await list(B), ['dr', 'nul', 'pub', 'rev', 'unl']);   // owns the profile
  assert.deepEqual(await list(S), ['dr', 'nul', 'pub', 'rev', 'unl']);   // submitted them
  assert.deepEqual(await list('', 'acct-a'), []);
  assert.deepEqual(await list(A, 'acct-a'), ['mine']);
  await db.exec(read('.rollback.sql'));
  assert.deepEqual(await list('', 'acct-a'), ['mine']);   // the definition from before
});

test('suggestions show published, listed events only', { skip: !PG }, async () => {
  const { PGlite } = require(PG), db = new PGlite();
  await db.exec(`create table public.venues(name text, city text); create table public.dj_profiles(name text, slug text);
    create table public.events(title text, venue text, city text, starts_at timestamptz, slug text, status text, show_on_explore boolean, listing_review text);
    insert into events values ('N pub','Hall pub','x',now()+interval '9 days','pub','published',true,null),('N dr','Hall dr','x',now()+interval '9 days','dr','draft',true,null),
    ('N unl','Hall unl','x',now()+interval '9 days','unl','published',false,null),('N rev','Hall rev','x',now()+interval '9 days','rev','published',true,'pending');`);
  await db.exec(fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20270102085000_community_suggest_published_only.sql'), 'utf8'));
  const q = async (k) => (await db.query(`select community_suggest('${k}', '') r`)).rows[0].r;
  assert.deepEqual((await q('event')).map((e) => e.slug), ['pub']);
  assert.deepEqual((await q('venue')).map((v) => v.name), ['Hall pub']);
});
