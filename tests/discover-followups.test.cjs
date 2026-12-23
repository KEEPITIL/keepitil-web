'use strict';
// Echo retest of #706 (via KODE 12-22): month keys must follow every filter change; Clear never yields zero; a render exception shows the retry state.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const KF = require('../assets/js/kil-ev-filters.js');
const ev = (date, state, ecat) => ({ date, state, ecat: ecat || 'music', gcat: '' });
const TODAY = '2026-12-22';

function boot() {
  const a = HTML.indexOf('var selState=null, selCounty={}, selCity={};'), b = HTML.indexOf('function slugify(e)');
  const c = HTML.indexOf('function setCat(c){'), d = HTML.indexOf('/* close the desktop category dropdown');
  assert.ok(a > 0 && b > a && c > 0 && d > c);
  const EVENTS = [ev('2027-01-05', 'NY', 'music'), ev('2027-03-05', 'NY', 'music'), ev('2027-02-09', 'CA', 'food'), ev('2027-04-02', 'TX', 'sports')];
  const seen = { months: null };
  const noop = () => {};
  const ctx = { EVENTS, window: { KilEvFilters: KF, KIL_TODAY: TODAY }, activeCat: 'music', activeGenre: '', activeMonth: '', MONTHS: [], document: { getElementById: () => null, querySelectorAll: () => [] },
    sessionStorage: { getItem: () => null, setItem() {} }, isDeskFilters: () => true, buildGenres: noop, buildSubGenres: noop, buildMustSee: noop, buildRecent: noop, buildDays: noop, buildExtras: noop, fsRefreshSummary: noop,
    buildMonths: () => { seen.months = ctx.MONTHS.slice(); } };
  ctx.window.sessionStorage = ctx.sessionStorage; vm.createContext(ctx);
  vm.runInContext(HTML.slice(a, b) + '\n' + HTML.slice(c, d), ctx);
  return { ctx, run: (code) => vm.runInContext(code, ctx), seen };
}

test('default widening, then category ALL, then a category in a previously absent month: the month list is always the full one', () => {
  const t = boot();
  t.run("selState='CA'; activeCat='music'; settleDefaultView();");
  assert.equal(t.run('selState'), null, 'CA music is empty: widened');
  t.run("setCat('')");   // ALL
  assert.deepEqual(t.run('JSON.stringify(MONTHS)'), JSON.stringify(['2027-01', '2027-02', '2027-03', '2027-04']), 'every month with any event');
  t.run("setCat('food')");
  assert.deepEqual(t.run('JSON.stringify(MONTHS)'), JSON.stringify(['2027-01', '2027-02', '2027-03', '2027-04']));
  assert.equal(t.run('EVENTS.filter(inGenre).length'), 1);
  t.run("setGenre('')"); assert.equal(t.run('MONTHS.length'), 4);
});
test('Clear = showAllEvents: area, category, genre and extras reset and events exist', () => {
  const t = boot();
  t.run("selState='TX'; selWhen='today'; activeCat='music'; showAllEvents();");
  assert.equal(t.run('EVENTS.filter(inGenre).length'), 4);
  assert.equal(t.run("[selState, selWhen, activeCat, activeGenre].join('|')"), '|||');
  assert.match(HTML, /evx-fclear'\)\.onclick=function\(\)\{ showAllEvents\(\); fsBuild\(\);/);
});
test('boot2 no longer swallows: a render exception shows the failed state with Try again', () => {
  assert.match(HTML, /function boot2\(\)\{try\{boot\(\); return true;\}catch\(e\)\{ try\{ if\(window\.console\) console\.error\('Discover render failed',e\); evxState\('failed'/);
  assert.match(HTML, /class="evx-state-retry" id="evx-state-retry">Try again/);
});

test('a throwing boot leaves the failed state (Events couldn\'t load / Try again) on screen: ok/empty are not painted over it', () => {
  const src = HTML.slice(HTML.indexOf('function boot2()'), HTML.indexOf('\n', HTML.indexOf('function boot2()')));
  const run = (throws) => {
    const calls = []; const ctx = { boot: () => { if (throws) throw new Error('x'); }, evxState: (s) => calls.push(s), window: { console: { error() {} } } };
    vm.createContext(ctx); vm.runInContext(src + '\nvar r=boot2();', ctx); return { r: ctx.r, calls };
  };
  assert.deepEqual(JSON.parse(JSON.stringify(run(true))), { r: false, calls: ['failed'] });
  assert.deepEqual(JSON.parse(JSON.stringify(run(false))), { r: true, calls: [] });
  assert.match(HTML, /if\(boot2\(\)\) evxState\('ok'\);/); assert.match(HTML, /if\(boot2\(\)\) evxState\('empty'\);/);
  assert.match(HTML, /<span class="evx-state-t">Events couldn’t load\.<\/span>/);
  assert.match(HTML, /id="evx-state-retry">Try again/);
});
