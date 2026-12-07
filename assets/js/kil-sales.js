/* Organizer dashboard: SALES for one event (Joe's KEEPITIL Website Finish Plan 2026-12-05: "sales graph, gross / net, views -> saves -> purchases funnel";
   KODE: "gross/net, orders"). Mounted inside each event card of kil-creator.js, under Traffic.
   DATA: one owner-only RPC, public.kil_event_sales(p_slug), DRAFT SQL 20261205180000_event_sales. UNTIL THAT SQL IS APPLIED the call fails, load() answers null
   and the card shows nothing new: the dashboard stays exactly as it is today.
   MONEY WORDS: gross = ticket face value sold; net = gross minus refunds. The KEEPITIL fee is paid by the buyer on top of the ticket, so it is shown apart and
   never taken out of net. Stripe's own processing fee is not stored here, so it is not shown as if it were.
   Everything from the server is set with textContent; the graph is built with createElementNS; the CSV is formula-safe. */
(function (root) {
  'use strict';
  var SVG = 'http://www.w3.org/2000/svg';
  var MAX_DAYS = 60, SHOW_ORDERS = 50;

  function el(doc, tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function int(v) { var n = parseInt(v, 10); return n > 0 ? n : 0; }
  function money(c) { var n = Math.round(Number(c) || 0); var s = n < 0 ? '-' : ''; n = Math.abs(n); return s + '$' + Math.floor(n / 100).toLocaleString('en-US') + '.' + String(n % 100).padStart(2, '0'); }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // a cell like =HYPERLINK(...) would run when the host opens the CSV
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function atLabel(iso, tz) {
    try { var d = new Date(iso); if (!iso || isNaN(d.getTime())) return '';
      return new Intl.DateTimeFormat('en-US', { timeZone: tz || 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d); }
    catch (e) { return String(iso || ''); }
  }
  var STATUS = { paid: 'Paid', checked_in: 'Checked in', refunded: 'Refunded' };

  /* the RPC answer, or null before the SQL / on any error. Never rejects. */
  function load(sb, slug) {
    return new Promise(function (resolve) {
      try {
        Promise.resolve(sb.rpc('kil_event_sales', { p_slug: slug })).then(function (r) {
          var d = r && !r.error ? r.data : null;
          resolve(d && typeof d === 'object' && !d.error && 'gross_cents' in d ? d : null);
        }, function () { resolve(null); });
      } catch (e) { resolve(null); }
    });
  }

  /* every day from the first sale to the last (gaps are zero), at most the last MAX_DAYS */
  function series(byDay) {
    var rows = (Array.isArray(byDay) ? byDay : []).filter(function (r) { return r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.day)); });
    if (!rows.length) return [];
    var map = {}; rows.forEach(function (r) { map[r.day] = { tickets: int(r.tickets), cents: int(r.cents) }; });
    var days = Object.keys(map).sort();
    var out = [], d = new Date(days[0] + 'T00:00:00Z'), end = new Date(days[days.length - 1] + 'T00:00:00Z');
    while (d <= end && out.length < 5000) { var k = d.toISOString().slice(0, 10); out.push({ day: k, tickets: (map[k] || {}).tickets || 0, cents: (map[k] || {}).cents || 0 }); d.setUTCDate(d.getUTCDate() + 1); }
    return out.slice(-MAX_DAYS);
  }
  function graph(doc, pts) {
    var W = 600, H = 120, pad = 2, n = pts.length, max = Math.max.apply(null, pts.map(function (p) { return p.tickets; }).concat([1]));
    var svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('class', 'sl-graph'); svg.setAttribute('role', 'img');
    var total = pts.reduce(function (a, p) { return a + p.tickets; }, 0);
    svg.setAttribute('aria-label', 'Tickets sold per day: ' + total + ' over ' + n + (n === 1 ? ' day' : ' days') + ', from ' + pts[0].day + ' to ' + pts[n - 1].day);
    var bw = W / n;
    pts.forEach(function (p, i) {
      var h = p.tickets ? Math.max(2, Math.round((H - pad) * p.tickets / max)) : 0;
      var r = doc.createElementNS(SVG, 'rect');
      r.setAttribute('x', String(+(i * bw + bw * 0.12).toFixed(2))); r.setAttribute('width', String(+(bw * 0.76).toFixed(2)));
      r.setAttribute('y', String(H - h)); r.setAttribute('height', String(h)); r.setAttribute('rx', '2'); r.setAttribute('class', 'sl-bar');
      var t = doc.createElementNS(SVG, 'title'); t.textContent = p.day + ': ' + p.tickets + (p.tickets === 1 ? ' ticket, ' : ' tickets, ') + money(p.cents); r.appendChild(t);
      svg.appendChild(r);
    });
    return svg;
  }
  function pct(a, b) { return b > 0 ? (Math.round(1000 * a / b) / 10) + '%' : '—'; }
  function ordersCsv(d) {
    var head = ['time', 'buyer', 'email', 'tier', 'quantity', 'amount', 'status', 'checked_in', 'refunded'];
    var lines = [head.join(',')];
    (Array.isArray(d.orders_list) ? d.orders_list : []).forEach(function (o) {
      o = o || {};
      lines.push([atLabel(o.at, d.tz), o.buyer, o.email, o.tier, int(o.qty) || 1, money(o.amount_cents), STATUS[o.status] || o.status, o.checked_in ? 'yes' : 'no', money(o.refunded_cents)].map(csvCell).join(','));
    });
    return lines.join('\n');
  }
  function downloadCsv(doc, filename, text) {
    try {
      var blob = new Blob([text], { type: 'text/csv;charset=utf-8' }), u = URL.createObjectURL(blob);
      var a = el(doc, 'a'); a.href = u; a.download = filename; doc.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 500);
    } catch (e) {}
  }

  /* the block for one event. onCsv(filename, text) is optional (tests); the default downloads the file. */
  function render(doc, d, onCsv) {
    var box = el(doc, 'section', 'sl');
    box.setAttribute('aria-label', 'Sales');
    box.appendChild(el(doc, 'p', 'cr-k', 'Sales'));
    var nums = el(doc, 'div', 'sl-nums');
    [['Gross ticket sales', money(d.gross_cents)], ['Refunded', money(d.refunds_cents)], ['Net ticket sales', money(d.net_cents)],
     ['Orders', String(int(d.orders))], ['Tickets', String(int(d.tickets))], ['Checked in', String(int(d.checked_in))]].forEach(function (x) {
      var s = el(doc, 'div', 'sl-n'); s.appendChild(el(doc, 'b', '', x[1])); s.appendChild(el(doc, 'span', '', x[0])); nums.appendChild(s);
    });
    box.appendChild(nums);
    box.appendChild(el(doc, 'p', 'cr-note sl-fee', 'Buyers also paid ' + money(d.buyer_fees_cents) + ' in KEEPITIL fees on top of the ticket price. That fee is not taken from your sales. Stripe’s own processing fee is not included here.'));

    var pts = series(d.by_day);
    box.appendChild(el(doc, 'p', 'cr-k', 'Tickets sold per day'));
    if (pts.length) box.appendChild(graph(doc, pts)); else box.appendChild(el(doc, 'p', 'cr-note', 'No ticket sales yet.'));

    var f = d.funnel || {}, v = int(f.views), sv = int(f.saves), o = int(f.orders), rs = int(f.rsvps);
    box.appendChild(el(doc, 'p', 'cr-k', 'From views to orders'));
    var fun = el(doc, 'ol', 'sl-funnel');
    [['Page views', v, ''], ['Saves', sv, pct(sv, v) + ' of views'], ['Orders', o, pct(o, v) + ' of views']].forEach(function (x) {
      var li = el(doc, 'li', ''); li.appendChild(el(doc, 'b', '', String(x[1]))); li.appendChild(el(doc, 'span', '', ' ' + x[0] + (x[2] ? ' · ' + x[2] : ''))); fun.appendChild(li);
    });
    box.appendChild(fun);
    if (rs) box.appendChild(el(doc, 'p', 'cr-note', rs + (rs === 1 ? ' free RSVP' : ' free RSVPs') + ' (see Attendees).'));

    var list = Array.isArray(d.orders_list) ? d.orders_list : [];
    box.appendChild(el(doc, 'p', 'cr-k', 'Orders'));
    if (!list.length) { box.appendChild(el(doc, 'p', 'cr-note', 'No orders yet.')); return box; }
    var exp = el(doc, 'button', 'cr-btn', 'Export orders CSV'); exp.type = 'button';
    exp.addEventListener('click', function () {
      var name = String(d.slug || 'event') + '-orders.csv', text = ordersCsv(d);
      if (onCsv) onCsv(name, text); else downloadCsv(doc, name, text);
    });
    box.appendChild(exp);
    var ul = el(doc, 'ul', 'sl-orders');
    list.slice(0, SHOW_ORDERS).forEach(function (x) {
      x = x || {};
      var li = el(doc, 'li', '');
      var who = x.buyer ? '@' + x.buyer : (x.email || 'Buyer');
      li.textContent = [atLabel(x.at, d.tz), who, (int(x.qty) || 1) + ' × ' + (x.tier || 'Ticket'), money(x.amount_cents), STATUS[x.status] || String(x.status || '')].join(' · ') +
        (int(x.refunded_cents) && x.status !== 'refunded' ? ' · ' + money(x.refunded_cents) + ' refunded' : '');
      ul.appendChild(li);
    });
    box.appendChild(ul);
    if (list.length > SHOW_ORDERS) box.appendChild(el(doc, 'p', 'cr-note', 'Showing the newest ' + SHOW_ORDERS + ' of ' + list.length + '. The CSV has all of them.'));
    return box;
  }
  /* fills slot when the RPC answers; before the SQL the slot stays empty and hidden */
  function mount(slot, sb, slug) {
    if (!slot || !sb) return Promise.resolve(false);
    return load(sb, slug).then(function (d) {
      if (!d) { slot.hidden = true; return false; }
      while (slot.firstChild) slot.removeChild(slot.firstChild);
      slot.appendChild(render(slot.ownerDocument, d)); slot.hidden = false; return true;
    });
  }

  var api = { load: load, render: render, mount: mount, series: series, money: money, csvCell: csvCell, ordersCsv: ordersCsv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilSales = api;
})(typeof window !== 'undefined' ? window : globalThis);
