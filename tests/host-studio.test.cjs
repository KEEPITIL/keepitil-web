'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const make = require('../assets/js/kil-host-studio.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const FORM = '<!doctype html><body><form id="form"><div><select id="orgSel"><option value="acct">@acct</option></select></div><input id="title" value="Night One"><input id="tagline"><input id="cover_url" value="javascript:alert(1)">'
  + '<input id="starts_at" value="2027-03-01T21:00"><input id="ends_at"><input id="venue" value="<img src=x>"><input id="city" value="Reno"><textarea id="description">d</textarea>'
  + '<label><input type="checkbox" id="show_on_explore" checked>Show</label><div id="tiers"><div class="tier"><input class="t-name" value="GA"><input class="t-price" value="15"><input class="t-qty" value="50"></div></div>'
  + '<div><button type="submit" id="submitBtn">Create</button></div></form><div id="done"><p id="doneP"></p></div></body>';
const page = (url) => { const w = new JSDOM(FORM, { url: url || 'http://localhost/create-event' }).window; return { w, hs: make(w), $: (id) => w.document.getElementById(id) }; };
const sb = (o = {}) => { const calls = []; return { calls, auth: { getSession: async () => ({ data: { session: o.out ? null : { user: { id: 'u1' } } } }) },
  rpc: async (n, a) => { calls.push([n, a]); if (o.missing) return { error: { code: 'PGRST202' } }; if (n === 'kil_my_hosts') return { data: { hosts: [{ slug: 'crew', name: 'The Crew' }], current: o.current || null } }; return { data: o.refuse ? { error: 'not_your_profile' } : { slug: a.p_slug, host: a.p_host } }; } }; };

test('off in production, on for QA by localhost or the device switch', async () => {
  const prod = page('https://keepitil.com/create-event');
  assert.equal(await prod.hs.mount(sb(), null), false);
  assert.equal(prod.$('previewBtn'), null); assert.equal(prod.$('visPick'), null);
  prod.hs.done('x', 'published', ''); assert.equal(prod.$('hsDone'), null);
  assert.equal(page('https://keepitil.com/create-event?hostStudio=1').hs.enabled(), true);
  assert.equal(page().hs.enabled(), true);
});
test('hosting as a profile: chosen profile is sent for every date; the owner select is untouched', async () => {
  const p = page(), s = sb();
  assert.equal(await p.hs.mount(s, null), true);
  p.$('hostSel').value = 'crew';
  assert.equal(await p.hs.afterSave(s, ['a', 'b']), '');
  assert.deepEqual(s.calls.filter((c) => c[0] === 'kil_set_event_host').map((c) => [c[1].p_slug, c[1].p_host]), [['a', 'crew'], ['b', 'crew']]);
  assert.equal(p.$('orgSel').value, 'acct');
});
test('a refused profile is said out loud; signed out or no SQL yet leaves the page as it was', async () => {
  const p = page(), s = sb({ refuse: true }); await p.hs.mount(s, null); p.$('hostSel').value = 'crew';
  assert.match(await p.hs.afterSave(s, ['a']), /could not be listed under The Crew/);
  for (const o of [{ out: true }, { missing: true }]) { const q = page(); assert.equal(await q.hs.mount(sb(o), null), false); assert.equal(q.$('hostSel'), null); assert.equal(await q.hs.afterSave(sb(o), ['a']), ''); }
});
test('private drives the saved box; preview shows the form as text and saves nothing', async () => {
  const p = page(), s = sb(); await p.hs.mount(s, null);
  p.w.document.querySelector('input[value="private"]').click();
  assert.equal(p.$('show_on_explore').checked, false);
  const before = s.calls.length; p.$('previewBtn').click(); p.$('previewBtn').click();
  assert.equal(p.w.document.querySelectorAll('#hsPreview').length, 1);
  const o = p.$('hsPreview');
  assert.match(o.textContent, /Night One/); assert.match(o.textContent, /Private \(link only\)/); assert.match(o.textContent, /GA · \$15 plus service fee · 50 available/); assert.match(o.textContent, /<img src=x>/);
  assert.equal(o.querySelector('img'), null);
  assert.equal(s.calls.length, before);
});
test('the public link is shown only for a published event', () => {
  for (const [status, shown] of [['published', true], ['draft', false], ['review', false]]) {
    const p = page(); p.hs.mount(null, null); p.hs.done('night-one-1a2b3', status, '');
    assert.equal(!!p.w.document.querySelector('#hsDone a'), shown, status);
    if (shown) assert.equal(p.w.document.querySelector('#hsDone a').href, 'http://localhost/event?e=night-one-1a2b3');
  }
});

const PG = process.env.KIL_PGLITE;
test('draft SQL: own profile only, public profile excludes draft and unlisted, rollback restores', { skip: !PG }, async () => {
  const { PGlite } = require(PG), db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
    create table public.app_users(id uuid primary key, handle text); create table public.profiles(slug text, name text);
    create table public.profile_owners(profile_slug text, owner_id uuid, created_at timestamptz default now());
    create table public.events(id bigint generated always as identity, slug text, owner_handle text, submitted_by uuid, title text, cover_url text, starts_at timestamptz, venue text, city text, status text, genres text, listing_review text, show_on_explore boolean);
    create function public.kil_err(c text, m text) returns jsonb language sql as $$ select jsonb_build_object('error', c) $$;
    create function public.kil_row_owned(p bigint) returns boolean language sql stable as $$ select coalesce((select submitted_by = auth.uid() from public.events where id = p), false) $$;`);
  const rb = read('supabase/migrations/20270102100000_event_host_profile.rollback.sql');
  await db.exec(rb.slice(rb.indexOf('create or replace'), rb.indexOf('drop function')));
  await db.exec(read('supabase/migrations/20270102100000_event_host_profile.sql'));
  const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b';
  await db.exec(`insert into app_users values ('${A}','acct-a'),('${B}','acct-b'); insert into profile_owners values ('crew','${A}'),('other','${B}');
    insert into events(slug,owner_handle,submitted_by,status,show_on_explore) values ('pub','acct-a','${A}','published',true),('dr','acct-a','${A}','draft',true),('priv','acct-a','${A}','published',false);`);
  const as = (u) => db.exec(`select set_config('t.uid','${u}',false)`);
  const q = async (sql) => (await db.query(sql)).rows;
  const set = async (slug, host) => (await q(`select kil_set_event_host('${slug}','${host}') r`))[0].r;
  await as(B); assert.equal((await set('pub', 'other')).error, 'forbidden');
  await as(''); assert.equal((await set('pub', 'crew')).error, 'not_authenticated');
  await as(A); assert.equal((await set('pub', 'other')).error, 'not_your_profile');
  for (const s of ['pub', 'dr', 'priv']) assert.equal((await set(s, 'crew')).host, 'crew');
  const list = async () => (await q(`select slug from get_profile_events('crew') order by slug`)).map((r) => r.slug);
  assert.deepEqual(await list(), ['dr', 'priv', 'pub']);
  await as(B); assert.deepEqual(await list(), ['pub']);
  await db.exec(`update events set host_slug='other' where slug='pub'`);   // written around the RPC: A does not own "other", so it lists nothing there
  assert.deepEqual(await q(`select slug from get_profile_events('other')`), []);
  await db.exec(rb);
  assert.equal((await q(`select count(*)::int n from pg_proc where proname in ('kil_my_hosts','kil_set_event_host')`))[0].n, 0);
});
