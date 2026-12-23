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
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_get_profile: { data: { ok: true, row: Object.assign({}, P, { bio: 'Real bio', about: 'Real about' }) }, error: null }, admin_edit_profile: ok });
  await C.mount(el, sb, doc, {});
  el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  let f = el.querySelector('.ac-edit'); const submit = () => f.dispatchEvent(new f.ownerDocument.defaultView.Event('submit', { cancelable: true }));
  submit(); await tick(); assert.equal(sb.calls.filter((c) => c[0] === 'admin_edit_profile').length, 0);
  assert.equal(el.querySelector('.ac-edit'), null, 'no change closes the form');
  el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick(); f = el.querySelector('.ac-edit');
  el.querySelectorAll('.ac-edit .ac-in')[0].value = 'Nick D.'; f.querySelector('select').value = 'brand'; submit(); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_edit_profile')[1], { p_slug: 'nick-doe', p_fields: { display_name: 'Nick D.', entity_category: 'brand' }, p_note: null, p_expected: { display_name: 'Nick Doe', entity_category: 'artist' } });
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

const full = (o) => ({ data: { ok: true, row: o }, error: null });
const submit = (f) => f.dispatchEvent(new f.ownerDocument.defaultView.Event('submit', { cancelable: true }));
test('DATA LOSS FIX: the edit form loads the FULL row (existing bio/about/booking note show), and saving one field never sends the others', async () => {
  const [doc, el] = mk();
  const row = Object.assign({}, P, { tagline: 'A very long tagline that the list only previews', bio: 'Real bio text', about: 'Real about text' });
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([Object.assign({}, P, { tagline: 'A very long tag' })]), admin_get_profile: full(row), admin_edit_profile: ok });
  await C.mount(el, sb, doc, {}); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_get_profile')[1], { p_slug: 'nick-doe' });
  const vals = [...el.querySelectorAll('.ac-edit .ac-in')].map((i) => i.value);
  assert.ok(vals.includes('Real bio text') && vals.includes('Real about text') && vals.includes('A very long tagline that the list only previews'), 'the real text is in the form: ' + vals);
  const f = el.querySelector('.ac-edit'); const ins = [...f.querySelectorAll('.ac-in')];
  ins[0].value = 'Nick Renamed';
  f.dispatchEvent(new f.ownerDocument.defaultView.Event('submit', { cancelable: true })); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_edit_profile')[1].p_fields, { display_name: 'Nick Renamed' }, 'only the changed field; bio/about/tagline untouched');
});

test('venue edit form loads about + booking note too, and a no-change save sends nothing', async () => {
  const [doc, el] = mk(); const V = { slug: 'the-room', name: 'The Room', city: 'LB', status: 'published' };
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_venues: { data: { ok: true, rows: [V], counts: { all: 1 } }, error: null },
    admin_get_venue: full(Object.assign({}, V, { about: 'Long about', booking_note: 'Call us' })), admin_edit_venue: ok });
  await C.mount(el, sb, doc, { kind: 'venues' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  const vals = [...el.querySelectorAll('.ac-edit .ac-in')].map((i) => i.value); assert.ok(vals.includes('Long about') && vals.includes('Call us'), String(vals));
  const f = el.querySelector('.ac-edit'); f.dispatchEvent(new f.ownerDocument.defaultView.Event('submit', { cancelable: true })); await tick();
  assert.equal(sb.calls.filter((c) => c[0] === 'admin_edit_venue').length, 0);
});

test('if the full row cannot be loaded there is NO form (never an empty one) and the reason shows', async () => {
  const [doc, el] = mk();
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_get_profile: { data: { ok: false, error: 'no such profile' }, error: null } });
  await C.mount(el, sb, doc, {}); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  assert.equal(el.querySelector('.ac-edit'), null); assert.match(el.querySelector('.ac-msg').textContent, /no such profile/);
});

test('paging: Older sends (updated_at, slug) of the last row; 51 profiles show "Showing 1-50 of 51"; Newer returns', async () => {
  const [doc, el] = mk();
  const rows = (n, s0) => Array.from({ length: n }, (_, i) => Object.assign({}, P, { slug: 'p' + (s0 + i), display_name: 'P' + (s0 + i), updated_at: '2026-12-01T00:00:' + String(59 - (s0 + i) % 60).padStart(2, '0') + 'Z' }));
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: (a) => ({ data: { ok: true, rows: a.p_before_updated ? rows(1, 50) : rows(50, 0), has_more: !a.p_before_updated, counts: { all: 51 } }, error: null }) });
  await C.mount(el, sb, doc, {});
  assert.match(el.querySelector('.ac-pg').textContent, /Showing 1-50 of 51 · page 1/);
  const btn = (t) => [...el.querySelectorAll('.ac-pager .ac-btn')].find((b) => b.textContent === t);
  btn('Older').click(); await tick(); await tick();
  const c2 = sb.calls.filter((c) => c[0] === 'admin_list_profiles')[1][1]; const last = rows(50, 0)[49];
  assert.deepEqual([c2.p_before_updated, c2.p_before_slug], [last.updated_at, last.slug]);
  assert.match(el.querySelector('.ac-pg').textContent, /Showing 51-51 of 51 · page 2/); assert.equal(btn('Older').disabled, true);
  btn('Newer').click(); await tick(); await tick(); assert.equal(el.querySelectorAll('.ac-row').length, 50);
});

