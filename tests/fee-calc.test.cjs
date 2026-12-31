'use strict';
// FEE CALCULATOR (KEEPITIL 2.0 T2): the checkout formula, never a loss, and no money figures typed into the calculator's own markup.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { split, mount } = require('../assets/js/kil-fee-calc.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('matches the page\'s worked examples and the checkout fee (once per order)', () => {
  assert.deepEqual(split(1000, 1), { pays: 1100, fee: 100, organizer: 1000, stripe: 62, keepitil: 38 });
  assert.deepEqual(split(5000, 1), { pays: 5300, fee: 300, organizer: 5000, stripe: 184, keepitil: 116 });
  assert.equal(split(5000, 1, true).stripe, 263);
  assert.equal(split(2500, 2).fee, 300);
  const fee = new Function(read('assets/js/event-page.js').match(/function kilServiceFee\(sub\)\{[^\n]*\}/)[0] + '; return kilServiceFee;')();
  for (const [p, n] of [[100, 1], [1230, 3], [9999, 20]]) assert.equal(split(p, n).fee, fee(p * n));
});
test('never a loss: every sellable price and quantity leaves KEEPITIL at zero or more', () => {
  for (let p = 100; p <= 100000; p += 37) for (const n of [1, 2, 7, 20]) for (const intl of [false, true]) assert.ok(split(p, n, intl).keepitil > 0, p + 'x' + n + ' ' + intl);
});
test('what checkout would not sell shows nothing', () => {
  for (const [p, n] of [[99, 1], [0, 1], [NaN, 1], [1000, 0], [1000, 21], [1000, 1.5]]) assert.equal(split(p, n), null, p + 'x' + n);
});
test('the page: hidden until the script runs, and the calculator markup types no money figure', () => {
  const h = read('organizer-fees.html'), block = h.slice(h.indexOf('<section id="fee-calc"'), h.indexOf('</section>', h.indexOf('<section id="fee-calc"')));
  assert.match(block, /<section id="fee-calc"[^>]* hidden>/); assert.doesNotMatch(block, /\$\d|&cent;|¢/);
  assert.match(h, /<script src="\/assets\/js\/kil-fee-calc\.js\?v=h[0-9a-f]{8}"><\/script>/);
});
test('mount fills the split and follows the inputs', () => {
  const { JSDOM } = require('jsdom'), h = read('organizer-fees.html');
  const d = new JSDOM(h.slice(h.indexOf('<section id="fee-calc"'), h.indexOf('</section>', h.indexOf('<section id="fee-calc"')) + 10)).window.document;
  mount(d);
  const t = (id) => d.getElementById(id).textContent;
  assert.equal(d.getElementById('fee-calc').hidden, false); assert.equal(t('fc-pays'), '$21.50'); assert.equal(t('fc-organizer'), '$20.00');
  const q = d.getElementById('fc-qty'); q.value = '2'; q.dispatchEvent(new d.defaultView.Event('input')); assert.equal(t('fc-pays'), '$42.50');
  const p = d.getElementById('fc-price'); p.value = '0.5'; p.dispatchEvent(new d.defaultView.Event('input')); assert.equal(d.getElementById('fc-out').hidden, true);
});
