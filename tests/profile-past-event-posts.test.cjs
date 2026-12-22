// Live walk KIL-W02 (2026-12-07): /profile?slug=tuitea (390 and 1280) showed event posts for Aug 8 / 15 / 22 with live "Get Tickets" buttons.
// An event post whose event is over now says "Past" and shows "This event has ended" instead of a ticket button. The card still opens the event page.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'pages', 'profile-main.js'), 'utf8');
const grab = (src, name) => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name); let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); };
function load(src = SRC) {
  const ctx = { esc: (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'), KH: (u) => u, encodeURIComponent, Date, isNaN, String };
  vm.runInNewContext(grab(src, 'evPostPast') + '\n' + grab(src, 'eventCardHtml'), ctx); return ctx;
}
const NOW = new Date('2026-12-07T09:00:00Z');   // fixed clock for the rule itself
const { evPostPast, eventCardHtml } = load();

test('the rule: end time if given, else start + 2 h; a date-only value is over 36 h after its midnight UTC', () => {
  assert.equal(evPostPast({ date: '2026-08-08T03:00:00Z' }, NOW), true, 'Aug 8, the walk case');
  assert.equal(evPostPast({ date: '2026-12-31T05:00:00Z' }, NOW), false, 'upcoming');
  assert.equal(evPostPast({ date: '2026-12-07T07:30:00Z' }, NOW), false, 'started 90 min ago, no end: still on (2 h default)');
  assert.equal(evPostPast({ date: '2026-12-07T05:00:00Z', ends_at: '2026-12-07T11:00:00Z' }, NOW), false, 'running until its end time');
  assert.equal(evPostPast({ date: '2026-12-07T05:00:00Z', ends_at: '2026-12-07T08:00:00Z' }, NOW), true, 'its end time has passed');
  assert.equal(evPostPast({ date: '2026-12-07' }, NOW), false, 'a date-only event is not past during its own day');
  assert.equal(evPostPast({ date: '2026-12-05' }, NOW), true);
  for (const e of [{}, { date: '' }, { date: 'soon' }, null]) assert.equal(evPostPast(e, NOW), false, JSON.stringify(e));
});

test('a past event post: "Past" on its date line, "This event has ended", and no ticket button (KEEPITIL and external)', () => {
  for (const ext of [false, true]) {
    const h = eventCardHtml({ title: 'Aug Night', slug: 'aug-night', date: '2026-08-08T03:00:00Z', venue: 'Club', is_external: ext, ticket_url: ext ? 'https://tix.example/x' : '' }, 'p1');
    assert.match(h, /class="pf-card fbcard evpost ev-past"/); assert.match(h, /<b style="color:#fff">Past<\/b> · /); assert.match(h, /This event has ended/);
    assert.doesNotMatch(h, /Get Tickets/); assert.equal((h.match(/<a href=/g) || []).length, 1, 'only the card link to the event page is left');
  }
});

test('an upcoming event post keeps its Get Tickets button and no Past mark', () => {
  const h = eventCardHtml({ title: 'NYE', slug: 'nye', date: '2030-12-31T05:00:00Z' }, 'p2');
  assert.match(h, /🎟 Get Tickets<\/a>/); assert.doesNotMatch(h, /Past|has ended|ev-past/);
});

test('NEGATIVE CONTROL: with the rule switched off, the walk\'s Aug 8 post shows a live Get Tickets button again', () => {
  const off = SRC.replace(/function evPostPast\(e,now\)\{/, 'function evPostPast(e,now){ return false;');
  assert.notEqual(off, SRC);
  const h = load(off).eventCardHtml({ title: 'Aug Night', slug: 'aug-night', date: '2026-08-08T03:00:00Z' }, 'p1');
  assert.match(h, /Get Tickets/);
});
