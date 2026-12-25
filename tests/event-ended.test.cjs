'use strict';
// Live sweep D13 (2026-12-03): /event/trans-siberian-orchestra/ (already over) still offered "Tickets / info on seatgeek.com" and Buy Tickets.
// evEnded() decides; the CTA row shows "This event has ended" instead of Buy Tickets / VIP, and the About block drops the seller link.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');
const JS = fs.readFileSync(path.join(root, 'assets/js/event-page.js'), 'utf8');
function fnSource(src) { const a = src.indexOf('function evEnded('); if (a < 0) return null; const b = src.indexOf('\n  }\n', a); return src.slice(a, b + 4); }
const load = (src) => vm.runInNewContext('(' + fnSource(src).replace(/^function evEnded/, 'function') + ')', { Date });

test('evEnded: over at ends_at; 2 h after the start with no usable end; unknown start never counts as ended', () => {
  const f = load(JS), now = new Date('2026-12-03T21:00:00Z');
  assert.equal(f('2026-12-02T23:00:00Z', null, now), true, 'TSO Dec 2, 3 PM PST: over');
  assert.equal(f('2026-12-03T20:00:00Z', null, now), false, 'started an hour ago, no end: still on');
  assert.equal(f('2026-12-03T18:00:00Z', null, now), true, 'started 3 h ago, no end: over');
  assert.equal(f('2026-12-03T18:00:00Z', '2026-12-04T02:00:00Z', now), false, 'all-nighter with a real end: still on');
  assert.equal(f('2026-12-03T18:00:00Z', '2026-12-03T17:00:00Z', now), true, 'end before start is ignored');
  assert.equal(f(null, null, now), false);
  assert.equal(f('not a date', null, now), false);
  assert.equal(f('2026-12-10T03:00:00Z', null, now), false, 'upcoming');
});

test('the CTA row and the About block use it', () => {
  assert.match(JS, /var _ended = evEnded\(ev\.startsAt, ev\.endsAt\);\n\s*if\(_ended\) c\+='<span class="ev-ended" role="status">This event has ended<\/span>';\n\s*else if\(!purchaseClosed\(ev\.startsAt, ev\.endsAt\) && ev\.ticket && ev\.ticket!=='#'\)\{/);
  assert.match(JS, /if\(!_ended && !ev\.cancelled && ev\.vip && ev\.ticket\)/);
  assert.match(JS, /\(purchaseClosed\(row\.starts_at, row\.ends_at, row\.status\) \? '' : sellerLinkHtml\(row\.source_url, ev\.ticket\)\)/);
  assert.match(fs.readFileSync(path.join(root, 'event.html'), 'utf8'), /\.ev-ended\{/);
});

test('NEGATIVE CONTROL: the page before this change has no ended state', () => {
  const old = JS.replace(/  \/\* ENDED EVENTS[\s\S]*?\n  function evEnded[\s\S]*?\n  }\n/, '');
  assert.equal(fnSource(old), null);
});
