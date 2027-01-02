/* Free ($0) tickets as real orders (kil_claim_free_ticket). Own flag: OFF in production. On for QA on localhost or after opening a page with
   ?freeTickets=1 (?freeTickets=0 turns it off); window.KIL_FLAGS.freeTickets true/false overrides. Paid checkout and RSVP-only events are untouched. */
(function (root) {
  'use strict';
  var KEY = 'kil_free_tickets';
  function enabled() {
    var f = root.KIL_FLAGS && root.KIL_FLAGS.freeTickets; if (f === true || f === false) return f;
    var s = null, q = null;
    try { s = root.localStorage; } catch (e) {}
    try { q = new URLSearchParams(root.location.search).get('freeTickets'); } catch (e) {}
    try { if (q === '1' && s) s.setItem(KEY, '1'); if (q === '0' && s) s.removeItem(KEY); } catch (e) {}
    if (q === '0') return false;
    var on = false; try { on = !!s && s.getItem(KEY) === '1'; } catch (e) {}
    return q === '1' || on || /^(localhost|127\.0\.0\.1)$/.test((root.location && root.location.hostname) || '');
  }
  var FAIL = 'Your ticket was not issued. Please try again.';
  /* one call per tier, in order; stops at the first refusal. Resolves {ok, orders} or {ok:false, error, orders}; never rejects. */
  function claim(sb, o) {
    var orders = [], items = (o && o.items) || [];
    function next(i) {
      if (i >= items.length) return Promise.resolve({ ok: orders.length > 0, orders: orders, error: orders.length ? '' : FAIL });
      return Promise.resolve(sb.rpc('kil_claim_free_ticket', { p_slug: String(o.slug), p_tier_id: Number(items[i].tier_id), p_qty: items[i].quantity, p_uid: o.uid })).then(function (r) {
        var d = r && !r.error && r.data;
        if (!d || d.ok !== true || !d.qr_token) return { ok: false, orders: orders, error: (d && d.message) || FAIL };
        orders.push(d); return next(i + 1);
      });
    }
    return Promise.resolve().then(function () { return next(0); }).catch(function () { return { ok: false, orders: orders, error: FAIL }; });
  }
  /* the card above the event: order number(s) and the way to the QR */
  function confirmation(doc, slug, orders) {
    var d = doc.createElement('div'); d.id = 'ev-free-done'; d.className = 'ann'; d.setAttribute('role', 'status');
    var t = doc.createElement('div'); t.className = 't'; t.textContent = orders.every(function (x) { return x.already; }) ? 'You already have your ticket' : 'Your ticket is confirmed';
    var b = doc.createElement('div'); b.className = 'b';
    b.textContent = 'Order ' + orders.map(function (x) { return '#' + x.order_id; }).join(', ') + ' · ' + orders.reduce(function (n, x) { return n + x.qty; }, 0) + ' × free. ';
    var a = doc.createElement('a'); a.href = '/tickets?e=' + encodeURIComponent(slug); a.textContent = 'View your ticket and QR code';
    b.appendChild(a); d.appendChild(t); d.appendChild(b); return d;
  }
  /* an all-free event sells a ticket instead of the one-tap RSVP */
  function hideRsvp(doc) {
    var h = doc.getElementById('ev-rsvp'); if (!h) return;
    h.setAttribute('data-tickets', '1');
    if (!doc.getElementById('kil-free-css')) { var s = doc.createElement('style'); s.id = 'kil-free-css'; s.textContent = '#ev-rsvp[data-tickets]{display:none!important}'; doc.head.appendChild(s); }
  }
  var api = { enabled: enabled, claim: claim, confirmation: confirmation, hideRsvp: hideRsvp, FAIL: FAIL };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.KilFreeTicket = api;
})(typeof window !== 'undefined' ? window : this);
