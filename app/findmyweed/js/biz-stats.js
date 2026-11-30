// Dashboard "Stats" tab: 7 / 30 / 90-day first-party counts from fmw.my_stats (views, website / phone / directions clicks, inquiries). The server decides who may read it (an active
// owner, manager or editor of an approved, live business). This file only draws the answer: tiles with the change against the previous period, and a bar chart of one metric per day; textContent only, no markup, no chart library, nothing sent anywhere.
// It registers itself in window.FMW_DASHBOARD_TABS; js/dashboard.js adds the tab to its nav and calls mount().
(function (root) {
  var KEYS = ['views', 'website', 'phone', 'directions', 'inquiries'];
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function num(v) { var n = Number(v); return isFinite(n) && n >= 0 ? Math.floor(n) : 0; }
  // the answer is untrusted JSON: keep only what is a number / a date string, in a fixed shape
  function clean(data) {
    if (!data || typeof data !== 'object') return null;
    var daily = Array.isArray(data.daily) ? data.daily.filter(function (d) { return d && typeof d.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.day); }).map(function (d) {
      var o = { day: d.day }; KEYS.forEach(function (k) { o[k] = num(d[k]); }); return o; }) : [];
    var t = data.totals && typeof data.totals === 'object' ? data.totals : {}, totals = {};
    KEYS.forEach(function (k) { totals[k] = num(t[k]); });
    return { days: num(data.days), totals: totals, daily: daily };
  }
  function shortDay(s) { var p = s.split('-'); return p[1] + '/' + p[2]; }
  function sumRows(rows) { var t = {}; KEYS.forEach(function (k) { t[k] = rows.reduce(function (a, r) { return a + r[k]; }, 0); }); return t; }
  // change against the previous period: { dir: 'up' | 'down' | 'flat' | 'fresh' (nothing before, something now) | 'none' (nothing in either), pct }. Only real counts; never a made-up baseline.
  function trend(cur, prev) {
    if (!cur && !prev) return { dir: 'none', pct: 0 };
    if (!prev) return { dir: 'fresh', pct: 0 };
    var pct = Math.round((cur - prev) / prev * 100);
    return { dir: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat', pct: Math.abs(pct) };
  }
  // the daily rows of the range, and (when the call asked for twice the range) the rows of the period before it
  function split(d, n, compare) {
    var rows = d.daily;
    if (compare && n > 0 && rows.length >= 2 * n) return { cur: rows.slice(rows.length - n), prev: rows.slice(rows.length - 2 * n, rows.length - n) };
    return { cur: n > 0 && rows.length > n ? rows.slice(rows.length - n) : rows, prev: null };
  }
  // a bar chart of one metric per day: plain elements, heights set through the style object (allowed by the page CSP), a text label for screen readers and the numbers under "Daily numbers"
  function chart(doc, box, copy, rows, key, n) {
    var what = copy[key], max = rows.reduce(function (m, r) { return Math.max(m, r[key]); }, 0), total = rows.reduce(function (a, r) { return a + r[key]; }, 0), peakDay = '';
    rows.forEach(function (r) { if (r[key] === max && !peakDay) peakDay = shortDay(r.day); });
    var wrap = el(doc, 'div', 'stat-chart'); wrap.setAttribute('data-metric', key);
    wrap.appendChild(el(doc, 'h3', null, copy.chartTitle(what, n)));
    if (!total) { wrap.appendChild(el(doc, 'p', 'muted', copy.noTrend + ': no ' + what.toLowerCase() + ' in this range.')); return wrap; }
    var bars = el(doc, 'div', 'stat-bars'); bars.setAttribute('role', 'img'); bars.setAttribute('aria-label', copy.chartLabel(what, n, total, max, peakDay));
    rows.forEach(function (r) {
      var b = el(doc, 'span', 'stat-bar'), h = Math.max(r[key] ? 4 : 1, Math.round(r[key] / max * 100));
      b.setAttribute('data-h', String(h)); b.setAttribute('data-n', String(r[key])); b.title = shortDay(r.day) + ': ' + r[key]; if (b.style) b.style.height = h + '%'; bars.appendChild(b);
    });
    wrap.appendChild(bars);
    var axis = el(doc, 'div', 'stat-axis'); axis.setAttribute('aria-hidden', 'true');
    [rows[0], rows[Math.floor((rows.length - 1) / 2)], rows[rows.length - 1]].forEach(function (r) { axis.appendChild(el(doc, 'span', null, shortDay(r.day))); }); wrap.appendChild(axis);
    var det = el(doc, 'details', 'stat-daily'); det.appendChild(el(doc, 'summary', null, copy.dailyNumbers));
    var ul = el(doc, 'ul', 'stat-days');
    rows.forEach(function (r) { var li = el(doc, 'li'); li.appendChild(el(doc, 'span', 'stat-day', shortDay(r.day))); li.appendChild(el(doc, 'span', 'stat-count', String(r[key]))); li.setAttribute('aria-label', copy.dayRow(shortDay(r.day), r[key])); ul.appendChild(li); });
    det.appendChild(ul); wrap.appendChild(det);
    return wrap;
  }
  // draw one answer into `box` (cleared first). opts = { days, compare (the answer holds the previous period too), saves (running total or null) }
  function draw(doc, box, copy, data, opts) {
    box.textContent = '';
    var d = clean(data), o = opts || {};
    if (!d) { box.appendChild(el(doc, 'p', 'muted', copy.error)); return false; }
    var n = o.days || d.days, sp = split(d, n, o.compare === true), cur = sp.cur.length ? sumRows(sp.cur) : d.totals, prev = sp.prev ? sumRows(sp.prev) : null;
    box.appendChild(el(doc, 'h3', null, copy.range(n)));
    var cmp = prev ? copy.compare(n) : (o.compare === false && n >= 90 ? copy.noCompare : ''); if (cmp) box.appendChild(el(doc, 'p', 'muted', cmp));
    var tiles = el(doc, 'ul', 'stat-tiles');
    KEYS.forEach(function (k) {
      var li = el(doc, 'li', 'stat-tile'); li.setAttribute('data-metric', k);
      li.appendChild(el(doc, 'span', 'stat-n', String(cur[k]))); li.appendChild(el(doc, 'span', 'stat-l', copy[k]));
      if (prev) {
        var t = trend(cur[k], prev[k]), line = el(doc, 'span', 'stat-trend', t.dir === 'up' ? copy.up(t.pct, n) : t.dir === 'down' ? copy.down(t.pct, n) : t.dir === 'flat' ? copy.flat(n) : t.dir === 'fresh' ? copy.fresh(n) : copy.noTrend);
        line.setAttribute('data-trend', t.dir); li.appendChild(line);
      }
      tiles.appendChild(li);
    });
    if (typeof o.saves === 'number' && isFinite(o.saves) && o.saves >= 0) {
      var sv = el(doc, 'li', 'stat-tile'); sv.setAttribute('data-metric', 'saves'); sv.appendChild(el(doc, 'span', 'stat-n', String(Math.floor(o.saves)))); sv.appendChild(el(doc, 'span', 'stat-l', copy.saves)); sv.appendChild(el(doc, 'span', 'stat-trend', copy.savesNote)); tiles.appendChild(sv);
    }
    box.appendChild(tiles);
    var total = KEYS.reduce(function (s, k) { return s + cur[k]; }, 0);
    if (!total || !sp.cur.length) { var none = el(doc, 'p', 'dash-empty-h', copy.none); none.setAttribute('data-act', 'stat-none'); box.appendChild(none); return true; }
    var pick = el(doc, 'div', 'stat-pick'); pick.setAttribute('role', 'group'); pick.setAttribute('aria-label', copy.chartPick);
    var holder = el(doc, 'div', 'stat-chart-box'), btns = [];
    function show(key) { btns.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-metric') === key ? 'true' : 'false'); }); holder.textContent = ''; holder.appendChild(chart(doc, holder, copy, sp.cur, key, n)); }
    KEYS.forEach(function (k) { var b = el(doc, 'button', 'btn ghost', copy[k]); b.type = 'button'; b.setAttribute('data-metric', k); b.setAttribute('aria-pressed', 'false'); b.addEventListener('click', function () { show(k); }); pick.appendChild(b); btns.push(b); });
    box.appendChild(pick); box.appendChild(holder); show('views');
    return true;
  }
  function mount(doc, panel, ctx) {
    var C = (ctx.win && ctx.win.FMW_COPY) || root.FMW_COPY || {}, copy = C.bizDash && C.bizDash.stats;
    if (!copy) return;
    panel.appendChild(el(doc, 'h2', null, copy.title)); panel.appendChild(el(doc, 'p', 'muted', copy.note));
    var bar = el(doc, 'div', 'stat-range'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', copy.rangeLabel);
    var out = el(doc, 'div', 'stat-out'); out.setAttribute('aria-live', 'polite');
    panel.appendChild(bar); panel.appendChild(out);
    var buttons = [];
    function load(n) {
      buttons.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-days') === String(n) ? 'true' : 'false'); });
      out.textContent = ''; out.appendChild(el(doc, 'p', 'muted', copy.loading));
      var compare = n <= 45;   // the server caps a call at 90 days: 7 and 30 ask for twice the range (this period + the one before it); 90 has no earlier period to compare
      ctx.rpc('my_stats', { p_days: compare ? n * 2 : n }).then(function (r) {
        if (!r || !r.ok) { out.textContent = ''; out.appendChild(el(doc, 'p', 'muted', copy.error)); var b = el(doc, 'button', 'btn ghost', copy.retry); b.type = 'button'; b.addEventListener('click', function () { load(n); }); out.appendChild(b); return; }
        var an = ctx.biz && ctx.biz.analytics && ctx.biz.analytics.favorites;
        draw(doc, out, copy, r.data, { days: n, compare: compare, saves: typeof an === 'number' ? an : null });
      });
    }
    copy.ranges.forEach(function (n) {
      var b = el(doc, 'button', 'btn ghost', copy.range(n)); b.type = 'button'; b.setAttribute('data-days', String(n)); b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () { load(n); }); bar.appendChild(b); buttons.push(b);
    });
    load(copy.ranges[0]);
  }
  // DORMANT until site.json "bizStats" is true (FMW_CONFIG.bizStats): the my_stats SQL (P3_business_stats.DRAFT.sql) and the tracking fix (#316) must be applied first; off, no tab is registered
  var list = root.FMW_DASHBOARD_TABS = root.FMW_DASHBOARD_TABS || [];
  if (root.FMW_CONFIG && root.FMW_CONFIG.bizStats === true) list.push({ key: 'stats', label: function (C) { return C && C.bizDash && C.bizDash.stats ? C.bizDash.stats.tab : 'Stats'; }, roles: ['owner', 'manager', 'editor'], mount: mount });
  var api = { clean: clean, draw: draw, mount: mount, trend: trend, split: split, KEYS: KEYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_STATS = api;
})(typeof window !== 'undefined' ? window : globalThis);
