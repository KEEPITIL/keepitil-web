'use strict';
// Home (index.html) defect fixes, 2026-12-19 (Duet audit): the day rails drew every event (1,291 .evx-flyer cards, 1,213 placeholders) and the radio bar shipped srcless <img class="kr-tkart">.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const RADIO = fs.readFileSync(path.join(ROOT, 'assets/js/keepitil-radio.js'), 'utf8');

function load() {
  const a = HTML.indexOf('/* lead = KEEPITIL events'), b = HTML.indexOf('function buildDays(){');
  const rotation = HTML.indexOf('var SPON_N=0'), rot2 = HTML.indexOf('\n', HTML.indexOf('var RAIL_CAP=24'));
  assert.ok(a > 0 && b > a && rotation > 0 && rot2 > rotation);
  const code = HTML.slice(a, b) + '\n' + HTML.slice(rotation, rot2);
  const ctx = {
    h: (s) => String(s == null ? '' : s), DOW: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], MON3: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
    parts: (d) => { const [y, m, day] = d.split('-').map(Number); return { y, m, day }; },
    flyer: (e) => '<div class="evx-flyer" data-slug="' + e.slug + '"></div>', window: {},
  };
  vm.createContext(ctx); vm.runInContext(code + '\nthis.dayRow=dayRow;this.RAIL_CAP=RAIL_CAP;this.dayExpanded=dayExpanded;', ctx);
  return ctx;
}
const mk = (n, extra) => Array.from({ length: n }, (_, i) => Object.assign({ slug: 'e' + i, title: 't' + i }, extra || {}));
const count = (h, re) => (h.match(re) || []).length;

test('a day with 342 events draws 24 cards plus one "See all 342" button', () => {
  const c = load();
  const html = c.dayRow({ date: '2027-01-05', events: mk(342, { api: true }) }, '2027-01', 0);
  assert.equal(c.RAIL_CAP, 24);
  assert.equal(count(html, /class="evx-flyer"/g), 24);
  assert.match(html, /<button type="button" class="evx-seeall" data-day="2027-01-05" aria-expanded="false">See all 342<\/button>/);
  assert.match(html, /342 events/, 'the day count still tells the truth');
});

test('KEEPITIL / organizer events lead; API filler only fills what is left of the cap', () => {
  const c = load();
  const evs = mk(100, { api: true }).concat([{ slug: 'own1', keepitil: true }, { slug: 'oth1' }]);
  const html = c.dayRow({ date: '2027-01-06', events: evs }, '2027-01', 1);
  assert.ok(html.indexOf('data-slug="own1"') < html.indexOf('data-slug="oth1"') && html.indexOf('data-slug="oth1"') < html.indexOf('data-slug="e0"'));
  assert.equal(count(html, /class="evx-flyer"/g), 24);
});

test('a day at or under the cap has no See-all button; expanding a day draws all of it', () => {
  const c = load();
  const small = c.dayRow({ date: '2027-01-07', events: mk(24) }, '2027-01', 2);
  assert.equal(count(small, /class="evx-flyer"/g), 24); assert.doesNotMatch(small, /evx-seeall/);
  c.dayExpanded['2027-01-08'] = true;
  const open = c.dayRow({ date: '2027-01-08', events: mk(60) }, '2027-01', 3);
  assert.equal(count(open, /class="evx-flyer"/g), 60);
  assert.match(open, /aria-expanded="true">Show fewer<\/button>/);
});

test('the See-all button is wired (toggles that day and redraws) and styled', () => {
  assert.match(HTML, /querySelectorAll\('\.evx-seeall'\)[\s\S]{0,200}dayExpanded\[d\]=!dayExpanded\[d\];buildDays\(\)/);
  assert.match(HTML, /#evx \.evx-seeall\{/);
});

test('radio bar: srcless .kr-tkart images are never displayed (no broken-image icon)', () => {
  assert.match(RADIO, /\.kr-tkart:not\(\[src\]\)\{display:none!important;\}/);
  assert.ok(RADIO.indexOf('.kr-tkart:not([src])') < RADIO.indexOf("'.kr-tkart{flex:0 0 auto;"), 'the hide rule sits with the base rule');
  assert.equal(count(RADIO, /<img class="kr-tkart"[^>]*\ssrc=/g), 0, 'markup carries no src; it is set when a track is known');
});
