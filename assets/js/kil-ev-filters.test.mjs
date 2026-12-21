import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const F = createRequire(import.meta.url)('./kil-ev-filters.js');
const D = (y, m, d) => new Date(y, m - 1, d);   // local date

test('weekend: Mon-Thu -> the coming Fri..Sun; Fri/Sat -> today..Sunday; Sunday -> today only', () => {
  assert.deepEqual(F.range('weekend', D(2026, 12, 21)), ['2026-12-25', '2026-12-27']);   // Mon
  assert.deepEqual(F.range('weekend', D(2026, 12, 24)), ['2026-12-25', '2026-12-27']);   // Thu
  assert.deepEqual(F.range('weekend', D(2026, 12, 25)), ['2026-12-25', '2026-12-27']);   // Fri
  assert.deepEqual(F.range('weekend', D(2026, 12, 26)), ['2026-12-26', '2026-12-27']);   // Sat
  assert.deepEqual(F.range('weekend', D(2026, 12, 27)), ['2026-12-27', '2026-12-27']);   // Sun
});
test('today / week / month windows, including a month end and a year turn', () => {
  assert.deepEqual(F.range('today', D(2026, 12, 21)), ['2026-12-21', '2026-12-21']);
  assert.deepEqual(F.range('week', D(2026, 12, 29)), ['2026-12-29', '2027-01-04']);
  assert.deepEqual(F.range('month', D(2026, 12, 21)), ['2026-12-21', '2026-12-31']);
  assert.deepEqual(F.range('month', D(2027, 2, 3)), ['2027-02-03', '2027-02-28']);
  assert.equal(F.range('', D(2026, 12, 21)), null);
  assert.equal(F.range('nonsense', D(2026, 12, 21)), null);
});
test('inRange keeps everything when no key, and compares the event date (time part ignored)', () => {
  assert.equal(F.inRange('2026-01-01', '', D(2026, 12, 21)), true);
  assert.equal(F.inRange('2026-12-26T21:00:00', 'weekend', D(2026, 12, 21)), true);    // Sat 26 is inside the coming Fri 25..Sun 27
  assert.equal(F.inRange('2026-12-26', 'weekend', D(2026, 12, 21)), true);
  assert.equal(F.inRange('2026-12-28', 'weekend', D(2026, 12, 21)), false);
  assert.equal(F.inRange('', 'today', D(2026, 12, 21)), false);
});
test('price: FREE is free, a dollar amount is paid, "Tickets"/blank say nothing so neither filter claims them', () => {
  assert.equal(F.priceKind('FREE'), 'free');
  assert.equal(F.priceKind('$25'), 'paid');
  assert.equal(F.priceKind('From $15'), 'paid');
  assert.equal(F.priceKind('$0'), '');
  assert.equal(F.priceKind('Tickets'), '');
  assert.equal(F.priceKind(''), '');
  assert.equal(F.priceOk('Tickets', 'free'), false);
  assert.equal(F.priceOk('Tickets', 'paid'), false);
  assert.equal(F.priceOk('Tickets', ''), true);
  assert.equal(F.priceOk('FREE', 'free'), true);
});
test('venue picker: exact match, most events first, ties alphabetical, capped; blank venues skipped', () => {
  const ev = [{ venue: 'B' }, { venue: 'A' }, { venue: 'B' }, { venue: '' }, {}, { venue: 'C' }, { venue: 'A' }, { venue: 'B' }];
  assert.deepEqual(F.venues(ev), [{ v: 'B', n: 3 }, { v: 'A', n: 2 }, { v: 'C', n: 1 }]);
  assert.equal(F.venues(ev, 2).length, 2);
  assert.equal(F.venueOk('A', 'A'), true); assert.equal(F.venueOk('A', 'B'), false); assert.equal(F.venueOk('x', ''), true);
});
test('default area: California when it has events, a visitor region when set, "all" when that area has nothing', () => {
  const ev = [{ state: 'CA' }, { state: 'NY' }];
  assert.equal(F.defaultState(ev), 'CA');
  assert.equal(F.defaultState(ev, { state: 'ny' }), 'NY');
  assert.equal(F.defaultState(ev, { state: 'TX' }), '');
  assert.equal(F.defaultState(ev, { state: '' }), '');
  assert.equal(F.defaultState([{ state: 'NY' }]), '');
});
