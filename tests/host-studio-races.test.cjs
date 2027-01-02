'use strict';
// Echo QA 2027-01-02: account races in the host switch and the attendees panel, answers that did not say yes, and the 5000-row cap.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const studio = require('../assets/js/kil-host-studio.js'), people = require('../assets/js/kil-org-people.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/' + f), 'utf8');
const MOVED = 'Host not saved: you switched accounts. Check the host and save again.';
const tick = () => new Promise((r) => setTimeout(r, 5));
const page = () => { const w = new JSDOM('<form id="form"><div><select id="orgSel"><option value="me">@me</option></select></div></form>', { url: 'http://localhost/create-event' }).window; return { w, hs: studio(w), $: (id) => w.document.getElementById(id) }; };
const hosts = (...s) => ({ data: { hosts: s.map((slug) => ({ slug, name: slug })) } });
function fake(over = {}) {
  const o = { user: 'a', calls: [], waiting: [], cb: null };
  o.auth = { getSession: async () => ({ data: { session: o.user ? { user: { id: o.user } } : null } }), onAuthStateChange: (f) => { o.cb = f; } };
  o.rpc = (n, a) => { o.calls.push([n, a]); if (n === 'kil_my_hosts') return new Promise((r) => o.waiting.push(r)); return Promise.resolve(over.save ? over.save(a) : { data: { slug: a.p_slug, host: a.p_host } }); };
  o.to = (id) => { o.user = id; o.cb(id ? 'SIGNED_IN' : 'SIGNED_OUT', id ? { user: { id } } : null); };
  return o;
}
const options = (p) => p.$('hostSel') ? [...p.$('hostSel').options].map((x) => x.value).filter(Boolean) : [];
const sent = (s) => s.calls.filter((c) => c[0] === 'kil_set_event_host').map((c) => c[1].p_host);
async function mounted(s) { const p = page(); p.hs.mount(s, null); await tick(); return p; }

