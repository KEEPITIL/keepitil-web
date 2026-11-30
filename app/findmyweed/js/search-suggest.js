// PHONE SEARCH (owner 2026-11-28, below 768px). Loaded by js/pages.js on a phone-width screen only.
// focusing the header search expands it in place across row 2 (Cancel on the right, a clear x inside, a small label above); an inline results list (NOT a popup, not position:fixed) sits right under
// the header, grouped into Near you / Businesses / Products and categories / Places, in large tap rows with icons and the typed text in bold. Everything is resolved ON THE DEVICE from our own data files: no third-party lookup, and the
// position is never sent anywhere. With an empty box the first rows are "Near you": the nearest city + county if the browser ALREADY has location permission (checked with navigator.permissions; focus never prompts), else the saved
// location filter, else a single "Use my location" row that asks only when it is tapped.
(function (root) {
  function mount(ctx) {
    var window = ctx.window, doc = ctx.doc, C = ctx.C, F = ctx.F, HERE = ctx.HERE, el = ctx.el, icon = ctx.icon, clear = ctx.clear, bodyClass = ctx.bodyClass;
    var input = doc.getElementById('hdr-q'), form = input && input.form, cancel = doc.getElementById('hdr-q-cancel'), clr = doc.getElementById('hdr-q-clear'), head = doc.querySelector ? doc.querySelector('header.top') : null;
    if (!input || !form || !head || !cancel || !clr || !F) return;
    var mq = window.matchMedia ? window.matchMedia('(max-width:767px)') : null, active = false, box = null, data = null, loading = null, pos = null;
    function phone() { return !!(mq && mq.matches); }
    function ensureBox() {
      if (box) return box; box = el('div', 'suggest'); box.id = 'suggest'; box.hidden = true; box.setAttribute('aria-label', C.searchLabel);
      if (head.parentNode) head.parentNode.insertBefore(box, head.nextSibling); return box;
    }
    function fetchJson(url, ok) { return F.loadPart(F.fetchOf(window), url, ok).catch(function () { return null; }); }
    function load() {
      if (loading) return loading;
      loading = Promise.all([
        fetchJson('data/listings-index.json', function (d) { return d && Array.isArray(d.places) && Array.isArray(d.listings); }),
        fetchJson('data/listings-names.json', function (d) { return d && Array.isArray(d.names); }),
        fetchJson('data/business-names.json', function (d) { return d && Array.isArray(d.names); }),
        fetchJson('data/brands.json', function (d) { return d && Array.isArray(d.brands); })
      ]).then(function (r) { data = { index: r[0], names: r[1], biz: r[2], brands: r[3] }; return data; });
      return loading;
    }
    function bold(text, q) {
      var span = el('span', 'sg-t'), k = F.nameKey ? F.nameKey(q) : String(q).toLowerCase(), words = k.split(' ').filter(Boolean), t = String(text), low = t.toLowerCase(), at = -1, len = 0;
      words.forEach(function (w) { var i = low.indexOf(w); if (i >= 0 && (at < 0 || i < at)) { at = i; len = w.length; } });
      if (at < 0) { span.textContent = t; return span; }
      span.appendChild(doc.createTextNode(t.slice(0, at))); span.appendChild(el('b', null, t.slice(at, at + len))); span.appendChild(doc.createTextNode(t.slice(at + len))); return span;
    }
    function row(group, iconKey, label, sub, href, q, onTap) {
      var li = el('li', 'sg-row'), a = href ? el('a', 'sg-link') : el('button', 'sg-link'); if (href) a.href = href; else a.type = 'button';
      a.setAttribute('data-group', group); a.appendChild(icon(iconKey, 'sg-ico')); var tx = el('span', 'sg-tx'); tx.appendChild(q ? bold(label, q) : el('span', 'sg-t', label)); if (sub) tx.appendChild(el('span', 'sg-s', sub)); a.appendChild(tx);
      if (onTap) a.addEventListener('click', function (e) { e.preventDefault(); onTap(); });
      li.appendChild(a); return li;
    }
    function group(title, rows) { if (!rows.length) return null; var g = el('section', 'sg-group'); g.appendChild(el('h2', 'sg-h', title)); var ul = el('ul', 'sg-list'); rows.forEach(function (r) { ul.appendChild(r); }); g.appendChild(ul); return g; }
    function areaHref(kind, name) { return HERE('dispensaries/') + '?area=' + encodeURIComponent(F.areaValue(kind, name)); }
    function countyOf(city) { var r = data && data.index ? data.index.listings.filter(function (l) { return l && l.city && F.placeKey(l.city) === F.placeKey(city); })[0] : null; return r ? r.county : ''; }
    function nearest(p) {
      var best = null, bd = 1e9; ((data && data.index && data.index.places) || []).forEach(function (pl) { if (typeof pl.lat !== 'number') return; var d = F.miles({ lat: p.lat, lng: p.lng }, pl); if (d < bd) { bd = d; best = pl; } });
      return best;
    }
    function nearRows() {
      var rows = [];
      if (pos) {
        var pl = nearest(pos); if (pl) { rows.push(row('near', 'pin', pl.name, null, areaHref('city', pl.name))); var co = countyOf(pl.name); if (co) rows.push(row('near', 'pin', C.countyName(co), null, areaHref('county', co))); }
      }
      if (!rows.length) {
        var saved = window.FMW_AREA && window.FMW_AREA.get ? window.FMW_AREA.get() : null, m = saved && /^(city|county):(.+)$/.exec(saved);
        if (m) rows.push(row('near', 'pin', m[1] === 'county' ? C.countyName(m[2]) : m[2], C.suggestSaved, areaHref(m[1], m[2])));
      }
      if (!rows.length) rows.push(row('near', 'pin', C.suggestUse, null, null, null, askPosition));
      return rows;
    }
    function askPosition() {   // the ONLY place that can prompt: a tap on this row
      var geo = window.navigator && window.navigator.geolocation; if (!geo || !geo.getCurrentPosition) return;
      geo.getCurrentPosition(function (r) { var c = r && r.coords; if (c && typeof c.latitude === 'number') { pos = { lat: c.latitude, lng: c.longitude }; render(); } }, function () { /* denied or unavailable: the row stays */ });
    }
    function permissionGranted() {
      var perms = window.navigator && window.navigator.permissions; if (!perms || !perms.query) return Promise.resolve(false);
      return perms.query({ name: 'geolocation' }).then(function (st) { return st && st.state === 'granted'; }, function () { return false; });
    }
    function readGranted() {   // already granted: the position is read without any prompt
      var geo = window.navigator && window.navigator.geolocation; if (pos || !geo || !geo.getCurrentPosition) return Promise.resolve();
      return permissionGranted().then(function (ok) { if (!ok) return; return new Promise(function (res) { geo.getCurrentPosition(function (r) { var c = r && r.coords; if (c && typeof c.latitude === 'number') pos = { lat: c.latitude, lng: c.longitude }; res(); }, function () { res(); }); }); });
    }
    function render() {
      var b = ensureBox(); clear(b); var q = F.cleanQuery(input.value || ''), frag = [];
      if (!q) { frag.push(group(C.suggestNear, nearRows())); }
      else if (data) {
        var biz = [], hit = {}; F.nameIds(data.names, q).forEach(function (i) { hit[i] = true; }); ((data.names && data.names.names) || []).forEach(function (r) { if (biz.length < 5 && Array.isArray(r) && hit[r[0]]) biz.push(row('biz', 'store', r[1], null, HERE('listing.html?id=' + encodeURIComponent(r[0])), q)); });
        if (data.biz) F.bizNameMatches(data.biz, q, 3).forEach(function (r) { biz.push(row('biz', 'building', r[1], r[2], HERE('listing.html?id=' + encodeURIComponent(r[0])), q)); });
        var low = (F.nameKey ? F.nameKey(q) : q.toLowerCase()), prod = [];
        (C.NAV_MENU || []).forEach(function (it) { if (prod.length < 5 && it.group && it.page && !it.account && F.nameKey(it.label).indexOf(low) >= 0) prod.push(row('prod', it.icon || 'tag', it.label, null, HERE(it.page), q)); });
        ((data.brands && data.brands.brands) || []).forEach(function (br) { if (prod.length < 8 && F.nameKey(br.name).indexOf(low) >= 0) prod.push(row('prod', 'star', br.name, br.category || null, HERE('listing.html?id=brand-' + encodeURIComponent(br.slug)), q)); });
        var places = [], seenC = {};
        ((data.index && data.index.places) || []).forEach(function (pl) { if (places.length < 5 && F.nameKey(pl.name).indexOf(low) >= 0) places.push(row('place', 'pin', pl.name, C.countyName(countyOf(pl.name) || '') || null, areaHref('city', pl.name), q)); });
        ((data.index && data.index.listings) || []).forEach(function (l) { if (l && l.county && !seenC[l.county]) { seenC[l.county] = true; if (places.length < 7 && F.nameKey(C.countyName(l.county)).indexOf(low) >= 0) places.push(row('place', 'pin', C.countyName(l.county), null, areaHref('county', l.county), q)); } });
        frag.push(group(C.suggestBiz, biz), group(C.suggestProd, prod), group(C.suggestPlaces, places));
        if (!frag.some(Boolean)) { var none = el('p', 'sg-none', C.suggestNone); frag.push(none); }
      }
      frag.forEach(function (n) { if (n) b.appendChild(n); }); b.hidden = false;
    }
    function setActive(on) {
      active = on; bodyClass('searching', on); cancel.hidden = !on; clr.hidden = !on || !input.value;
      if (!on) { if (box) box.hidden = true; return; }
      render(); load().then(function () { return readGranted(); }).then(function () { if (active) render(); });
    }
    input.addEventListener('focus', function () { if (phone()) setActive(true); });
    input.addEventListener('input', function () { if (!active) return; clr.hidden = !input.value; render(); });
    clr.addEventListener('click', function () { input.value = ''; clr.hidden = true; input.focus(); render(); });
    cancel.addEventListener('click', function () { input.value = ''; input.blur(); setActive(false); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && active) { input.blur(); setActive(false); } });
    if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (!phone() && active) setActive(false); });

  }
  root.FMW_SEARCH_SUGGEST = { mount: mount };
})(typeof window !== 'undefined' ? window : globalThis);
