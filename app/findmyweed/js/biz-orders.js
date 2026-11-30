// Dashboard "Orders" tab (order ahead / reserve for pickup): the orders customers placed from this business's menu (fmw.order_list), the Accept orders switch (fmw.set_accept_orders) and the moves
// accept -> ready -> picked up, or cancel (fmw.order_move). The server decides who may read (owner / manager / editor), who may flip the switch (owner / manager) and which move is legal; this file draws the
// answer. NOTHING is paid on Find My Weed: the customer pays the business at pickup or on delivery, so there is no payment, price total or card anywhere. Text and controls only (textContent), no markup,
// no network of its own. Registers in window.FMW_DASHBOARD_TABS behind site.json "bizOrders" (off until the W17 SQL is applied: without it every owner would see a load error).
(function (root) {
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, STATUS = ['placed', 'accepted', 'ready', 'completed', 'cancelled'];
  var PHONE = /^\+?[0-9]{7,15}$/;
  function str(v, n) { return String(v == null ? '' : v).slice(0, n); }
  // the answer is untrusted JSON: a fixed shape, strings as strings, ids that look like ids, a status from the list, qty 1..20
  function clean(rows) {
    return (Array.isArray(rows) ? rows : []).filter(function (o) { return o && typeof o.id === 'string' && UUID.test(o.id) && STATUS.indexOf(o.status) >= 0; }).map(function (o) {
      return { id: o.id, status: o.status, fulfilment: o.fulfilment === 'delivery' ? 'delivery' : 'pickup', name: str(o.customer_name, 80), phone: PHONE.test(String(o.customer_phone || '')) ? String(o.customer_phone) : '', note: str(o.note, 300), at: str(o.created_at, 40),
        items: (Array.isArray(o.items) ? o.items : []).slice(0, 30).map(function (i) { var q = Math.floor(Number(i && i.qty)); return { title: str(i && i.title, 120), size: str(i && i.size, 40), price: str(i && i.price, 40), qty: q >= 1 && q <= 20 ? q : 1 }; }) };
    });
  }
  function when(iso) { var d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; }
  var NEXT = { placed: [['accepted', 'accept']], accepted: [['ready', 'ready']], ready: [['completed', 'done']] };
  function card(doc, copy, o, canMove, onMove) {
    var li = el(doc, 'li', 'ord'); li.setAttribute('data-id', o.id); li.setAttribute('data-status', o.status);
    var head = el(doc, 'p', 'ord-head'); head.appendChild(el(doc, 'strong', null, o.name || '—')); head.appendChild(el(doc, 'span', 'ord-tag', copy.status[o.status])); li.appendChild(head);
    var meta = el(doc, 'p', 'muted ord-meta', (o.fulfilment === 'delivery' ? copy.delivery : copy.pickup) + (o.at ? ' · ' + when(o.at) : '')); li.appendChild(meta);
    if (o.phone) { var a = el(doc, 'a', 'ord-call', copy.call + ' ' + o.phone); a.href = 'tel:' + o.phone; li.appendChild(a); }
    var ul = el(doc, 'ul', 'ord-items'); o.items.forEach(function (i) { ul.appendChild(el(doc, 'li', null, i.qty + ' × ' + i.title + (i.size ? ' (' + i.size + ')' : '') + (i.price ? ' · ' + i.price : ''))); }); li.appendChild(ul);
    if (o.note) li.appendChild(el(doc, 'p', 'ord-note', o.note));
    li.appendChild(el(doc, 'p', 'muted', copy.payNote));
    if (canMove && NEXT[o.status]) {
      var row = el(doc, 'div', 'ord-actions'), st = el(doc, 'p', 'muted'); st.setAttribute('role', 'status');
      NEXT[o.status].forEach(function (m) {
        var label = m[1] === 'done' && o.fulfilment === 'delivery' ? copy.doneDelivery : copy[m[1]], b = el(doc, 'button', 'btn', label); b.type = 'button'; b.setAttribute('data-move', m[0]);
        b.addEventListener('click', function () { st.textContent = ''; onMove(o.id, m[0]).then(function (ok) { if (!ok) st.textContent = copy.moveFail; }); }); row.appendChild(b);
      });
      var cb = el(doc, 'button', 'btn ghost', copy.cancel); cb.type = 'button'; cb.setAttribute('data-move', 'cancelled'); var armed = false;
      cb.addEventListener('click', function () {   // cancelling asks once more: a second tap confirms
        if (!armed) { armed = true; cb.textContent = copy.confirmCancel; return; }
        st.textContent = ''; onMove(o.id, 'cancelled').then(function (ok) { if (!ok) { armed = false; cb.textContent = copy.cancel; st.textContent = copy.moveFail; } });
      });
      row.appendChild(cb); li.appendChild(row); li.appendChild(st);
    }
    return li;
  }
  var FILTERS = [['new', ['placed']], ['open', ['accepted', 'ready']], ['done', ['completed', 'cancelled']], ['all', STATUS]];
  function draw(doc, box, copy, rows, state, canMove, onMove) {
    box.textContent = '';
    var all = clean(rows), mode = state.mode || (all.some(function (o) { return o.status === 'placed'; }) ? 'new' : 'all');
    if (!all.length) { box.appendChild(el(doc, 'p', 'dash-lead', state.accepting ? copy.empty : copy.emptyOff)); box.appendChild(el(doc, 'p', 'muted', copy.emptyNote)); return all; }
    var bar = el(doc, 'div', 'ord-filters'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', copy.filterLabel); var list = el(doc, 'div', 'ord-listbox'), fb = [];
    function count(sts) { return all.filter(function (o) { return sts.indexOf(o.status) >= 0; }).length; }
    function render() {
      fb.forEach(function (f) { f.b.setAttribute('aria-pressed', f.key === mode ? 'true' : 'false'); });
      list.textContent = ''; var f = FILTERS.filter(function (x) { return x[0] === mode; })[0], rs = all.filter(function (o) { return f[1].indexOf(o.status) >= 0; });
      if (!rs.length) { list.appendChild(el(doc, 'p', 'muted', copy.emptyFilter)); return; }
      var ul = el(doc, 'ul', 'ord-list'); rs.forEach(function (o) { ul.appendChild(card(doc, copy, o, canMove, onMove)); }); list.appendChild(ul);
    }
    FILTERS.forEach(function (f) {
      var label = f[0] === 'new' ? copy.fNew(count(f[1])) : f[0] === 'open' ? copy.fOpen : f[0] === 'done' ? copy.fDone : copy.fAll, b = el(doc, 'button', 'btn ghost', label);
      b.type = 'button'; b.setAttribute('data-filter', f[0]); b.setAttribute('aria-pressed', 'false'); b.addEventListener('click', function () { mode = f[0]; state.mode = mode; render(); }); bar.appendChild(b); fb.push({ b: b, key: f[0] });
    });
    box.appendChild(bar); box.appendChild(list); render(); return all;
  }
  function mount(doc, panel, ctx) {
    var win = ctx.win || root, C = win.FMW_COPY || root.FMW_COPY || {}, copy = C.bizDash && C.bizDash.orders; if (!copy) return;
    var role = ctx.biz && ctx.biz.role, canFlip = role === 'owner' || role === 'manager', state = { accepting: false, retail: true, mode: null };
    panel.appendChild(el(doc, 'h2', null, copy.title)); panel.appendChild(el(doc, 'p', 'muted', copy.note));
    var sw = el(doc, 'div', 'ord-switch'), sb = el(doc, 'button', 'btn ghost', copy.switchLabel), ss = el(doc, 'p', 'muted'); sb.type = 'button'; sb.setAttribute('data-act', 'ord-switch'); sb.setAttribute('aria-pressed', 'false'); ss.setAttribute('role', 'status');
    sw.appendChild(sb); sw.appendChild(ss); panel.appendChild(sw);
    var out = el(doc, 'div', 'ord-out'); out.setAttribute('aria-live', 'polite'); panel.appendChild(out); var refresh = el(doc, 'button', 'btn ghost', copy.refresh); refresh.type = 'button'; refresh.setAttribute('data-act', 'ord-refresh'); panel.appendChild(refresh);
    function paintSwitch() { sb.setAttribute('aria-pressed', state.accepting ? 'true' : 'false'); ss.textContent = state.retail ? (state.accepting ? copy.switchOn : copy.switchOff) : copy.switchNeedsMenu; if (!canFlip || !state.retail) sb.setAttribute('disabled', 'disabled'); else sb.removeAttribute('disabled'); }
    function badge(n) { if (typeof win.FMW_DASH_BADGE === 'function') win.FMW_DASH_BADGE('orders', n); }
    function move(id, to) { return ctx.rpc('order_move', { p_id: id, p_to: to }).then(function (x) { if (x && x.ok) load(); return !!(x && x.ok); }); }
    function load() {
      out.textContent = ''; out.appendChild(el(doc, 'p', 'muted', copy.loading));
      Promise.all([ctx.rpc('order_counts', {}), ctx.rpc('order_list', { p_status: null })]).then(function (rs) {
        var c = rs[0], l = rs[1];
        if (!l || !l.ok) { out.textContent = ''; out.appendChild(el(doc, 'p', 'muted', copy.error)); var b = el(doc, 'button', 'btn ghost', copy.retry); b.type = 'button'; b.addEventListener('click', load); out.appendChild(b); return; }
        if (c && c.ok && c.data) { state.accepting = c.data.accepting === true; state.retail = c.data.retail !== false; } paintSwitch();
        var all = draw(doc, out, copy, l.data, state, role === 'owner' || role === 'manager' || role === 'editor', move);
        badge(all.filter(function (o) { return o.status === 'placed'; }).length);
      });
    }
    sb.addEventListener('click', function () {
      if (!canFlip) return; ss.textContent = '';
      ctx.rpc('set_accept_orders', { p_on: !state.accepting }).then(function (r) { if (r && r.ok && r.data) { state.accepting = r.data.accepting === true; paintSwitch(); load(); } else ss.textContent = copy.switchFail; });
    });
    refresh.addEventListener('click', load); paintSwitch(); load();
  }
  var list = root.FMW_DASHBOARD_TABS = root.FMW_DASHBOARD_TABS || [];
  // DORMANT until site.json "bizOrders" is true (FMW_CONFIG.bizOrders): the W17 orders SQL is a DRAFT; without it every owner would see a load error. Retail menus only.
  if (root.FMW_CONFIG && root.FMW_CONFIG.bizOrders === true && !(function (r) { var v = (function (c) { try { return !!c && ((typeof c.isNativePlatform === 'function' && c.isNativePlatform() === true) || (typeof c.getPlatform === 'function' && c.getPlatform() !== 'web')); } catch (e) { return false; } })(r.Capacitor); try { Object.defineProperty(r, 'FMW_IN_STORE_APP', { value: v, writable: false, configurable: false }); } catch (e) { /* a non-configurable pre-define blocks the freeze: this module still uses the BRIDGE answer v, never the pre-set value */ } return v; })(root)) list.push({ key: 'orders', label: function (C) { return C && C.bizDash && C.bizDash.orders ? C.bizDash.orders.tab : 'Orders'; }, roles: ['owner', 'manager', 'editor'], when: function (biz) { return !!(biz && biz.caps && biz.caps.consumer_menu); }, mount: mount });
  var api = { clean: clean, draw: draw, mount: mount, card: card };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_ORDERS = api;
})(typeof window !== 'undefined' ? window : globalThis);
