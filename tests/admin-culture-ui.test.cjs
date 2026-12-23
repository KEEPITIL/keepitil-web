'use strict';
// KEEPITIL admin Culture panel (Joe 2026-12-22). kil-admin-culture.js talks only to the admin RPCs of docs/proposed/ADMIN_CULTURE_videos.DRAFT.sql.
// Until that SQL is applied the RPCs do not exist: the panel says so. Non-admins see the team-only line. Server text is set as text. No delete button exists.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const C = require(path.join(ROOT, 'assets', 'js', 'kil-admin-culture.js'));
const DASH = fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8');
const MISSING = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.admin_list_videos' } };
const fake = (answers) => ({ calls: [], rpc(name, args) { this.calls.push([name, args]); const a = answers[name]; return Promise.resolve(typeof a === 'function' ? a(args) : (a || MISSING)); } });
const tick = () => new Promise((r) => setTimeout(r, 0));
const mk = () => { const doc = new JSDOM('<div id="b"></div>').window.document; return [doc, doc.getElementById('b')]; };
const V = { id: '11111111-1111-4111-8111-111111111111', external_id: 'abcdefghijk', title: 'A video', creator_name: 'Chan', is_short: false, review_status: 'approved', embed_status: 'active', published_at: '2026-12-20T00:00:00Z', created_at: '2026-12-20T00:00:00Z', has_prestate: false };
const LIST = (rows) => ({ data: { ok: true, rows, counts: { all: rows.length, videos: rows.length, shorts: 0, review: 0, hidden: 0, flagged: 0 } }, error: null });

test('not an admin: team-only line, no list call', async () => {
  const [doc, el] = mk(); const sb = fake({ is_admin: { data: false, error: null } });
  assert.equal(await C.mount(el, sb, doc, {}), 'not_admin');
  assert.match(el.textContent, /KEEPITIL team only/);
  assert.deepEqual(sb.calls.map((c) => c[0]), ['is_admin']);
});

test('before the SQL is applied: says it is not switched on', async () => {
  const [doc, el] = mk(); const sb = fake({ is_admin: { data: true, error: null } });
  assert.equal(await C.mount(el, sb, doc, {}), 'not_applied');
  assert.match(el.textContent, /not switched on yet/);
});

test('rows: state, actions per state; never a delete; hostile text stays text', async () => {
  const [doc, el] = mk();
  const hostile = Object.assign({}, V, { id: '22222222-2222-4222-8222-222222222222', title: '<img src=x onerror=alert(1)>', embed_status: 'unavailable', has_prestate: true, hidden_reason: 'admin hide', flag_reports: 3, flag_code: 150 });
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_videos: LIST([V, hostile]) });
  assert.equal(await C.mount(el, sb, doc, {}), 2);
  assert.equal(el.querySelectorAll('img').length, 0);
  assert.ok(el.textContent.includes('<img src=x'));
  const rows = el.querySelectorAll('.ac-row');
  const labels = (r) => [...r.querySelectorAll('.ac-btn')].map((b) => b.textContent);
  assert.deepEqual(labels(rows[0]), ['Hide', 'Send to review']);
  assert.deepEqual(labels(rows[1]), ['Unhide', 'Send to review', 'Restore saved state', 'Dismiss flag']);
  assert.ok(![...el.querySelectorAll('button')].some((b) => /delete|remove/i.test(b.textContent)), 'no hard delete in the UI');
  assert.match(rows[1].textContent, /player flagged 3x \(code 150\)/);
  assert.equal(rows[0].querySelector('.ac-link').href, 'https://www.youtube.com/watch?v=abcdefghijk');
});

test('Hide asks first; Cancel changes nothing; OK calls admin_set_video_state then reloads', async () => {
  const [doc, el] = mk(); let set = 0;
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_videos: LIST([V]), admin_set_video_state: () => { set++; return { data: { ok: true }, error: null }; } });
  await C.mount(el, sb, doc, {}, () => false);
  el.querySelector('.ac-btn').click(); await tick();
  assert.equal(set, 0);
  await C.mount(el, sb, doc, {}, () => true);
  el.querySelector('.ac-btn').click(); await tick(); await tick();
  assert.equal(set, 1);
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_set_video_state')[1], { p_id: V.id, p_action: 'hide', p_note: null });
  assert.ok(sb.calls.filter((c) => c[0] === 'admin_list_videos').length >= 3, 'list reloads after a change');
});

test('a refused change shows the reason and keeps the row', async () => {
  const [doc, el] = mk();
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_videos: LIST([V]), admin_set_video_state: { data: { ok: false, error: 'forbidden' }, error: null } });
  await C.mount(el, sb, doc, {}, () => true);
  el.querySelector('.ac-btn').click(); await tick(); await tick();
  assert.match(el.querySelector('.ac-msg').textContent, /forbidden/);
  assert.equal(el.querySelectorAll('.ac-row').length, 1);
});

