'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const make = require('../assets/js/kil-org-people.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20270102110000_org_people' + f), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 5));
const ROWS = [
  { kind: 'order', order_id: 1, event: 'Night', name: 'ann', email: 'ann@example.test', tier: 'GA', qty: 2, amount_cents: 3000, status: 'paid', checked_in_at: '2027-01-01T00:00:00Z', at: '2027-01-01T00:00:00Z' },
  { kind: 'order', order_id: 2, event: 'Night', name: '=HYPERLINK("x")', email: 'bo@example.test', tier: 'GA', qty: 1, amount_cents: 1500, status: 'refunded', refunded_at: '2027-01-01T00:00:00Z', refund_cents: 1500, at: '2027-01-01T00:00:00Z' },
  { kind: 'rsvp', event: 'Day', name: '<img src=x>', email: 'cy@example.test', tier: 'RSVP', qty: 1, at: '2027-01-01T00:00:00Z' }];
const page = (on = true) => { const w = new JSDOM('<div id="tab-events"></div>').window; w.KilHostStudio = { enabled: () => on }; return { w, op: make(w), host: w.document.getElementById('tab-events') }; };

test('attendees leave out refunded orders; orders show refund status; search; CSV keeps formulas as text', () => {
  const { op } = page();
  assert.deepEqual(op.filter(ROWS, 'attendees', '').map((r) => r.email), ['ann@example.test', 'cy@example.test']);
  assert.deepEqual(op.filter(ROWS, 'orders', 'refunded').map((r) => r.order_id), [2]);
  assert.deepEqual(op.filter(ROWS, 'attendees', 'DAY').map((r) => r.email), ['cy@example.test']);
  assert.match(op.csv(op.filter(ROWS, 'orders', ''), 'orders'), /"'=HYPERLINK\(""x""\)"/);
});
test('off in production and before the SQL: nothing; on: text only, email is the only contact', async () => {
  const sb = (data, who = { user: { id: 'a' } }) => ({ auth: { getSession: async () => ({ data: { session: who } }) }, rpc: async () => data });
  const off = page(false); assert.equal(await off.op.mount(off.host, sb({ data: { ok: true, rows: ROWS } })), false); assert.equal(off.host.textContent, '');
  const no = page(); assert.equal(await no.op.mount(no.host, sb({ error: { code: 'PGRST202' } })), false); assert.equal(no.host.textContent, '');
  const p = page(); await p.op.mount(p.host, sb({ data: { ok: true, rows: ROWS } })); await p.op.mount(p.host, sb({ data: { ok: true, rows: ROWS } }));
  assert.equal(p.w.document.querySelectorAll('#orgPeople').length, 1);
  assert.equal(p.host.querySelector('img'), null); assert.doesNotMatch(p.host.innerHTML, /href="(tel|sms):/);
});
test('signing out empties it at once, and a late answer draws nothing', async () => {
  const p = page(); let cb, release;
  const sb = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }), onAuthStateChange: (f) => { cb = f; } }, rpc: () => new Promise((r) => { release = r; }) };
  p.op.watch(p.host, sb); cb('SIGNED_IN', { user: { id: 'a' } }); await tick(); cb('SIGNED_OUT', null);
  release({ data: { ok: true, rows: ROWS } }); await tick();
  assert.equal(p.host.textContent, '');
});

const PG = process.env.KIL_PGLITE;
test('draft SQL: own events only, signed out refused, no phone or ticket code, rollback', { skip: !PG }, async () => {
  const { PGlite } = require(PG), db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
    create table public.events(id int, slug text, title text, starts_at timestamptz, submitted_by uuid);
    create table public.ticket_tiers(id int, name text);
    create table public.event_orders(id int, event_id int, tier_id int, buyer_email text, buyer_handle text, qty int, amount_cents int, status text, qr_token text, checked_in_at timestamptz, refunded_at timestamptz, refund_cents int, disputed_at timestamptz, created_at timestamptz);
    create table public.event_registrations(event_id int, buyer_name text, buyer_email text, answers jsonb, created_at timestamptz);
    create function public.kil_err(c text, m text) returns jsonb language sql as $$ select jsonb_build_object('error', c) $$;
    create function public.kil_row_owned(p int) returns boolean language sql stable as $$ select coalesce((select submitted_by = auth.uid() from public.events where id = p), false) $$;`);
  await db.exec(read('.sql'));
  const A = '00000000-0000-0000-0000-00000000000a';
  await db.exec(`insert into events values (1,'mine','Mine',now(),'${A}'),(2,'theirs','Theirs',now(),'00000000-0000-0000-0000-00000000000b'); insert into ticket_tiers values (1,'GA');
    insert into event_orders(id,event_id,tier_id,buyer_email,qty,status,qr_token,created_at) values (1,1,1,'a@example.test',1,'paid','secret',now()),(2,2,1,'z@example.test',1,'paid','s',now()),(3,1,1,'p@example.test',1,'pending','s',now());
    insert into event_registrations values (1,'r','r@example.test','{"phone":"555"}',now()),(2,'q','q@example.test','{}',now());`);
  const call = async (u) => { await db.exec(`select set_config('t.uid','${u}',false)`); return (await db.query('select kil_org_people() r')).rows[0].r; };
  assert.equal((await call('')).error, 'not_authenticated');
  const d = await call(A);
  assert.deepEqual(d.rows.map((r) => r.email).sort(), ['a@example.test', 'r@example.test']);
  assert.doesNotMatch(JSON.stringify(d), /secret|555/);
  await db.exec(read('.rollback.sql'));
});
