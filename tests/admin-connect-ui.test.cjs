'use strict';
// KEEPITIL admin Connect panel (Joe 2026-12-22). kil-admin-connect.js talks only to the admin RPCs of docs/proposed/ADMIN_CONNECT_profiles.DRAFT.sql.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');
const C = require(path.join(ROOT, 'assets', 'js', 'kil-admin-connect.js'));
const DASH = fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8');
const MISSING = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.admin_list_profiles' } };
const fake = (answers) => ({ calls: [], rpc(name, args) { this.calls.push([name, args]); const a = answers[name]; return Promise.resolve(typeof a === 'function' ? a(args) : (a || MISSING)); } });
const tick = () => new Promise((r) => setTimeout(r, 0));
const mk = () => { const doc = new JSDOM('<div id="b"></div>').window.document; return [doc, doc.getElementById('b')]; };
const P = { slug: 'nick-doe', display_name: 'Nick Doe', location: 'LA', account_type: 'editorial_artist', entity_category: 'artist', status: 'published', tagline: 'DJ' };
const LIST = (rows) => ({ data: { ok: true, rows, counts: { all: rows.length, artists: 1, brands: 0, organizers: 0, venues: 0, hidden: 0, review: 0 } }, error: null });
const ok = { data: { ok: true }, error: null };

test('not an admin: team-only line; before the SQL: not switched on', async () => {
  let [doc, el] = mk(); let sb = fake({ is_admin: { data: false, error: null } });
  assert.equal(await C.mount(el, sb, doc, {}), 'not_admin'); assert.deepEqual(sb.calls.map((c) => c[0]), ['is_admin']);
  [doc, el] = mk(); sb = fake({ is_admin: { data: true, error: null } });
  assert.equal(await C.mount(el, sb, doc, {}), 'not_applied'); assert.match(el.textContent, /not switched on yet/);
});

test('rows show name, category, state; actions Edit + Hide (Show when hidden); never a delete; hostile text stays text', async () => {
  const [doc, el] = mk();
  const bad = { slug: 'x1', display_name: '<img src=x onerror=alert(1)>', status: 'hidden', account_type: null, entity_category: null };
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P, bad]) });
  assert.equal(await C.mount(el, sb, doc, {}), 2);
  assert.equal(el.querySelectorAll('img').length, 0);
  const rows = el.querySelectorAll('.ac-row'); const labels = (r) => [...r.querySelectorAll('.ac-acts .ac-btn')].map((b) => b.textContent);
  assert.deepEqual(labels(rows[0]), ['Edit', 'Hide']); assert.deepEqual(labels(rows[1]), ['Edit', 'Show']);
  assert.match(rows[0].textContent, /artist/); assert.ok(![...el.querySelectorAll('button')].some((b) => /delete|remove/i.test(b.textContent)));
});

test('Hide asks; OK sets status hidden then reloads; Show sets published', async () => {
  let [doc, el] = mk(); let n = 0;
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_set_profile_status: () => { n++; return ok; } });
  await C.mount(el, sb, doc, {}, () => false); [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); assert.equal(n, 0);
  await C.mount(el, sb, doc, {}, () => true); [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_set_profile_status')[1], { p_slug: 'nick-doe', p_status: 'hidden', p_note: null });
  [doc, el] = mk(); const sb2 = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([Object.assign({}, P, { status: 'hidden' })]), admin_set_profile_status: ok });
  await C.mount(el, sb2, doc, {}); [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); await tick();
  assert.equal(sb2.calls.find((c) => c[0] === 'admin_set_profile_status')[1].p_status, 'published');
});

test('Edit sends only the changed fields, including the category; no change sends nothing', async () => {
  const [doc, el] = mk();
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_edit_profile: ok });
  await C.mount(el, sb, doc, {});
  el.querySelector('.ac-acts .ac-btn').click();
  let f = el.querySelector('.ac-edit'); const submit = () => f.dispatchEvent(new f.ownerDocument.defaultView.Event('submit', { cancelable: true }));
  submit(); await tick(); assert.equal(sb.calls.filter((c) => c[0] === 'admin_edit_profile').length, 0);
  assert.equal(el.querySelector('.ac-edit'), null, 'no change closes the form');
  el.querySelector('.ac-acts .ac-btn').click(); f = el.querySelector('.ac-edit');
  el.querySelectorAll('.ac-edit .ac-in')[0].value = 'Nick D.'; f.querySelector('select').value = 'brand'; submit(); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_edit_profile')[1], { p_slug: 'nick-doe', p_fields: { display_name: 'Nick D.', entity_category: 'brand' }, p_note: null });
});

test('venue pages use the venue RPCs: hide = draft', async () => {
  const [doc, el] = mk(); const V = { slug: 'the-room', name: 'The Room', city: 'LB', status: 'published' };
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_venues: { data: { ok: true, rows: [V], counts: { all: 1 } }, error: null }, admin_set_venue_status: ok });
  await C.mount(el, sb, doc, { kind: 'venues' }, () => true); [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_set_venue_status')[1], { p_slug: 'the-room', p_status: 'draft', p_note: null });
});

test('a refused change shows the reason', async () => {
  const [doc, el] = mk();
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_set_profile_status: { data: { ok: false, error: 'forbidden' }, error: null } });
  await C.mount(el, sb, doc, {}, () => true); [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); await tick();
  assert.match(el.querySelector('.ac-msg').textContent, /forbidden/);
});

test('dashboard wires the Connect admin tab for admins only', () => {
  assert.match(DASH, /\['connect','Connect'\]/); assert.match(DASH, /ADMIN_PANELS=\{[^}]*connect:1/); assert.match(DASH, /id="tab-connect"/);
  assert.match(DASH, /<script src="\/assets\/js\/kil-admin-connect\.js\?v=h[0-9a-f]{8}"><\/script>/); assert.match(DASH, /g==='connect'\) loadConnectAdmin\(\)/);
});

test('Show runs the publish gate: its refusal text is shown as text in the panel, the row stays hidden, nothing reloads', async () => {
  const [doc, el] = mk();
  const gate = 'profile "nick-doe" cannot be published — missing: at least one verified source URL returning 200, <b>last_reviewed_at</b>';
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([Object.assign({}, P, { status: 'hidden' })]), admin_set_profile_status: { data: { ok: false, error: gate, gate: true }, error: null } });
  await C.mount(el, sb, doc, {});
  [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); await tick();
  const m = el.querySelector('.ac-msg'); assert.ok(m.textContent.includes(gate), 'the whole gate message');
  assert.equal(m.querySelector('b'), null, 'text, never HTML');
  assert.equal(sb.calls.filter((c) => c[0] === 'admin_list_profiles').length, 1, 'no reload after a refusal');
  assert.match(el.querySelector('.ac-state').textContent, /Hidden/);
});
