/* FEE CALCULATOR (KEEPITIL 2.0 T2) on /organizer-fees. Same formula as checkout: the buyer pays 5% + 50 cents once per order; the organizer receives the full ticket price.
   Stripe's share (2.9% + 30c on the full amount charged, +1.5% on international cards) comes out of that fee. All money is worked in cents. Kill switch: window.KIL_FLAGS.feeCalc=false. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.KilFeeCalc = api; if (!(root.KIL_FLAGS && root.KIL_FLAGS.feeCalc === false)) api.mount(root.document); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /* one ticket price in cents and a ticket count in, the split out; null when checkout would not sell it (under 100 cents, or not 1 to 20 tickets) */
  function split(priceCents, qty, international) {
    var p = Math.round(Number(priceCents)), n = Number(qty);
    if (!(p >= 100 && p <= 1000000) || !(n >= 1 && n <= 20) || n !== Math.floor(n)) return null;
    var tickets = p * n, fee = Math.round(tickets * 500 / 10000) + 50, pays = tickets + fee;
    var stripe = Math.round(pays * (international ? 440 : 290) / 10000) + 30;
    return { pays: pays, fee: fee, organizer: tickets, stripe: stripe, keepitil: fee - stripe };
  }
  function money(c) { return '$' + (c / 100).toFixed(2); }
  function mount(doc) {
    var box = doc && doc.getElementById('fee-calc'); if (!box) return;
    var price = doc.getElementById('fc-price'), qty = doc.getElementById('fc-qty'), intl = doc.getElementById('fc-intl'), out = doc.getElementById('fc-out'), none = doc.getElementById('fc-none');
    function draw() {
      var r = split(Number(price.value) * 100, qty.value, intl.checked);
      out.hidden = !r; none.hidden = !!r; if (!r) return;
      ['pays', 'fee', 'organizer', 'stripe', 'keepitil'].forEach(function (k) { doc.getElementById('fc-' + k).textContent = money(r[k]); });
    }
    [price, qty, intl].forEach(function (el) { el.addEventListener('input', draw); el.addEventListener('change', draw); });
    box.hidden = false; draw();
  }
  return { split: split, mount: mount };
});