test('filter tabs call the list with that filter; the audit tab reads the audit RPC', async () => {
  const [doc, el] = mk();
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_videos: LIST([V]), admin_video_audit_list: { data: { ok: true, rows: [{ at: '2026-12-22T10:00:00Z', action: 'hide', external_id: 'abcdefghijk', note: 'why' }] }, error: null } });
  await C.mount(el, sb, doc, {});
  [...el.querySelectorAll('.ac-tab')].find((b) => /^Shorts/.test(b.textContent)).click(); await tick(); await tick();
  assert.equal(sb.calls.filter((c) => c[0] === 'admin_list_videos').pop()[1].p_filter, 'shorts');
  [...el.querySelectorAll('.ac-tab')].find((b) => /Audit/.test(b.textContent)).click(); await tick(); await tick();
  assert.match(el.querySelector('.ac-aud').textContent, /hide · abcdefghijk · why/);
});

test('dashboard wires the Culture admin tab for admins only', () => {
  assert.match(DASH, /\['culture','Culture'\]/);
  assert.match(DASH, /ADMIN_PANELS=\{[^}]*culture:1/);
  assert.match(DASH, /id="tab-culture"/);
  assert.match(DASH, /<script src="\/assets\/js\/kil-admin-culture\.js\?v=h[0-9a-f]{8}"><\/script>/);
  assert.match(DASH, /g==='culture'\) loadCultureAdmin\(\)/);
});

test('paging: 51 videos show "Showing 1-50 of 51 · page 1" with Older; Older sends the last row as cursor; Newer goes back', async () => {
  const [doc, el] = mk();
  const rows = (n, s) => Array.from({ length: n }, (_, i) => Object.assign({}, V, { id: '3000000' + String(s + i).padStart(1, '0') + '-0000-4000-8000-000000000000', title: 'V' + (s + i), created_at: '2026-12-01T00:' + String(59 - ((s + i) % 60)).padStart(2, '0') + ':00Z' }));
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_videos: (a) => (a.p_before_created ? { data: { ok: true, rows: rows(1, 50), has_more: false, counts: { all: 51 } }, error: null } : { data: { ok: true, rows: rows(50, 0), has_more: true, counts: { all: 51 } }, error: null }) });
  await C.mount(el, sb, doc, {});
  assert.equal(el.querySelectorAll('.ac-row').length, 50); assert.match(el.querySelector('.ac-pg').textContent, /Showing 1-50 of 51 · page 1/);
  const btn = (t) => [...el.querySelectorAll('.ac-pager .ac-btn')].find((b) => b.textContent === t);
  assert.equal(btn('Newer').disabled, true); assert.equal(btn('Older').disabled, false);
  btn('Older').click(); await tick(); await tick();
  const last = rows(50, 0)[49]; const call2 = sb.calls.filter((c) => c[0] === 'admin_list_videos')[1][1];
  assert.deepEqual([call2.p_before_created, call2.p_before_id], [last.created_at, last.id]);
  assert.equal(el.querySelectorAll('.ac-row').length, 1); assert.match(el.querySelector('.ac-pg').textContent, /Showing 51-51 of 51 · page 2/);
  assert.equal(btn('Older').disabled, true); btn('Newer').click(); await tick(); await tick();
  assert.equal(el.querySelectorAll('.ac-row').length, 50); assert.match(el.querySelector('.ac-pg').textContent, /page 1/);
});

test('rapid Videos -> Shorts: a stale Videos reply never overwrites the Shorts tab', async () => {
  const [doc, el] = mk(); let releaseVideos;
  const slow = new Promise((r) => { releaseVideos = r; });
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_videos: (a) => (a.p_filter === 'videos' ? slow : LIST([Object.assign({}, V, { title: 'A SHORT', is_short: true })])) });
  await C.mount(el, sb, doc, {});                                                   // All (fast)
  [...el.querySelectorAll('.ac-tab')].find((b) => /^Videos/.test(b.textContent)).click(); await tick();   // Videos: reply is slow
  [...el.querySelectorAll('.ac-tab')].find((b) => /^Shorts/.test(b.textContent)).click(); await tick(); await tick();
  assert.match(el.textContent, /A SHORT/);
  releaseVideos(LIST([Object.assign({}, V, { title: 'STALE VIDEO' })])); await tick(); await tick();
  assert.match(el.textContent, /A SHORT/); assert.doesNotMatch(el.textContent, /STALE VIDEO/);
  assert.ok([...el.querySelectorAll('.ac-tab.on')].some((b) => /^Shorts/.test(b.textContent)), 'the latest selection stays selected');
});

test('a row\'s buttons are disabled while its action is pending; a second click is ignored; they come back after', async () => {
  const [doc, el] = mk(); let release, n = 0; const slow = new Promise((r) => { release = r; });
  const sb = fake({ is_admin: { data: true, error: null }, admin_list_videos: LIST([V]), admin_set_video_state: () => { n++; return slow; } });
  await C.mount(el, sb, doc, {}, () => true);
  const row = el.querySelector('.ac-row'); const b = () => [...row.querySelectorAll('.ac-btn')];
  b()[1].click(); await tick();                                                      // Send to review: pending
  assert.ok(b().every((x) => x.disabled), 'all of the row\'s buttons disabled'); b()[0].click(); b()[1].click(); await tick();
  assert.equal(n, 1, 'no second action while pending');
  release({ data: { ok: true }, error: null }); await tick(); await tick(); await tick();
  assert.ok([...el.querySelectorAll('.ac-row .ac-btn')].every((x) => !x.disabled), 'fresh row, enabled again');
});
