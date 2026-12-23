'use strict';
// One canonical kind for a Connect profile: entity_category wins, account_type (minus editorial_) is the fallback. The same table is pinned in the database function (tests/admin-cas-canonical.pglite.test.mjs).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');
const K = require(path.join(ROOT, 'assets', 'js', 'kil-profile-kind.js'));
const CASES = [['editorial_brand', 'venue', 'venue'], ['editorial_brand', null, 'brand'], ['editorial_organizer', '', 'organizer'], ['editorial_venue', ' brand ', 'brand'], ['venue', null, 'venue'], [null, null, ''], ['editorial_artist', 'artist', 'artist'], ['editorial_brand', 'services', 'services']];

test('kind(): entity_category wins when set, account_type is the fallback (conflicting labels)', () => {
  CASES.forEach(([a, e, want]) => assert.equal(K.kind(a, e), want, a + '/' + e));
});

test('the SQL draft states the same rule and the same cases (so the two cannot drift)', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'docs', 'proposed', 'ADMIN_CAS_CANONICAL.DRAFT.sql'), 'utf8');
  assert.match(sql, /coalesce\(nullif\(btrim\(p_entity_category\), ''\), nullif\(regexp_replace\(btrim\(coalesce\(p_account_type, ''\)\), '\^editorial_', ''\), ''\)\)/);
  ['artist', 'brand', 'organizer', 'venue'].forEach((k) => assert.match(sql, new RegExp("public\\.kil_profile_kind\\(entity_category, account_type\\) = '" + k + "'")));
  assert.doesNotMatch(sql.slice(sql.indexOf('admin_list_profiles'), sql.indexOf('drop function if exists public.admin_edit_profile')), /account_type = 'editorial_/);
});

test('public roster: a profile whose admin set Venue is a Venue even when its account_type says editorial_brand; Services and unknown stay out', () => {
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'pages', 'connect-roster.js'), 'utf8');
  assert.match(src, /var kind=window\.KilProfileKind\.kind\(p\.account_type,p\.entity_category\); if\(\['brand','organizer','venue'\]\.indexOf\(kind\)<0\) kind=''/);
  const i = src.indexOf('var kind=window.KilProfileKind'), body = src.slice(i, src.indexOf('if(!kind) return;', i));
  const run = (a, e) => { const w = new JSDOM('<body></body>', { runScripts: 'outside-only' }).window; w.eval(fs.readFileSync(path.join(ROOT, 'assets', 'js', 'kil-profile-kind.js'), 'utf8')); w.p = { account_type: a, entity_category: e }; w.eval('var p=window.p;' + body + ';window.out=kind;'); return w.out; };
  assert.equal(run('editorial_brand', 'venue'), 'venue', 'the roster showed this as Brand before');
  assert.equal(run('editorial_brand', null), 'brand'); assert.equal(run('editorial_organizer', ''), 'organizer');
  assert.equal(run('editorial_brand', 'services'), '', 'services is not a Connect category'); assert.equal(run('editorial_artist', null), '');
});

test('pages load the shared file BEFORE the scripts that use it', () => {
  const dash = fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8'), con = fs.readFileSync(path.join(ROOT, 'connect', 'index.html'), 'utf8');
  assert.ok(dash.indexOf('/assets/js/kil-profile-kind.js?v=h') > 0 && dash.indexOf('/assets/js/kil-profile-kind.js') < dash.indexOf('/assets/js/kil-admin-connect.js'));
  assert.ok(con.indexOf('/assets/js/kil-profile-kind.js?v=h') > 0 && con.indexOf('/assets/js/kil-profile-kind.js') < con.indexOf('/assets/js/pages/connect-roster.js'));
});

test('admin Connect row label uses the same kind: a conflicting row shows its entity_category', () => {
  const C = require(path.join(ROOT, 'assets', 'js', 'kil-admin-connect.js'));
  const doc = new JSDOM('<div></div>').window.document;
  const w = C.row(doc, 'profiles', { slug: 'both', display_name: 'Both', account_type: 'editorial_brand', entity_category: 'venue', status: 'published' }, () => {}, () => {}, () => {});
  assert.equal(w.querySelector('.ac-kind').textContent, 'venue');
});
