/* Admin Signups tab (dashboard.html): wiring, allow-list, filters, and the DRAFT SQL it calls. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../../dashboard.html', import.meta.url), 'utf8');
const sql = readFileSync(new URL('../../db/drafts/2026-12-18-admin-signups.sql', import.meta.url), 'utf8');
const rollback = readFileSync(new URL('../../db/drafts/2026-12-18-admin-signups.rollback.sql', import.meta.url), 'utf8');

test('Signups is an admin-only tab with a panel and a loader', () => {
  assert.match(html, /\['signups','Signups'\]/);
  assert.match(html, /ADMIN_PANELS=\{[^}]*signups:1/);
  assert.match(html, /id="tab-signups"/);
  assert.match(html, /else if\(g==='signups'\) loadSignups\(\)/);
});

test('every data-click action the tab renders is on the KilActions allow-list', () => {
  const allow = /KilActions\.allow\(\[([^\]]*)\]/.exec(html)[1];
  for (const a of ['signupsFilter', 'signupsHide', 'signupsRestore', 'signupsRefresh']) {
    assert.ok(allow.includes('"' + a + '"'), a + ' not allowed');
    assert.ok(html.includes('data-click="' + a + '"') || html.includes('function ' + a + '('), a + ' not wired');
  }
});

test('the RPCs the page calls exist in the DRAFT SQL and are dropped by the rollback', () => {
  for (const fn of ['get_kil_signups_admin', 'admin_set_listing_status']) {
    assert.ok(html.includes("rpc('" + fn + "'"), fn + ' not called');
    assert.match(sql, new RegExp('function public\\.' + fn));
    assert.match(rollback, new RegExp('drop function if exists public\\.' + fn));
  }
  assert.equal((sql.match(/public\.is_admin\(\)/g) || []).length >= 2, true, 'both functions gate on is_admin');
  assert.equal(/grant execute[^;]*to anon/i.test(sql), false);
});

const a = html.indexOf('var SU_ROWS=[]');
const b = html.indexOf('async function loadSignups()');
assert.ok(a > 0 && b > a);
const ctx = vm.createContext({ Date, JSON, String, Array });
vm.runInContext(html.slice(a, b).replace(/function suRender[\s\S]*$/, ''), ctx);
const day = 864e5;
const iso = (d) => new Date(Date.now() + d * day).toISOString();
const rows = {
  newFree: { signed_up_at: iso(-1), email_confirmed_at: iso(-1), slug: 'a', status: 'published', plan_tier: 'free' },
  paid: { signed_up_at: iso(-30), email_confirmed_at: iso(-30), slug: 'b', status: 'published', plan_tier: 'general', plan_paid_until: iso(20) },
  expiredPrime: { signed_up_at: iso(-90), email_confirmed_at: iso(-90), slug: 'c', status: 'published', plan_tier: 'prime', plan_paid_until: iso(-2) },
  prime: { signed_up_at: iso(-90), email_confirmed_at: iso(-90), slug: 'd', status: 'published', plan_tier: 'prime', plan_paid_until: iso(5), entity_category: 'venue' },
  bare: { signed_up_at: iso(-2), email_confirmed_at: null }
};
const m = (r, f) => vm.runInContext('suMatch', ctx)(r, f);
test('filters: plan reads only from tier + a live paid-until date', () => {
  assert.equal(m(rows.newFree, 'new'), true);
  assert.equal(m(rows.paid, 'paid'), true);
  assert.equal(m(rows.expiredPrime, 'paid'), false, 'expired Prime is not paid');
  assert.equal(m(rows.expiredPrime, 'published_free'), true);
  assert.equal(m(rows.prime, 'prime'), true);
  assert.equal(m(rows.prime, 'venues'), true);
  assert.equal(m(rows.bare, 'unverified'), true);
  assert.equal(m(rows.bare, 'no_listing'), true);
  assert.equal(m(rows.paid, 'new'), false);
});