test('A then B: the switch empties at once, shows B only, and a save never sends A', async () => {
  const s = fake(), p = await mounted(s); s.waiting[0](hosts('a-crew')); await tick(); p.$('hostSel').value = 'a-crew';
  s.to('b'); assert.equal(p.$('hostSel'), null); assert.equal(p.$('orgSel').style.display, '');
  await tick(); s.waiting[1](hosts('b-crew')); await tick();
  assert.deepEqual(options(p), ['b-crew']);
  await p.hs.afterSave(s, ['e']); assert.deepEqual(sent(s), [null]);
});
test('a save after the account changed under the page sends nothing and says so', async () => {
  const s = fake(), p = await mounted(s); s.waiting[0](hosts('a-crew')); await tick(); p.$('hostSel').value = 'a-crew';
  s.user = 'b';
  assert.equal(await p.hs.afterSave(s, ['e']), MOVED); assert.deepEqual(sent(s), []);
});
test('switching account while the event is saving is said, even once the switch shows the new account', async () => {
  for (const next of ['b', null]) {
    const s = fake(), p = await mounted(s);
    p.hs.mount(s, null); await tick(); s.waiting[1](hosts('a-crew')); await tick(); p.$('hostSel').value = 'a-crew';
    p.$('form').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
    s.to(next); await tick(); if (next) { s.waiting[2](hosts('b-crew')); await tick(); }
    assert.equal(await p.hs.afterSave(s, ['e']), MOVED, String(next)); assert.deepEqual(sent(s), []);
  }
});
test('late answers for A draw nothing: after sign-out, and before B has answered', async () => {
  const s = fake(), p = await mounted(s); s.to(null); s.waiting[0](hosts('a-crew')); await tick(); assert.equal(p.$('hostSel'), null);
  const t = fake(), q = await mounted(t); t.to('b'); await tick(); t.waiting[0](hosts('a-crew')); await tick(); assert.equal(q.$('hostSel'), null);
  t.waiting[1](hosts('b-crew')); await tick(); assert.deepEqual(options(q), ['b-crew']);
});
test('overlapping loads for one account: the newest wins', async () => {
  const s = fake(), p = page(); p.hs.mount(s, null); await tick(); p.hs.mount(s, null); await tick();
  s.waiting[0](hosts('old')); await tick(); s.waiting[1](hosts('new')); await tick();
  assert.deepEqual(options(p), ['new']);
});
test('entries without a slug are dropped', async () => {
  const s = fake(), p = await mounted(s); s.waiting[0]({ data: { hosts: [{}, null, { slug: ' ' }, { name: 'x' }, { slug: 'crew' }] } }); await tick();
  assert.deepEqual(options(p), ['crew']); assert.doesNotMatch(p.$('hostSel').textContent, /undefined/);
  const t = fake(), q = await mounted(t); t.waiting[0]({ data: { hosts: [{}] } }); await tick(); assert.equal(q.$('hostSel'), null);
});
test('only an answer that says yes is a successful listing', async () => {
  for (const answer of [{}, { data: null }, { data: {} }, { data: { ok: false } }, null, { data: { slug: 'other', host: 'crew' } }]) {
    const s = fake({ save: () => answer }), p = await mounted(s); s.waiting[0](hosts('crew')); await tick(); p.$('hostSel').value = 'crew';
    assert.match(await p.hs.afterSave(s, ['e']), /could not be listed/, JSON.stringify(answer));
  }
  for (const save of [(a) => ({ data: { ok: true, slug: a.p_slug, host: a.p_host } }), undefined]) {
    const s = fake({ save }), p = await mounted(s); s.waiting[0](hosts('crew')); await tick(); p.$('hostSel').value = 'crew';
    assert.equal(await p.hs.afterSave(s, ['e']), '');
  }
});
test('attendees panel: a late signed-out answer does not remove a newer panel', async () => {
  const w = new JSDOM('<div id="h"></div>').window; w.KilHostStudio = { enabled: () => true };
  const op = people(w), host = w.document.getElementById('h'); let release;
  const slow = { auth: { getSession: () => new Promise((r) => { release = r; }) } };
  const good = { auth: { getSession: async () => ({ data: { session: {} } }) }, rpc: async () => ({ data: { ok: true, rows: [] } }) };
  const first = op.mount(host, slow); await op.mount(host, good);
  release({ data: { session: null } }); await first;
  assert.ok(w.document.getElementById('orgPeople'));
});
const PG = process.env.KIL_PGLITE;
test('draft SQL: exactly 5000 rows when truncated; rollback restores', { skip: !PG }, async () => {
  const { PGlite } = require(PG), db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-00000000000a'::uuid $$;
    create table public.events(id int, slug text, title text, starts_at timestamptz); create table public.ticket_tiers(id int, name text);
    create table public.event_orders(id int, event_id int, tier_id int, buyer_email text, buyer_handle text, qty int, amount_cents int, status text, checked_in_at timestamptz, refunded_at timestamptz, refund_cents int, disputed_at timestamptz, created_at timestamptz);
    create table public.event_registrations(event_id int, buyer_name text, buyer_email text, created_at timestamptz);
    create function public.kil_err(c text, m text) returns jsonb language sql as $$ select jsonb_build_object('error', c) $$;
    create function public.kil_row_owned(p int) returns boolean language sql as $$ select true $$;
    insert into events values (1,'e','E',now()); insert into event_registrations select 1,'n','r'||g||'@example.test', now() - (g || ' seconds')::interval from generate_series(1,5002) g;`);
  const call = async () => (await db.query('select kil_org_people() r')).rows[0].r;
  await db.exec(read('20270102110000_org_people.sql')); await db.exec(read('20270102130000_org_people_cap.sql'));
  const d = await call(); assert.equal(d.rows.length, 5000); assert.equal(d.truncated, true); assert.equal(d.rows[0].email, 'r1@example.test');
  await db.exec(read('20270102130000_org_people_cap.rollback.sql')); assert.equal((await call()).rows.length, 5001);
});
