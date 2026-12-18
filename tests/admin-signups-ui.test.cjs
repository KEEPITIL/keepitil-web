'use strict';
// KEEPITIL admin Signups page (Joe 2026-12-18). kil-admin-signups.js reads the admin-only RPC kil_admin_signups (DRAFT SQL 20261218100000). Until that SQL is
// applied the RPC does not exist: the page says it is not switched on and shows no rows. Non-admins see the team-only line. Server text is set as text, never HTML.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const S = require(path.join(ROOT, 'assets', 'js', 'kil-admin-signups.js'));
const PAGE = fs.readFileSync(path.join(ROOT, 'admin-signups.html'), 'utf8');
const MISSING = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.kil_admin_signups' } };

function fake(answers) {
  return { calls: [], rpc(name, args) { this.calls.push([name, args]); const a = answers[name]; return Promise.resolve(typeof a === 'function' ? a(args) : (a || MISSING)); } };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const box = () => new JSDOM('<div id="b"></div>').window.document;
const X = { user_id: 'u1', email: 'a@example.com', signed_up_at: '2026-12-17T20:00:00Z', email_confirmed_at: '2026-12-17T20:05:00Z', last_sign_in_at: null, handle: 'amy', display_name: 'Amy',
  signup_source: 'auth.users insert', profile_slug: 'amy', account_type: 'subscriber_profile', plan_tier: 'free', plan_paid_until: null, events_total: 2, events_published: 1, events_in_review: 1,
  first_event_at: '2026-12-17T21:00:00Z', paid_orders: 0, plan_changed_at: null, plan_item: null, stage: 'in_review' };

test('not an admin: the team-only line, and the signups RPC is never called', async () => {
  const doc = box(); const el = doc.getElementById('b'); const sb = fake({ is_admin: { data: false, error: null } });
  assert.equal(await S.mount(el, sb, doc, {}), 'not_admin');
  assert.match(el.textContent, /KEEPITIL team only/);
  assert.deepEqual(sb.calls.map((c) => c[0]), ['is_admin']);
});

test('before the SQL is applied: says it is not switched on, no rows', async () => {
  const doc = box(); const el = doc.getElementById('b'); const sb = fake({ is_admin: { data: true, error: null } });
  assert.equal(await S.mount(el, sb, doc, {}), 'not_applied');
  assert.match(el.textContent, /not switched on yet/);
  assert.equal(el.querySelectorAll('.su-row').length, 0);
});

test('admin sees a row per account with stage, dates, events and plan; counts on the tabs; hostile text stays text', async () => {
  const doc = box(); const el = doc.getElementById('b');
  const hostile = Object.assign({}, X, { user_id: 'u2', email: '<img src=x onerror=alert(1)>@x.com', display_name: '<b>x</b>', handle: null, profile_slug: null, stage: 'signed_up', email_confirmed_at: null, events_total: 0 });
  const sb = fake({ is_admin: { data: true, error: null }, kil_admin_signups: { data: { days: 30, stage: null, counts: { signed_up: 1, in_review: 1 }, rows: [X, hostile] }, error: null } });
  assert.equal(await S.mount(el, sb, doc, {}), 2);
  assert.deepEqual(sb.calls[1], ['kil_admin_signups', { p_days: 30, p_stage: null, p_limit: 200 }]);
  const rows = el.querySelectorAll('.su-row');
  assert.equal(rows.length, 2);
  assert.match(rows[0].textContent, /a@example\.com/); assert.match(rows[0].textContent, /In review/);
  assert.match(rows[0].textContent, /2 events, 1 published, 1 in review/); assert.match(rows[0].textContent, /plan free/); assert.match(rows[0].textContent, /profile amy \(subscriber profile\)/);
  assert.match(rows[1].textContent, /email not confirmed/); assert.match(rows[1].textContent, /Signed up/);
  assert.equal(el.querySelectorAll('img, b').length, 0, 'server text is text, not markup');
  const tabs = Array.from(el.querySelectorAll('.su-tab')).map((t) => t.textContent);
  assert.ok(tabs.includes('All 2') && tabs.includes('Signed up 1') && tabs.includes('In review 1') && tabs.includes('Paid 0'));
  assert.equal(el.querySelectorAll('a.su-link').length, 1, 'only the account with a valid profile slug gets a link');
});

test('a stage tab and a range button call the RPC again with that stage / days', async () => {
  const doc = box(); const el = doc.getElementById('b');
  const sb = fake({ is_admin: { data: true, error: null }, kil_admin_signups: { data: { counts: {}, rows: [] }, error: null } });
  await S.mount(el, sb, doc, {});
  assert.match(el.textContent, /No signups in this range/);
  Array.from(el.querySelectorAll('.su-tab')).find((t) => /^Paid/.test(t.textContent)).click(); await tick(); await tick();
  assert.deepEqual(sb.calls[sb.calls.length - 1], ['kil_admin_signups', { p_days: 30, p_stage: 'paid', p_limit: 200 }]);
  Array.from(el.querySelectorAll('.su-tab')).find((t) => t.textContent === '90 days').click(); await tick(); await tick();
  assert.deepEqual(sb.calls[sb.calls.length - 1], ['kil_admin_signups', { p_days: 90, p_stage: 'paid', p_limit: 200 }]);
});

test('a server error object (not the missing function) shows its message', async () => {
  const doc = box(); const el = doc.getElementById('b');
  const sb = fake({ is_admin: { data: true, error: null }, kil_admin_signups: { data: { error: 'not_admin', message: 'KEEPITIL team only.' }, error: null } });
  assert.equal(await S.mount(el, sb, doc, {}), 'error');
  assert.match(el.textContent, /KEEPITIL team only/);
});

test('page: noindex, stamped script, no email/Stripe code, mounts the module', () => {
  assert.match(PAGE, /name="robots" content="noindex,nofollow"/);
  assert.match(PAGE, /\/assets\/js\/kil-admin-signups\.js\?v=h[0-9a-f]{8}/);
  assert.match(PAGE, /KilAdminSignups\.mount\(/);
  assert.doesNotMatch(PAGE, /stripe|mailto:|sendEmail|functions\/v1/i);
});
