/* KEEPITIL dashboard: Attendees and Orders across all of the organizer's events, with search and CSV export. Read-only: nothing is sent, charged, refunded or checked in here; the only contact is email.
   Same flag as the host studio (OFF in production). Data: public.kil_org_people() (DRAFT SQL 20270102110000); until it is applied this renders nothing.
   Server text is set with textContent only. */
(function (root) {
  'use strict';
  function refund(r) {
    if (r.disputed_at || r.status === 'disputed') return 'Disputed';
    if (r.refunded_at || r.status === 'refunded' || r.status === 'partially_refunded') return (r.refund_cents > 0 && r.refund_cents < r.amount_cents) ? 'Partly refunded' : 'Refunded';
    return '';
  }
  function money(c) { return c == null ? '' : '$' + (c / 100).toFixed(2); }
  function day(iso) { var d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' }) : ''; }
  var VIEWS = {
    attendees: { label: 'Attendees', keep: function (r) { return r.kind === 'rsvp' || refund(r) !== 'Refunded'; },
      cols: [['Name', function (r) { return r.name; }], ['Email', function (r) { return r.email; }], ['Event', function (r) { return r.event; }], ['Ticket', function (r) { return r.tier; }], ['Quantity', function (r) { return String(r.qty); }],
             ['Checked in', function (r) { return r.kind === 'rsvp' ? '' : (r.checked_in_at ? 'Yes' : 'No'); }]] },
    orders: { label: 'Orders', keep: function (r) { return r.kind === 'order'; },
      cols: [['Order', function (r) { return String(r.order_id); }], ['Date', function (r) { return day(r.at); }], ['Name', function (r) { return r.name; }], ['Email', function (r) { return r.email; }], ['Event', function (r) { return r.event; }], ['Ticket', function (r) { return r.tier; }],
             ['Quantity', function (r) { return String(r.qty); }], ['Amount', function (r) { return money(r.amount_cents); }], ['Status', function (r) { return refund(r) || 'Paid'; }], ['Refunded', function (r) { return r.refund_cents > 0 ? money(r.refund_cents) : ''; }]] }
  };
  function filter(rows, view, q) {
    var v = VIEWS[view], needle = String(q || '').trim().toLowerCase();
    return (rows || []).filter(function (r) { return v.keep(r) && (!needle || v.cols.some(function (c) { return String(c[1](r) || '').toLowerCase().indexOf(needle) >= 0; })); });
  }
  /* a cell that a spreadsheet would run as a formula is kept as text */
  function cell(s) { s = String(s == null ? '' : s); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }
  function csv(rows, view) {
    var cols = VIEWS[view].cols;
    return [cols.map(function (c) { return cell(c[0]); }).join(',')].concat(rows.map(function (r) { return cols.map(function (c) { return cell(c[1](r)); }).join(','); })).join('\r\n');
  }
  var CSS = '.op{margin:18px 0}.op-bar{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}.op-bar button,.op-bar input{min-height:44px;font:inherit;color:inherit;background:transparent;border:1px solid rgba(255,255,255,.25);border-radius:10px;padding:0 14px}'
    + '.op-bar input{flex:1 1 180px;min-width:0}.op-row a{color:inherit}.op-bar button.on{background:rgba(255,255,255,.14);font-weight:800}.op-row{border-top:1px solid rgba(255,255,255,.12);padding:10px 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:4px 12px;overflow-wrap:anywhere}.op-row b{display:block;font-size:.7rem;opacity:.6;text-transform:uppercase}';
  function render(doc, data) {
    function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
    var view = 'attendees', box = el('section', 'op'), bar = el('div', 'op-bar'), list = el('div'), note = el('p'), search = el('input'), out = el('button', '', 'Export CSV'), tabs = {};
    box.setAttribute('aria-label', 'Attendees and orders'); search.type = 'search'; search.placeholder = 'Search name, email or event'; search.setAttribute('aria-label', search.placeholder); out.type = 'button'; note.setAttribute('role', 'status');
    function draw() {
      var rows = filter(data.rows, view, search.value), cols = VIEWS[view].cols;
      list.textContent = ''; note.textContent = (rows.length ? rows.length + (rows.length === 1 ? ' result' : ' results') : 'Nothing to show yet.') + (data.truncated ? ' Only the newest 5000 entries are loaded.' : '');
      rows.slice(0, 200).forEach(function (r) {
        var row = el('div', 'op-row');
        cols.forEach(function (c) {
          var v = c[1](r); if (!v) return; var d = el('div'); d.appendChild(el('b', '', c[0]));
          if (c[0] === 'Email' && /^[^\s@?&#]+@[^\s@?&#]+$/.test(v)) { var a = el('a', '', v); a.href = 'mailto:' + v; d.appendChild(a); } else d.appendChild(el('span', '', v));
          row.appendChild(d);
        });
        list.appendChild(row);
      });
      if (rows.length > 200) list.appendChild(el('p', '', 'Showing the first 200. Search, or export to see all.'));
      out.disabled = !rows.length;
    }
    Object.keys(VIEWS).forEach(function (k) {
      var b = el('button', k === view ? 'on' : '', VIEWS[k].label); b.type = 'button'; b.setAttribute('aria-pressed', String(k === view));
      b.addEventListener('click', function () { view = k; Object.keys(tabs).forEach(function (x) { tabs[x].className = x === k ? 'on' : ''; tabs[x].setAttribute('aria-pressed', String(x === k)); }); draw(); });
      tabs[k] = b; bar.appendChild(b);
    });
    search.addEventListener('input', draw);
    out.addEventListener('click', function () {
      var w = doc.defaultView, url = w.URL.createObjectURL(new w.Blob([csv(filter(data.rows, view, search.value), view)], { type: 'text/csv;charset=utf-8' })), a = el('a');
      a.href = url; a.download = 'keepitil-' + view + '.csv'; doc.body.appendChild(a); a.click(); a.remove(); w.setTimeout(function () { w.URL.revokeObjectURL(url); }, 1000);
    });
    bar.appendChild(search); bar.appendChild(out);
    box.appendChild(el('div', 'head2', 'Attendees and orders')); box.appendChild(bar); box.appendChild(note); box.appendChild(list); draw();
    return box;
  }
  var latest = 0;
  /* one copy only; an account change empties it before anything else is asked */
  function mount(host, sb) {
    if (!host || !sb || !root.KilHostStudio || !root.KilHostStudio.enabled()) return Promise.resolve(false);
    var doc = host.ownerDocument, mine = ++latest;
    function clear() { var old = doc.getElementById('orgPeople'); if (old) old.remove(); }
    return sb.auth.getSession().then(function (s) {
      if (mine !== latest) return false;
      if (!(s && s.data && s.data.session)) { clear(); return false; }
      return sb.rpc('kil_org_people').then(function (r) {
        if (mine !== latest) return false;
        clear(); var d = r && !r.error && r.data; if (!d || !d.ok || !Array.isArray(d.rows)) return false;
        if (!doc.getElementById('opCss')) { var st = doc.createElement('style'); st.id = 'opCss'; st.textContent = CSS; doc.head.appendChild(st); }
        var box = render(doc, d); box.id = 'orgPeople'; host.appendChild(box); return true;
      });
    }).catch(function () { return false; });
  }
  function watch(host, sb) {
    var who;
    if (sb.auth.onAuthStateChange) sb.auth.onAuthStateChange(function (_e, s) {
      var id = s && s.user ? s.user.id : null; if (id === who) return; who = id;
      latest++; var old = host.ownerDocument.getElementById('orgPeople'); if (old) old.remove();
      if (id) root.setTimeout(function () { mount(host, sb); }, 0);
    });
  }
  var api = { refund: refund, filter: filter, csv: csv, render: render, mount: mount, watch: watch };
  if (typeof module === 'object' && module.exports) module.exports = function (win) { root = win; latest = 0; return api; };
  else root.KilOrgPeople = api;
})(typeof window !== 'undefined' ? window : globalThis);
