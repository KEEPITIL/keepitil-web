'use strict';
// Desktop walk 2026-12-20: picking a genre with few events left a column of empty "0 DAYS" month headings and no sentence saying nothing matched.
// buildDays() now skips months with no days and, when nothing is left, says "No events for this filter."
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function run(daysByMonth, filt) {
  const a = HTML.indexOf('function buildDays(){'), b = HTML.indexOf('function bindCarousels(){');
  assert.ok(a > 0 && b > a);
  const list = { innerHTML: '', querySelectorAll: () => [] };
  const ctx = Object.assign({
    document: { getElementById: (id) => (id === 'evx-days-list' ? list : null) }, setTimeout: () => 0, markScroll() {}, bindCarousels() {},
    MONTHS: Object.keys(daysByMonth), PAGE: 7, expanded: {}, dayExpanded: {}, SPON_N: 0, SPON_LAST: '',
    daysOf: (mk) => daysByMonth[mk], mFull: (mk) => 'M' + mk, dayRow: (d) => '<div class="day">' + d + '</div>', MONF: [],
    activeGenre: '', activeCat: '', selState: null, extraCount: () => 0, markAreaPicked() {},
  }, filt || {});
  vm.createContext(ctx); vm.runInContext(HTML.slice(a, b) + '\nbuildDays();', ctx);
  return list.innerHTML;
}

test('a month with no days under the filter draws no heading', () => {
  const h = run({ '2026-12': ['d1'], '2027-02': [], '2027-03': [] }, { activeGenre: 'house' });
  assert.match(h, /M2026-12/);
  assert.doesNotMatch(h, /M2027-02|M2027-03|0 days/);
});

test('no month left with a genre active: one "No events for this filter." line', () => {
  const h = run({ '2027-02': [], '2027-03': [] }, { activeGenre: 'house' });
  assert.equal((h.match(/class="evx-empty"/g) || []).length, 1);
  assert.match(h, /No events for this filter\./);
  assert.doesNotMatch(h, /evx-mhead/);
});

test('no month left and no filter: the plain "No upcoming events yet." line', () => {
  assert.match(run({ '2027-02': [] }), /No upcoming events yet\./);
});

test('month pills: buildMonths draws only months that have days under the filter, and setGenre rebuilds them', () => {
  const a = HTML.indexOf('function buildMonths(){'), b = HTML.indexOf('function buildGenres(){');
  assert.ok(a > 0 && b > a);
  const el = { innerHTML: '', querySelectorAll: () => [] };
  const days = { '2026-12': ['d'], '2027-01': [], '2027-02': ['d'] };
  const ctx = { document: { getElementById: () => el }, MONTHS: Object.keys(days), daysOf: (m) => days[m], activeMonth: '2026-12', mLabel: (m) => 'L' + m, gotoMonth() {} };
  vm.createContext(ctx); vm.runInContext(HTML.slice(a, b) + '\nbuildMonths();', ctx);
  assert.match(el.innerHTML, /data-m="2026-12"/); assert.match(el.innerHTML, /data-m="2027-02"/);
  assert.doesNotMatch(el.innerHTML, /data-m="2027-01"/);
  const sg = HTML.slice(HTML.indexOf('function setGenre(g){'), HTML.indexOf('function setGenre(g){') + 400);
  assert.match(sg, /buildMonths\(\);\s*buildMustSee\(\); buildRecent\(\); buildDays\(\);/);
});

test('a category change drops an empty pill (setCat rebuilds the months) and a filtered-out active month falls to the first left', () => {
  const sc = HTML.slice(HTML.indexOf('function setCat(c){'), HTML.indexOf('function setGenre(g){'));
  assert.match(sc, /buildMonths\(\);\s*buildMustSee\(\); buildRecent\(\); buildDays\(\);\s*\}/);
  const a = HTML.indexOf('function buildMonths(){'), b = HTML.indexOf('function buildGenres(){');
  const el = { innerHTML: '', querySelectorAll: () => [] };
  let cat = ''; const all = { '2026-12': ['m'], '2027-01': ['m'], '2027-02': ['m'] };
  const ctx = { document: { getElementById: () => el }, MONTHS: Object.keys(all), daysOf: (m) => (cat === 'x' && m === '2026-12' ? [] : all[m]), activeMonth: '2026-12', mLabel: (m) => m, gotoMonth() {} };
  vm.createContext(ctx); vm.runInContext(HTML.slice(a, b), ctx);
  vm.runInContext('buildMonths()', ctx); assert.match(el.innerHTML, /data-m="2026-12"/);
  cat = 'x'; vm.runInContext('buildMonths()', ctx);
  assert.doesNotMatch(el.innerHTML, /data-m="2026-12"/, 'the emptied month pill is gone');
  assert.equal(ctx.activeMonth, '2027-01', 'activeMonth reset to the first remaining month');
  assert.match(el.innerHTML, /evx-mo active" data-m="2027-01"/);
});
