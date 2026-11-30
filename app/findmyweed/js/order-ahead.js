// ORDER AHEAD / RESERVE FOR PICKUP (Joe 2026-11-28), the customer side: Add to cart on a claimed retail menu that has Accept orders ON, the header cart panel as the real cart, and checkout.
// NO PAYMENT, EVER: nothing is charged or collected by Find My Weed; the customer pays the business at pickup or on delivery, and the cart says so. So there is no total and no card field: a menu
// price is the business's own free-text label, shown as it is. Age at order: the 21+ box is ticked at checkout and the server refuses without it. The server (fmw.place_order) reads titles and
// prices from the business's own rows and decides everything (live business, in-stock items, delivery only for a license that delivers, rate limits); this file draws and sends id + quantity.
// The cart is kept for THIS TAB in sessionStorage under "fmw_cart" (license, item id + quantity, and the item labels for display only: never a name, phone or note), so it survives opening another page and
// the count shows on every page's header cart. Every access is in try/catch; with storage blocked it falls back to memory. It is cleared on a successful order and at sign-out (js/session-store.js). The
// signed-in token is only READ from FMW_SESSION to authorise the one call.
// DORMANT until site.json "orderAhead" is true (FMW_CONFIG.orderAhead): off, nothing here is defined and no Add button is drawn. Text and controls only (textContent), no markup.
(function (root) {
  var COPY = {
    title: 'Your cart', empty: 'Your cart is empty. Open a business page and add items from its menu.', add: 'Add', added: function (n) { return 'In cart (' + n + ')'; },
    from: function (b) { return 'Reserving from ' + b; }, remove: 'Remove', more: 'Add one more', less: 'Remove one',
    pay: 'No payment on Find My Weed: you pay the business at pickup or on delivery.', cartFooter: 'The store confirms your order. Prices and availability may change.', checkout: 'Check out', back: 'Back to cart',
    fulfil: 'How do you want it?', pickup: 'Pickup', delivery: 'Delivery', name: 'Your name', phone: 'Phone number', note: 'Note for the business (optional)',
    age: 'I am 21 or older', place: 'Send order', placing: 'Sending…', needAge: 'Confirm that you are 21 or older to place an order.', needName: 'Enter your name.', needPhone: 'Enter a phone number the business can call.',
    signin: 'Sign in to place your order. Customer accounts are free: create one if you do not have one.', signinLink: 'Sign in', failed: 'Could not place your order. Check your connection and try again.', expired: 'Please sign in again to place your order.',
    browse: 'Browse menus',
    confirmTitle: function (b, del) { return 'Order sent to ' + b + ' for ' + (del ? 'delivery' : 'pickup') + '.'; }, confirmPay: 'No payment on Find My Weed: you pay the business at pickup or on delivery', confirmTrack: 'Track it in Your orders', close: 'Close',
    count: function (n) { return n + (n === 1 ? ' item' : ' items') + ' in your cart'; }
  };
  var MAX_LINES = 30, MAX_QTY = 20, KEY = 'fmw_cart', UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, LIC = /^[A-Za-z0-9-]{4,24}$/;
  // a customer never sees a raw license id: anything license-shaped (or empty) is shown as "this business"
  var LICTOK = /\b(?:[A-Z]{1,4}\d{0,2}-\d{7}-LIC|CCL\d{2}-\d{7}|DCC-\d{8})\b/gi;   // the cart, the banner and every text drawn from a business's data lose any license-shaped token (Grok 2026-11-28)
  function scrub(v) { return String(v == null ? '' : v).replace(LICTOK, '').replace(/\s{2,}/g, ' ').trim(); }
  function shownName(b) { var CP = root.FMW_COPY || (typeof require === 'function' ? require('./copy.js') : null), t = scrub(b); return t && !(CP && CP.licenseShape(t)) ? t : 'this business'; }   // js/copy.js holds the one license-shape test
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var PLAIN = /^[A-Za-z0-9 ,.'’()\-]{1,140}$/;
  function create(win) {
    var doc = win.document, cart = { license: '', business: '', delivery: false, items: [] }, view = 'cart', msg = '', busy = false, subs = [];
    function count() { return cart.items.reduce(function (n, i) { return n + i.qty; }, 0); }
    function find(id) { return cart.items.filter(function (i) { return i.id === id; })[0]; }
    // ---- tab storage (try/catch everywhere; blocked or broken storage just means the cart lives in memory)
    function store() { try { return win.sessionStorage || null; } catch (e) { return null; } }
    function save() {
      var s = store(); if (!s) return;
      try { if (cart.items.length) s.setItem(KEY, JSON.stringify({ v: 1, license: cart.license, business: cart.business, delivery: cart.delivery, items: cart.items })); else s.removeItem(KEY); } catch (e) { /* memory only */ }
    }
    // a stored cart is untrusted: a fixed shape, ids that look like ids, qty 1..20, at most 30 lines, strings capped; anything else is dropped
    function load() {
      var s = store(), o = null; if (!s) return;
      try { o = JSON.parse(s.getItem(KEY)); } catch (e) { return; }
      if (!o || o.v !== 1 || typeof o.license !== 'string' || !LIC.test(o.license) || !Array.isArray(o.items)) return;
      var seen = {}, items = [];
      o.items.slice(0, MAX_LINES).forEach(function (i) { var q = Math.floor(Number(i && i.qty)); if (i && typeof i.id === 'string' && UUID.test(i.id) && !seen[i.id] && q >= 1 && q <= MAX_QTY) { seen[i.id] = 1; items.push({ id: i.id, title: scrub(i.title).slice(0, 120), size: scrub(i.size).slice(0, 40), price: scrub(i.price).slice(0, 40), qty: q }); } });
      if (items.length) cart = { license: o.license, business: String(o.business || o.license).slice(0, 120), delivery: o.delivery === true, items: items };
    }
    function emit() { save(); subs.forEach(function (f) { try { f(); } catch (e) { /* a drawing error never blocks the cart */ } }); render(); }
    function add(info) {
      if (!info || typeof info.id !== 'string' || !info.license) return 0;
      if (cart.license && cart.license !== info.license) cart.items = [];   // one business per cart
      cart.license = info.license; cart.business = shownName(info.business).slice(0, 120); cart.delivery = info.delivery === true;
      var ex = find(info.id);
      if (ex) { if (ex.qty < MAX_QTY) ex.qty++; } else if (cart.items.length < MAX_LINES) cart.items.push({ id: info.id, title: scrub(info.title).slice(0, 120), size: scrub(info.size).slice(0, 40), price: scrub(info.price).slice(0, 40), qty: 1 });
      msg = ''; view = 'cart'; emit(); var n = find(info.id); return n ? n.qty : 0;
    }
    function setQty(id, q) { var i = find(id); if (!i) return; if (q < 1) cart.items = cart.items.filter(function (x) { return x.id !== id; }); else i.qty = Math.min(MAX_QTY, q); if (!cart.items.length) view = 'cart'; emit(); }
    function token() { try { return win.FMW_SESSION && win.FMW_SESSION.token ? win.FMW_SESSION.token() : null; } catch (e) { return null; } }
    function signedIn() { return !!(win.FMW_SESSION && win.FMW_SESSION.signedIn); }
    function place(form) {
      var cfg = win.FMW_CONFIG && win.FMW_CONFIG.authProject, t = token();
      if (!cfg || !t || typeof win.fetch !== 'function') { msg = t ? COPY.failed : COPY.expired; render(); return Promise.resolve(false); }
      busy = true; msg = ''; render();
      var body = { p_license: cart.license, p_items: cart.items.map(function (i) { return { id: i.id, qty: i.qty }; }), p_fulfilment: form.fulfilment, p_name: form.name, p_phone: form.phone, p_note: form.note || null, p_age_ok: true };
      return win.fetch(cfg.url + '/rest/v1/rpc/place_order', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + t, 'Content-Profile': 'fmw' }, body: JSON.stringify(body) })
        .then(function (r) {
          if (r && r.ok) { var biz = cart.business, ful = form.fulfilment; (typeof r.json === 'function' ? r.json() : Promise.resolve(null)).catch(function () { return null; }).then(function (j) { showConfirmation(biz, ful, j && j.id); }); cart = { license: '', business: '', delivery: false, items: [] }; view = 'cart'; msg = ''; busy = false; emit(); return true; }
          return (r && typeof r.json === 'function' ? r.json() : Promise.resolve(null)).catch(function () { return null; }).then(function (j) {
            var m = j && typeof j.message === 'string' ? j.message : '';
            msg = r && (r.status === 401 || r.status === 403) ? COPY.expired : (PLAIN.test(m) && r && r.status < 500 ? m.charAt(0).toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? '' : '.') : COPY.failed);
            busy = false; render(); return false;
          });
        }, function () { msg = COPY.failed; busy = false; render(); return false; });
    }
    load();
    // ---- drawing: the header cart panel (#cart-panel) and the count on its button
    function panel() { return doc && doc.getElementById ? doc.getElementById('cart-panel') : null; }
    function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
    // ORDER CONFIRMATION: after a successful order the icon and the cart go away, so the customer gets a banner that stays until they close it, even across a reload. Only the business name, pickup/delivery and the
    // order id are remembered on this device (key fmw_last_order, no name, phone or note); Close clears it, and so does sign-out (js/session-store.js).
    var LAST = 'fmw_last_order';
    function lstore() { try { return win.localStorage || null; } catch (e) { return null; } }
    function drawConfirmation(business, fulfilment) {
      var body = doc && doc.body; if (!body || !body.appendChild || !doc.createElement) return;
      var old = doc.getElementById ? doc.getElementById('order-confirmation') : null; if (old && old.parentNode) old.parentNode.removeChild(old);
      var b = el(doc, 'div', 'order-confirm'); b.id = 'order-confirmation'; b.setAttribute('role', 'status'); b.setAttribute('data-act', 'order-confirmation');
      b.appendChild(el(doc, 'p', 'order-confirm-h', COPY.confirmTitle(shownName(business), fulfilment === 'delivery')));
      b.appendChild(el(doc, 'p', null, COPY.confirmPay));
      var a = el(doc, 'a', 'btn', COPY.confirmTrack); a.href = 'account.html#orders'; b.appendChild(a);
      var x = el(doc, 'button', 'btn ghost', COPY.close); x.type = 'button'; x.setAttribute('data-act', 'order-confirm-close');
      x.addEventListener('click', function () { try { var l = lstore(); if (l) l.removeItem(LAST); } catch (e) { /* nothing to clear */ } if (b.parentNode) b.parentNode.removeChild(b); }); b.appendChild(x);
      body.appendChild(b);
    }
    function showConfirmation(business, fulfilment, id) {
      try { var l = lstore(); if (l) l.setItem(LAST, JSON.stringify({ b: shownName(business).slice(0, 140), f: fulfilment === 'delivery' ? 'delivery' : 'pickup', id: typeof id === 'string' && UUID.test(id) ? id : '' })); } catch (e) { /* blocked storage: the banner still shows this page */ }
      drawConfirmation(business, fulfilment);
    }
    function restoreConfirmation() {
      try { var l = lstore(), j = l ? JSON.parse(l.getItem(LAST) || 'null') : null; if (j && typeof j.b === 'string' && j.b.length > 0 && j.b.length <= 140) drawConfirmation(j.b, j.f); else if (j && l) l.removeItem(LAST); } catch (e) { /* unreadable: show nothing */ }
    }
    // The header cart icon, its wrapper and the phone Alerts cart tab exist for the visitor only while the cart holds something (Joe: public must work, no empty cart icon). The generated header ships them hidden; this is the only place that reveals them.
    function shown(on) {
      ['cart-btn', 'alerts-tab-cart'].forEach(function (id) {
        var n = doc && doc.getElementById ? doc.getElementById(id) : null; if (!n) return;
        n.hidden = !on; if (on) { if (n.removeAttribute) n.removeAttribute('aria-hidden'); } else if (n.setAttribute) n.setAttribute('aria-hidden', 'true');
        if (id === 'cart-btn' && n.parentNode && n.parentNode.className && /hdr-pop/.test(n.parentNode.className)) n.parentNode.hidden = !on;
      });
      var cp = doc && doc.getElementById ? doc.getElementById('cart-panel') : null;
      if (!on && cp && !(cp.classList && cp.classList.contains && cp.classList.contains('in-alerts'))) cp.hidden = true;   // an emptied cart leaves no open empty panel
    }
    function render() {
      var p = panel(), btn = doc && doc.getElementById ? doc.getElementById('cart-btn') : null; if (!p) return;
      var n = count(); shown(n > 0);
      var old = btn && btn.querySelector ? btn.querySelector('.cart-count') : null; if (old && old.parentNode) old.parentNode.removeChild(old);
      if (btn && n > 0) { var c = el(doc, 'span', 'cart-count', String(n)); c.setAttribute('aria-label', COPY.count(n)); btn.appendChild(c); }
      clear(p); p.appendChild(el(doc, 'p', 'hdr-panel-h', COPY.title));
      if (!cart.items.length) { p.appendChild(el(doc, 'p', null, COPY.empty)); var b = el(doc, 'a', 'btn ghost', COPY.browse); b.href = 'dispensaries/'; p.appendChild(b); return; }
      p.appendChild(el(doc, 'p', 'muted', COPY.from(shownName(cart.business))));
      if (view === 'checkout') return drawCheckout(p);
      var ul = el(doc, 'ul', 'cart-list');
      cart.items.forEach(function (i) {
        var li = el(doc, 'li', 'cart-line'); li.setAttribute('data-id', i.id); li.appendChild(el(doc, 'span', 'cart-name', i.qty + ' × ' + i.title + (i.size ? ' (' + i.size + ')' : '') + (i.price ? ' · ' + i.price : '')));
        var row = el(doc, 'span', 'cart-qty');
        [['−', COPY.less, -1], ['+', COPY.more, 1]].forEach(function (x) { var q = el(doc, 'button', 'btn ghost', x[0]); q.type = 'button'; q.setAttribute('aria-label', x[1] + ': ' + i.title); q.addEventListener('click', function () { setQty(i.id, i.qty + x[2]); }); row.appendChild(q); });
        var rm = el(doc, 'button', 'btn ghost', COPY.remove); rm.type = 'button'; rm.addEventListener('click', function () { setQty(i.id, 0); }); row.appendChild(rm); li.appendChild(row); ul.appendChild(li);
      });
      p.appendChild(ul); p.appendChild(el(doc, 'p', 'muted', COPY.pay)); p.appendChild(el(doc, 'p', 'muted cart-footer', COPY.cartFooter));
      var go = el(doc, 'button', 'btn', COPY.checkout); go.type = 'button'; go.setAttribute('data-act', 'cart-checkout'); go.addEventListener('click', function () { view = 'checkout'; msg = ''; render(); }); p.appendChild(go);
    }
    function field(label, name, type, extra) {
      var w = el(doc, 'label', 'field'), s = el(doc, 'span', null, label), i = el(doc, type === 'textarea' ? 'textarea' : 'input'); if (type !== 'textarea') i.type = type; i.setAttribute('name', name);
      if (extra) Object.keys(extra).forEach(function (k) { i.setAttribute(k, extra[k]); }); w.appendChild(s); w.appendChild(i); return { w: w, i: i };
    }
    var draft = { fulfilment: 'pickup', name: '', phone: '', note: '', age: false };
    function drawCheckout(p) {
      if (!signedIn()) {   // an order is tied to an account so its status can be followed: sign in first (the cart is kept while the page stays open)
        p.appendChild(el(doc, 'p', null, COPY.signin)); var si = el(doc, 'a', 'btn', COPY.signinLink); si.href = 'signup.html?mode=signin'; p.appendChild(si);
        var bk = el(doc, 'button', 'btn ghost', COPY.back); bk.type = 'button'; bk.addEventListener('click', function () { view = 'cart'; render(); }); p.appendChild(bk); return;
      }
      var form = el(doc, 'form', 'cart-form'); form.setAttribute('novalidate', 'novalidate');
      var fs = el(doc, 'fieldset', 'cart-fulfil'), lg = el(doc, 'legend', null, COPY.fulfil); fs.appendChild(lg);
      [['pickup', COPY.pickup]].concat(cart.delivery ? [['delivery', COPY.delivery]] : []).forEach(function (o) {
        var l = el(doc, 'label', 'check'), r = el(doc, 'input'); r.type = 'radio'; r.setAttribute('name', 'fulfilment'); r.value = o[0]; r.checked = draft.fulfilment === o[0]; r.addEventListener('change', function () { draft.fulfilment = o[0]; });
        l.appendChild(r); l.appendChild(el(doc, 'span', null, o[1])); fs.appendChild(l);
      });
      if (!cart.delivery && draft.fulfilment === 'delivery') draft.fulfilment = 'pickup';
      var nm = field(COPY.name, 'name', 'text', { maxlength: '80', autocomplete: 'name' }), ph = field(COPY.phone, 'phone', 'tel', { maxlength: '20', autocomplete: 'tel' }), nt = field(COPY.note, 'note', 'textarea', { maxlength: '300', rows: '3' });
      nm.i.value = draft.name; ph.i.value = draft.phone; nt.i.value = draft.note;
      var aw = el(doc, 'label', 'check'), ai = el(doc, 'input'); ai.type = 'checkbox'; ai.setAttribute('name', 'age'); ai.checked = draft.age; aw.appendChild(ai); aw.appendChild(el(doc, 'span', null, COPY.age));
      var st = el(doc, 'p', 'muted'); st.setAttribute('role', 'status'); st.textContent = msg;
      var sub = el(doc, 'button', 'btn', busy ? COPY.placing : COPY.place); sub.type = 'submit'; if (busy) sub.setAttribute('disabled', 'disabled');
      var bk2 = el(doc, 'button', 'btn ghost', COPY.back); bk2.type = 'button'; bk2.addEventListener('click', function () { view = 'cart'; render(); });
      [fs, nm.w, ph.w, nt.w, aw, el(doc, 'p', 'muted', COPY.pay), st, sub, bk2].forEach(function (n) { form.appendChild(n); });
      form.addEventListener('submit', function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault(); if (busy) return;
        draft.name = String(nm.i.value || '').trim(); draft.phone = String(ph.i.value || '').trim(); draft.note = String(nt.i.value || '').trim(); draft.age = ai.checked === true;
        var digits = draft.phone.replace(/[ ().-]/g, '');
        if (!draft.age) { st.textContent = COPY.needAge; return; }
        if (!draft.name || draft.name.length > 80) { st.textContent = COPY.needName; return; }
        if (!/^\+?[0-9]{7,15}$/.test(digits)) { st.textContent = COPY.needPhone; return; }
        place({ fulfilment: cart.delivery ? draft.fulfilment : 'pickup', name: draft.name, phone: digits, note: draft.note });
      });
      p.appendChild(form);
    }
    restoreConfirmation();   // after the helpers above are defined
    return { add: add, reload: function () { cart = { license: '', business: '', delivery: false, items: [] }; load(); render(); }, setQty: setQty, count: count, items: function () { return cart.items.slice(); }, qtyOf: function (id) { var i = find(id); return i ? i.qty : 0; }, render: render, subscribe: function (f) { subs.push(f); }, place: place, state: function () { return { view: view, license: cart.license, delivery: cart.delivery }; }, COPY: COPY };
  }
  var api = { create: create, COPY: COPY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else if (root.document && root.FMW_CONFIG && root.FMW_CONFIG.orderAhead === true && !(function (r) { var v = (function (c) { try { return !!c && ((typeof c.isNativePlatform === 'function' && c.isNativePlatform() === true) || (typeof c.getPlatform === 'function' && c.getPlatform() !== 'web')); } catch (e) { return false; } })(r.Capacitor); try { Object.defineProperty(r, 'FMW_IN_STORE_APP', { value: v, writable: false, configurable: false }); } catch (e) { /* a non-configurable pre-define blocks the freeze: this module still uses the BRIDGE answer v, never the pre-set value */ } return v; })(root)) {   // never inside the store wrapper
    root.FMW_ORDER = create(root); root.FMW_ORDER.render(); }
})(typeof window !== 'undefined' ? window : globalThis);
