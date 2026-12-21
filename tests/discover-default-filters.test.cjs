'use strict';
// Joe 12-20 via KODE: Discover lands on California and offers date range, price and venue filters (state/city already live in the Area sheet).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const KF = require('../assets/js/kil-ev-filters.js');

function boot(events, extra) {
  const a = HTML.indexOf('var selState=null, selCounty={}, selCity={};'), b = HTML.indexOf('function slugify(e)');
  assert.ok(a > 0 && b > a, 'found the filter block');
  const store = {};
  const ctx = Object.assign({
    EVENTS: events, window: { KilEvFilters: KF }, activeCat: 'music', activeGenre: '',
    sessionStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    document: { getElementById: () => null },
  }, extra || {});
  ctx.window.sessionStorage = ctx.sessionStorage;
  vm.createContext(ctx); vm.runInContext(HTML.slice(a, b), ctx);
  return { ctx, store, run: (code) => vm.runInContext(code, ctx) };
}
const EV = [
  { date: '2026-12-26', ecat: 'music', gcat: 'house', state: 'CA', city: 'Los Angeles', venue: 'A', price: 'FREE' },
  { date: '2027-01-02', ecat: 'music', gcat: 'house', state: 'CA', city: 'San Diego', venue: 'B', price: '$30' },
  { date: '2026-12-27', ecat: 'music', gcat: 'house', state: 'NY', city: 'New York', venue: 'C', price: 'Tickets' },
];

test('first visit: the area becomes California (first paint is the CA calendar); the NY event is out', () => {
  const t = boot(EV);
  t.run('applyDefaultArea()');
  assert.equal(t.run('selState'), 'CA');
  assert.equal(t.run('inGenre(EVENTS[0])'), true);
  assert.equal(t.run('inGenre(EVENTS[2])'), false);
  assert.equal(t.run('locLabel()'), 'CA');
});
test('a visitor who already picked an area (any area, including All) keeps it: the default is not re-applied', () => {
  const t = boot(EV); t.store.kil_area_pick = '1';
  t.run('applyDefaultArea()'); assert.equal(t.run('selState'), null);
});
test('no California events -> no default (all areas), never an empty first screen; a visitor region replaces CA', () => {
  const t = boot([EV[2]]); t.run('applyDefaultArea()'); assert.equal(t.run('selState'), null);
  const u = boot(EV, { window: { KilEvFilters: KF, KIL_REGION: { state: 'NY' } } }); u.run('applyDefaultArea()'); assert.equal(u.run('selState'), 'NY');
});
test('date, price and venue narrow the same inGenre predicate the months/days/must-see all use', () => {
  const t = boot(EV);
  t.run("selWhen='weekend'"); t.ctx.window.KilEvFilters = Object.assign({}, KF, { inRange: (d, k) => (k ? d === '2026-12-26' : true) });
  assert.equal(t.run('inGenre(EVENTS[0])'), true); assert.equal(t.run('inGenre(EVENTS[1])'), false);
  t.run("selWhen=''; selPrice='free'"); assert.equal(t.run('inGenre(EVENTS[0])'), true); assert.equal(t.run('inGenre(EVENTS[1])'), false); assert.equal(t.run('inGenre(EVENTS[2])'), false);
  t.run("selPrice=''; selVenue='B'"); assert.equal(t.run('inGenre(EVENTS[1])'), true); assert.equal(t.run('inGenre(EVENTS[0])'), false);
});
test('the Free/Paid control is offered only when some event carries a price (prod events have no price columns yet)', () => {
  assert.equal(boot([EV[2]]).run('priceKnown()'), false);
  assert.equal(boot(EV).run('priceKnown()'), true);
});
test('venue list = venues that still have events under the other filters', () => {
  const t = boot(EV); t.run("selState='CA'");
  assert.deepEqual(JSON.parse(t.run('JSON.stringify(venueScope().map(function(e){return e.venue}))')), ['A', 'B']);
});
test('wiring: default applied before the first render, choosing an area is remembered, helper script is loaded and stamped, phone hides the desktop row', () => {
  assert.match(HTML, /EVENTS\.sort\([^\n]*\n\s*_priceKnown=null; applyDefaultArea\(\);/);
  assert.match(HTML, /var k=b\.dataset\.k, v=b\.dataset\.v;\n\s*markAreaPicked\(\);/);
  assert.match(HTML, /<script src="\/assets\/js\/kil-ev-filters\.js\?v=h[0-9a-f]{8}"><\/script>/);
  assert.match(HTML, /id="evx-xrow"/);
});
