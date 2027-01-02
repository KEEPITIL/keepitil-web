'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const file = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const M = 'supabase/migrations/20270102120000_event_host_name';

test('the event page swaps the HOST link to the chosen profile, and keeps the account otherwise; Verified is asked only for the one named', async () => {
  const src = file('assets/js/event-page.js'), line = src.split('\n').find((l) => l.includes("sb.rpc('kil_event_host'"));
  assert.ok(line);
  let asked;
  const run = async (answer) => {
    const _hb = new JSDOM('<div><a href="/profile?slug=acct">Account</a></div>').window.document.querySelector('div');
    asked = [];
    new Function('window', '_hb', 'x', 'ev', 'sb', line)({ KilVerified: { mount: (_el, _sb, h) => asked.push(h) } }, _hb, { owner_handle: 'acct' }, { slug: 'e' }, { rpc: () => answer });
    await new Promise((r) => setTimeout(r, 5));
    const a = _hb.querySelector('a'); return [a.getAttribute('href'), a.textContent, _hb.querySelector('img'), asked.join()];
  };
  assert.deepEqual(await run(Promise.resolve({ data: { slug: 'crew', name: '<img src=x>' } })), ['/profile?slug=crew', '<img src=x>', null, 'crew']);
  assert.deepEqual(await run(Promise.resolve({ data: {} })), ['/profile?slug=acct', 'Account', null, 'acct']);
  assert.deepEqual(await run(Promise.resolve({ error: { code: 'PGRST202' } })), ['/profile?slug=acct', 'Account', null, 'acct']);
});

const PG = process.env.KIL_PGLITE;
test('draft SQL: host only for viewable events whose creator owns the profile; names from profile_meta; rollback', { skip: !PG }, async () => {
  const { PGlite } = require(PG), db = new PGlite();
  const A = '00000000-0000-0000-0000-00000000000a';
  await db.exec(`create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
    create table public.events(id int, slug text, status text, host_slug text, submitted_by uuid);
    create table public.profile_owners(profile_slug text, owner_id uuid, created_at timestamptz default now()); create table public.profile_meta(slug text, display_name text); create table public.profiles(slug text, name text);
    create function public.kil_row_owned(p int) returns boolean language sql stable as $$ select coalesce((select submitted_by = auth.uid() from public.events where id = p), false) $$;
    insert into profile_owners values ('crew','${A}'); insert into profile_meta values ('crew','The Crew');
    insert into events values (1,'pub','published','crew','${A}'),(2,'dr','draft','crew','${A}'),(3,'forged','published','crew','00000000-0000-0000-0000-00000000000b'),(4,'none','published',null,'${A}');`);
  await db.exec(file(M + '.sql'));
  const host = async (s, u = '') => { await db.exec(`select set_config('t.uid','${u}',false)`); return (await db.query(`select kil_event_host('${s}') r`)).rows[0].r; };
  assert.deepEqual(await host('pub'), { slug: 'crew', name: 'The Crew' });
  assert.deepEqual(await host('dr'), {}); assert.equal((await host('dr', A)).slug, 'crew');
  assert.deepEqual(await host('forged'), {}); assert.deepEqual(await host('none'), {});
  await db.exec(`select set_config('t.uid','${A}',false)`);
  assert.equal((await db.query('select kil_my_hosts() r')).rows[0].r.hosts[0].name, 'The Crew');
  await db.exec(file(M + '.rollback.sql'));
});
