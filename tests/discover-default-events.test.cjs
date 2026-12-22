'use strict';
// Joe 12-22 (live bug): Discover opened on "MAR · MUSIC · CA" / "No events for this filter." Defaults must widen until events exist.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const KF = require('../assets/js/kil-ev-filters.js');
const ev = (date, state, ecat) => ({ date, state, ecat: ecat || 'music' });
const TODAY = '2026-12-22';

test('settleDefaults: CA music has events -> stays; month = first at/after today (past months skipped)', () => {
  const r = KF.settleDefaults([ev('2026-11-30', 'CA'), ev('2027-03-05', 'CA'), ev('2027-01-10', 'CA')], TODAY, { state: 'CA', cat: 'music' });
  assert.deepEqual([r.state, r.cat, r.month, r.widened], ['CA', 'music', '2027-01', false]);
});
test('settleDefaults: December today, CA+music empty -> widens state first, then category; never an empty month', () => {
  let r = KF.settleDefaults([ev('2027-03-05', 'NY'), ev('2027-03-09', 'CA', 'food')], TODAY, { state: 'CA', cat: 'music' });
  assert.deepEqual([r.state, r.cat, r.month, r.widened], ['', 'music', '2027-03', true]);
  r = KF.settleDefaults([ev('2027-04-09', 'CA', 'food')], TODAY, { state: 'CA', cat: 'music' });
  assert.deepEqual([r.state, r.cat, r.month], ['', '', '2027-04']);
  assert.equal(KF.settleDefaults([], TODAY, { state: 'CA', cat: 'music' }).month, '');
});
test('settleDefaults: only-past events still pick a month; falls back to the first one', () => {
  assert.equal(KF.settleDefaults([ev('2026-10-01', 'CA')], TODAY, { state: 'CA', cat: 'music' }).month, '2026-10');
});

test('page: settleDefaultView drives the first paint; empty filter offers Show all that clears picks', () => {
  assert.match(HTML, /settleDefaultView\(\);\s*\/\* Joe 12-22/);
  assert.match(HTML, /No events for this filter\. <button type="button" class="evx-showall" id="evx-showall">Show all<\/button>/);
  const a = HTML.indexOf('var selState=null, selCounty={}, selCity={};'), b = HTML.indexOf('function slugify(e)');
  const ctx = { EVENTS: [ev('2027-03-05', 'NY'), ev('2027-03-12', 'CA', 'food')], window: { KilEvFilters: KF, KIL_TODAY: TODAY }, activeCat: 'music', activeGenre: '', activeMonth: 'MAR', MONTHS: [],
    sessionStorage: { getItem: () => null, setItem() {} }, document: { getElementById: () => null } };
  ctx.window.sessionStorage = ctx.sessionStorage; vm.createContext(ctx); vm.runInContext(HTML.slice(a, b), ctx);
  vm.runInContext("selState='CA'; settleDefaultView();", ctx);
  assert.equal(vm.runInContext('selState', ctx), null, 'CA widened away');
  assert.equal(vm.runInContext('activeMonth', ctx), '2027-03');
  assert.equal(vm.runInContext('MONTHS.length', ctx), 1);
  assert.equal(vm.runInContext('EVENTS.filter(inGenre).length', ctx), 1, 'the page now has events');
});
