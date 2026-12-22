// Done checklist item 10 (flat brand: no shadows or gradients), live walk 2026-12-05 at 1366:
// the home "Upcoming" carousel arrows carried box-shadow:0 3px 14px. Removed; border and colours unchanged.
// Run: node --test tests/w10-evx-arrow-flat.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const arrowRules = (src) => [...src.matchAll(/#evx \.evx-arrow[^{]*\{([^}]*)\}/g)].map((m) => m[1]);
const flat = (rules) => rules.every((r) => !/box-shadow|gradient/.test(r));

test('home carousel arrows have no shadow or gradient', () => {
  const r = arrowRules(H);
  assert.ok(r.length >= 3, 'found the arrow rules');
  assert.ok(flat(r), r.join(' | '));
  assert.ok(r.some((x) => /border:1px solid rgba\(255,255,255,\.16\)/.test(x)), 'the border that outlines the arrow is kept');
});
test('NEGATIVE CONTROL: the old rule with its shadow is flagged', () => {
  assert.ok(!flat(arrowRules('#evx .evx-arrow{width:34px;box-shadow:0 3px 14px rgba(0,0,0,.5);}')));
});