test('rapid tab switch: a stale reply never overwrites the latest tab', async () => {
  const [doc, el] = mk(); let release; const slow = new Promise((r) => { release = r; });
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: (a) => (a.p_filter === 'artists' ? slow : LIST([Object.assign({}, P, { display_name: 'FRESH BRAND' })])) });
  await C.mount(el, sb, doc, {});
  [...el.querySelectorAll('.ac-tab')].find((b) => /^Artists/.test(b.textContent)).click(); await tick();
  [...el.querySelectorAll('.ac-tab')].find((b) => /^Brands/.test(b.textContent)).click(); await tick(); await tick();
  release(LIST([Object.assign({}, P, { display_name: 'STALE ARTIST' })])); await tick(); await tick();
  assert.match(el.textContent, /FRESH BRAND/); assert.doesNotMatch(el.textContent, /STALE ARTIST/);
  assert.ok([...el.querySelectorAll('.ac-tab.on')].some((b) => /^Brands/.test(b.textContent)));
});

test('a row\'s buttons are disabled while its action is pending; a second click is ignored', async () => {
  const [doc, el] = mk(); let release, n = 0; const slow = new Promise((r) => { release = r; });
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_set_profile_status: () => { n++; return slow; } });
  await C.mount(el, sb, doc, {}, () => true);
  const row = el.querySelector('.ac-row'); const b = () => [...row.querySelectorAll('.ac-acts .ac-btn')];
  b()[1].click(); await tick(); assert.ok(b().every((x) => x.disabled)); b()[0].click(); b()[1].click(); await tick(); assert.equal(n, 1);
  release(ok); await tick(); await tick(); await tick(); assert.ok([...el.querySelectorAll('.ac-row .ac-btn')].every((x) => !x.disabled));
});

test('OFF-LIST CATEGORY stays unless changed on purpose; and SAVE IN FLIGHT disables the form buttons, ignores a second submit, re-enables after a refusal', async () => {
  let [doc, el] = mk();
  const row = Object.assign({}, P, { entity_category: 'podcast', bio: 'Real bio', about: 'Real about' });
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_get_profile: full(row), admin_edit_profile: ok });
  await C.mount(el, sb, doc, {}); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  let f = el.querySelector('.ac-edit'); const sel = f.querySelector('select');
  assert.equal(sel.value, 'podcast'); assert.ok([...sel.options].some((o) => o.value === 'podcast' && /not on the list/.test(o.textContent)));
  [...f.querySelectorAll('.ac-in')][0].value = 'Nick R.'; submit(f); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_edit_profile')[1].p_fields, { display_name: 'Nick R.' }, 'category untouched (control: it used to be sent as null)');
  el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick(); f = el.querySelector('.ac-edit'); f.querySelector('select').value = ''; submit(f); await tick(); await tick();
  assert.deepEqual(sb.calls.filter((c) => c[0] === 'admin_edit_profile')[1][1].p_fields, { entity_category: null }, 'explicit (none) clears');
  [doc, el] = mk(); let n = 0, rel; const slow = new Promise((r) => { rel = r; });
  const sb2 = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_get_profile: full(row), admin_edit_profile: () => { n++; return slow; } });
  await C.mount(el, sb2, doc, {}); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  f = el.querySelector('.ac-edit'); [...f.querySelectorAll('.ac-in')][0].value = 'X'; submit(f); await tick();
  assert.ok([...f.querySelectorAll('button')].every((b) => b.disabled)); submit(f); await tick(); assert.equal(n, 1);
  rel({ data: { ok: false, error: 'refused' }, error: null }); await tick(); await tick(); await tick();
  assert.ok([...f.querySelectorAll('button')].every((b) => !b.disabled));
});

test('ROW RACE: while a row\'s form is saving its Hide is off (a click is ignored), and while Hide runs a save is ignored', async () => {
  const row = Object.assign({}, P, { bio: 'b', about: 'a' }); const hold = () => new Promise(() => {});
  let [doc, el] = mk();
  let sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_get_profile: full(row), admin_edit_profile: hold, admin_set_profile_status: ok });
  await C.mount(el, sb, doc, { kind: 'profiles' }, () => true); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  let f = el.querySelector('.ac-edit'); f.querySelectorAll('.ac-in')[0].value = 'Renamed'; submit(f); await tick();
  const hide = [...el.querySelectorAll('.ac-acts .ac-btn')][1];
  assert.equal(hide.disabled, true); hide.click(); await tick();
  assert.equal(sb.calls.filter((c) => /set_profile|status|hide/.test(c[0]) && c[0] !== 'admin_list_profiles').length, 0, 'a click during a pending save is ignored');
  [doc, el] = mk();
  sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_get_profile: full(row), admin_edit_profile: ok, admin_set_profile_status: hold });
  await C.mount(el, sb, doc, { kind: 'profiles' }, () => true); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  f = el.querySelector('.ac-edit'); [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick();
  f.querySelectorAll('.ac-in')[0].value = 'Renamed'; submit(f); await tick();
  assert.equal(sb.calls.filter((c) => c[0] === 'admin_edit_profile').length, 0, 'a save during a pending action is ignored');
});

test('CAS (Connect): a venue/profile save sends the original values; a stale refusal names the field and offers Reload', async () => {
  const row = Object.assign({}, P, { bio: 'b', about: 'a' });
  let [doc, el] = mk();
  const stale = { data: { ok: false, error: 'changed since you opened it', stale: true, fields: ['display_name'] }, error: null };
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_profiles: LIST([P]), admin_get_profile: full(row), admin_edit_profile: stale });
  await C.mount(el, sb, doc, { kind: 'profiles' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  const f = el.querySelector('.ac-edit'); f.querySelectorAll('.ac-in')[0].value = 'Renamed'; submit(f); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_edit_profile')[1].p_expected, { display_name: 'Nick Doe' });
  assert.match(el.querySelector('.ac-msg').textContent, /display_name was changed by someone else/); assert.ok(el.querySelector('.ac-msg .ac-reload'));
});
