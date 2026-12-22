'use strict';
// FINAL-SETUP section 5: the services menu with prices and a written scope on every item. Display + email request only: no new payment links (those are Joseph's).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const h = fs.readFileSync(path.join(__dirname, '..', 'services/index.html'), 'utf8');
const menu = h.slice(h.indexOf('id="menu-offers"'), h.indexOf('id="current-packages"'));
test('menu has exactly the 13 doc items at the doc prices', () => {
  const rows = [...menu.matchAll(/<h2>([^<]+)<\/h2>\s*<p class="price">([^<]+)<\/p>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows, [['Listing setup', '$10'], ['Event flyer', '$15'], ['Graphic design', '$15'], ['Promotional article', '$25'], ['Promotional video', '$35'], ['Artist press kit', '$49'], ['Logo design', '$49'], ['Event marketing package', '$99'], ['Brand marketing package', '$99'], ['Merchandise setup', '$99'], ['Website development', '$199'], ['Social media management', '$199/mo'], ['Event coordination', 'Custom quote']]);
});
test('every menu item carries a written scope and an email request, never a payment link', () => {
  const cards = menu.split('<article').slice(1);
  assert.equal(cards.length, 13);
  for (const c of cards) { assert.match(c, /<b>Scope\. <\/b>[^<]{15,}/); assert.match(c, /href="mailto:info@keepitil\.com\?subject=Service%20request%3A%20/); assert.ok(!/buy\.stripe\.com/.test(c)); }
  assert.match(menu, /3 posts a week on 2 platforms/);
});
test('the existing checkout cards are untouched below the menu and no cannabis wording', () => {
  assert.ok(h.includes('data-offer="social-media-management-standard"') && h.includes('buy.stripe.com/aFa4gz4WhfeadAV1pz14405'));
  assert.ok(!/cannabis|weed/i.test(h));
});
