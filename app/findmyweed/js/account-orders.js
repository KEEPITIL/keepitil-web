// "Your orders" on the account page (order ahead, Joe 2026-11-28): the signed-in account's orders (fmw.my_orders) with their status, items and history, and a two-tap Cancel while an order is still
// placed or accepted (fmw.cancel_my_order). The page shows the card only when there is at least one order (an anchor #orders; the cart links here after an order is sent). NOTHING is paid on Find My
// Weed: each order says the customer pays the business at pickup or on delivery. Text and controls only (textContent), the token is only READ from the account page's own session and sent for these
// two calls (no storage, no cookie). DORMANT until site.json "orderAhead" is true (FMW_CONFIG.orderAhead): off, nothing is defined and no request is made.
(function (root) {
  var T = {
    title: 'Your orders', note: 'You pay the business at pickup or on delivery. Find My Weed collects no payment.', loading: 'Loading your orders…', error: 'Could not load your orders.', retry: 'Try again', refresh: 'Refresh',
    pickup: 'Pickup', delivery: 'Delivery', view: 'View business', cancel: 'Cancel order', confirmCancel: 'Confirm cancel', cancelFail: 'Could not cancel this order. Try again.',
    status: { placed: 'Sent. Waiting for the business to confirm.', accepted: 'Accepted by the business.', ready: 'Ready.', completed: 'Done.', cancelled: 'Cancelled.' },
    readyPickup: 'Ready for pickup.', readyDelivery: 'Ready. Delivery is on its way or about to start.', donePickup: 'Picked up.', doneDelivery: 'Delivered.'
  };
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, STATUS = ['placed', 'accepted', 'ready', 'completed', 'cancelled'], LIC = /^[A-Za-z0-9-]{4,24}$/;
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // no license number is ever drawn to the customer (Grok 2026-11-28): license-shaped tokens are removed from every drawn text; the "View business" link still goes to the listing (its address is the listing's own)
  var LICTOK = /\b(?:[A-Z]{1,4}\d{0,2}-\d{7}-LIC|CCL\d{2}-\d{7}|DCC-\d{8})\b/gi;
  function str(v, n) { return String(v == null ? '' : v).replace(LICTOK, '').replace(/\s{2,}/g, ' ').trim().slice(0, n); }
  function clean(rows) {
    return (Array.isArray(rows) ? rows : []).filter(function (o) { return o && typeof o.id === 'string' && UUID.test(o.id) && STATUS.indexOf(o.status) >= 0; }).map(function (o) {
      return { id: o.id, status: o.status, fulfilment: o.fulfilment === 'delivery' ? 'delivery' : 'pickup', business: str(o.business, 120), license: LIC.test(String(o.license || '')) ? String(o.license) : '', note: str(o.note, 300), at: str(o.created_at, 40),
        items: (Array.isArray(o.items) ? o.items : []).slice(0, 30).map(function (i) { var q = Math.floor(Number(i && i.qty)); return { title: str(i && i.title, 120), size: str(i && i.size, 40), price: str(i && i.price, 40), qty: q >= 1 && q <= 20 ? q : 1 }; }) };
    });
  }
  function statusText(o) {
    if (o.status === 'ready') return o.fulfilment === 'delivery' ? T.readyDelivery : T.readyPickup;
    if (o.status === 'completed') return o.fulfilment === 'delivery' ? T.doneDelivery : T.donePickup;
    return T.status[o.status];
  }
  function when(iso) { var d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10); }
  function card(doc, o, onCancel) {
    var li = el(doc, 'li', 'ord'); li.setAttribute('data-id', o.id); li.setAttribute('data-status', o.status);
    var head = el(doc, 'p', 'ord-head'); head.appendChild(el(doc, 'strong', null, o.business || '—')); head.appendChild(el(doc, 'span', 'ord-tag', statusText(o))); li.appendChild(head);
    li.appendChild(el(doc, 'p', 'muted ord-meta', (o.fulfilment === 'delivery' ? T.delivery : T.pickup) + (o.at ? ' · ' + when(o.at) : '')));
    var ul = el(doc, 'ul', 'ord-items'); o.items.forEach(function (i) { ul.appendChild(el(doc, 'li', null, i.qty + ' × ' + i.title + (i.size ? ' (' + i.size + ')' : '') + (i.price ? ' · ' + i.price : ''))); }); li.appendChild(ul);
    if (o.note) li.appendChild(el(doc, 'p', 'ord-note', o.note));
    if (o.license) { var a = el(doc, 'a', 'ord-view', T.view); a.href = 'listing?id=' + encodeURIComponent(o.license.toLowerCase()); li.appendChild(a); }
    if (o.status === 'placed' || o.status === 'accepted') {
      var st = el(doc, 'p', 'muted'); st.setAttribute('role', 'status'); var cb = el(doc, 'button', 'btn ghost', T.cancel); cb.type = 'button'; cb.setAttribute('data-act', 'ord-cancel'); var armed = false;
      cb.addEventListener('click', function () {   // cancelling asks once more: a second tap confirms
        if (!armed) { armed = true; cb.textContent = T.confirmCancel; return; }
        st.textContent = ''; onCancel(o.id).then(function (ok) { if (!ok) { armed = false; cb.textContent = T.cancel; st.textContent = T.cancelFail; } });
      });
      li.appendChild(cb); li.appendChild(st);
    }
    return li;
  }
  function draw(doc, sec, rows, onCancel) {
    var all = clean(rows); while (sec.firstChild) sec.removeChild(sec.firstChild);
    sec.appendChild(el(doc, 'h2', null, T.title)); sec.appendChild(el(doc, 'p', 'muted', T.note));
    var ul = el(doc, 'ul', 'ord-list'); all.forEach(function (o) { ul.appendChild(card(doc, o, onCancel)); }); sec.appendChild(ul); return all.length;
  }
  function mount(doc, box, ctx) {
    var win = (ctx && ctx.win) || root, cfg = win.FMW_CONFIG && win.FMW_CONFIG.authProject;
    if (!win.FMW_CONFIG || win.FMW_CONFIG.orderAhead !== true || (function (r) { var v = (function (c) { try { return !!c && ((typeof c.isNativePlatform === 'function' && c.isNativePlatform() === true) || (typeof c.getPlatform === 'function' && c.getPlatform() !== 'web')); } catch (e) { return false; } })(r.Capacitor); try { Object.defineProperty(r, 'FMW_IN_STORE_APP', { value: v, writable: false, configurable: false }); } catch (e) { /* a non-configurable pre-define blocks the freeze: this module still uses the BRIDGE answer v, never the pre-set value */ } return v; })(win) || !cfg || !cfg.url || !ctx || !ctx.token || typeof win.fetch !== 'function') return null;
    var sec = el(doc, 'section', 'card orders'); sec.setAttribute('data-card', 'orders'); sec.id = 'orders'; sec.hidden = true; box.appendChild(sec);
    function call(name, body) {
      return win.fetch(cfg.url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + ctx.token, 'Content-Profile': 'fmw' }, body: JSON.stringify(body || {}) })
        .then(function (r) { return r && r.ok ? r.json().then(function (j) { return { ok: true, data: j }; }, function () { return { ok: false }; }) : { ok: false }; }, function () { return { ok: false }; });
    }
    function cancel(id) { return call('cancel_my_order', { p_id: id }).then(function (r) { if (r.ok) load(); return r.ok; }); }
    function load() {
      return call('my_orders', {}).then(function (r) {
        if (!r.ok) { return; }   // no card rather than a scary error on every account page
        var n = draw(doc, sec, r.data, cancel); sec.hidden = n === 0;
        if (n > 0) { var rf = el(doc, 'button', 'btn ghost', T.refresh); rf.type = 'button'; rf.setAttribute('data-act', 'ord-refresh'); rf.addEventListener('click', load); sec.appendChild(rf); }
      });
    }
    load(); return sec;
  }
  var api = { clean: clean, draw: draw, mount: mount, T: T };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else if (root.document) root.FMW_ACCOUNT_ORDERS = api;
})(typeof window !== 'undefined' ? window : globalThis);
