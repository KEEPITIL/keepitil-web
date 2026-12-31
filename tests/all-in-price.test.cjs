'use strict';
// ALL-IN PRICE (KEEPITIL 2.0 T1): what a paid tier shows is what one ticket costs with the service fee, and the order total is the checkout total.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const js = fs.readFileSync(path.join(__dirname, '..', 'assets/js/event-page.js'), 'utf8');
const pick = (re) => js.match(re)[0];
const make = (flags) => new Function('window', [pick(/function kilServiceFee\(sub\)\{[^\n]*\}/), pick(/var ALL_IN=[^\n]*;/), pick(/function kilAllIn\(c\)\{[^\n]*\}/), 'return kilAllIn;'].join('\n'))({ KIL_FLAGS: flags });

test('one ticket: price plus 5% + $0.50; free and bad values stay 0', () => {
  const f = make({});
  assert.equal(f(2000), 2150); assert.equal(f(500), 575); assert.equal(f(10000), 10550);
  assert.equal(f(0), 0); assert.equal(f(-5), 0); assert.equal(f(undefined), 0);
});
test('an order total carries the fee once, so it is never more than tickets times the shown price', () => {
  const f = make({}); assert.equal(f(2 * 2000), 4250); assert.ok(f(2 * 2000) <= 2 * f(2000));
});
test('kill switch: allInPrice=false shows the ticket price again', () => { assert.equal(make({ allInPrice: false })(2000), 2000); });
test('the tier row, the footer total and the JSON-LD offer all use it', () => {
  assert.match(js, /o\.price=\(kilAllIn\(t\.price_cents\)\/100\)/);
  assert.match(js, /\(kilAllIn\(unit\)\/100\)/);
  assert.match(js, /\$\('tf-sub'\)\.textContent=count>0\?money\(kilAllIn\(sub\)\):''/);
});
