// One rule for "is this deal a free offer" (counsel: no free offers shown publicly), shared by the dashboard (biz-deals.js), the classic overlay (listing-overlay.js) and the retail page (retail-page.js).
// The word "free" counts; a negation does not: "No free offers.", "not free", "without free", "free of fees" are not offers.   node --test tests/free-offer.test.js
(function (root) {
  'use strict';
  var NEG = /\b(?:no|not|non|without)[\s-]+free\b|\bfree\s+of\b/ig, FREE = /(^|[^\w-])free\b/i;
  function isFree(text) { return FREE.test(String(text == null ? '' : text).replace(NEG, ' ')); }
  function dealIsFree(d) { return isFree(String((d && d.title) || '') + ' ' + String((d && d.detail) || '')); }
  var api = { isFree: isFree, dealIsFree: dealIsFree };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_FREE = api;
})(typeof window !== 'undefined' ? window : globalThis);
