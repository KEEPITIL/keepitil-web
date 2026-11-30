// Wholesale PURCHASE ORDER REQUESTS, buyer side (Phase 1, site.json "wholesaleOrders", off by default). On the listing of a licensed DISTRIBUTOR, a signed-in owner / manager of a verified retail business sees the
// seller's wholesale catalog with the PO fields (case pack, minimum cases, volume tiers, cases available, COA link), a "cases" stepper and "Add to PO", and can send ONE request per seller.
// NO PAYMENT, EVER: a PO is a request between two licensees. The payment terms are a label that is only recorded, and every money figure is an "Estimated total, for reference." The server (fmw_wholesale_catalog2,
// fmw_po_place) decides everything: who may buy, who may sell, minimums, prices; this file only draws what it is told and asks. If those functions are not there yet (they come with migration W30) the page says so and
// changes nothing. The cart is kept for THIS TAB in sessionStorage "fmw_wcart" (separate from the consumer cart "fmw_cart"), grouped by seller, and is removed at sign-out (js/session-store.js) and whenever there is no
// signed-in session. Text goes in with textContent only; no markup is parsed; no secret in this file.
(function (root) {
  var KEY = 'fmw_wcart', UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, LIC = /^(?:[A-Z]{1,4}\d{0,2}-\d{7}-LIC|CCL\d{2}-\d{7}|DCC-\d{8})$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
  var MAX_LINES = 50, MAX_CASES = 999, CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
  var TERMS = [['cod', 'Cash on delivery (COD)'], ['net_7', 'Net 7'], ['net_15', 'Net 15'], ['net_30', 'Net 30'], ['consignment', 'Consignment'], ['other', 'Other (describe in the terms note)']];
  var COPY = {
    title: 'Wholesale catalog', request: 'Purchase order request', tiers: 'Volume prices', caseOf: function (n, unit) { return 'Case of ' + n + (unit ? ' ' + unit : ''); }, moq: function (n) { return 'Minimum ' + n + (n === 1 ? ' case' : ' cases'); },
    avail: function (n) { return n + (n === 1 ? ' case' : ' cases') + ' available'; }, coa: 'Lab results (COA)', priceOnRequest: 'Price on request', perUnit: function (p) { return p + ' per unit'; },
    tierRow: function (min, p) { return min + '+ cases: ' + p + ' per unit'; }, cases: 'Cases', add: 'Add to PO', added: 'Added to your PO.', samplesOk: 'Samples available',
    cartTitle: 'Your purchase order requests', cartEmpty: 'Nothing added yet. Choose cases and press Add to PO.', remove: 'Remove', continue: 'Request this PO', cancel: 'Back',
    window: 'Delivery window', from: 'From', to: 'To', terms: 'Payment terms', termsLine: 'Recorded only. Payment is arranged directly between licensees; nothing is paid on Find My Weed.', termsNote: 'Terms note (optional)',
    ref: 'Your PO number (optional)', note: 'Note to the seller (optional)', sample: 'Sample request', sampleHelp: 'Ask for samples of these items instead of an order (one case each at least).',
    summary: 'Summary', seller: 'Seller license', you: 'Your license', youUnknown: 'recorded from your account', estimate: 'Estimated total, for reference.', estimateNone: 'Estimated total, for reference: not available (some items are priced on request).',
    send: 'Send request', sending: 'Sending…', sent: function (po) { return 'Request sent. Your PO number is ' + po + '. The seller replies in the Purchase orders tab; nothing is paid on Find My Weed.'; },
    sentNoNumber: 'Request sent. The seller replies in the Purchase orders tab; nothing is paid on Find My Weed.',
    unavailable: 'Purchase orders are not available yet. Nothing was sent.', expired: 'Your sign-in has ended. Sign in again to send this request.', failed: 'Could not send the request. Check your connection and try again. Nothing was sent.',
    needDates: 'Choose a delivery window that starts today or later and ends on or after its start.', needTerms: 'Choose the payment terms to record.', badText: 'Check the text fields (too long or not allowed).',
    belowMin: function (title, n) { return title + ': at least ' + n + (n === 1 ? ' case' : ' cases') + '.'; }, aboveAvail: function (title, n) { return title + ': only ' + n + (n === 1 ? ' case is' : ' cases are') + ' available.'; },
    noSamples: function (title) { return title + ' is not offered as a sample.' ; }, tooMany: 'A request holds up to 50 items.'
  };
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function clean(v, n) { return String(v == null ? '' : v).replace(CTRL, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
  function num(v) { var n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v; return typeof n === 'number' && isFinite(n) ? n : null; }
  function int(v) { var n = num(v); return n !== null && Math.floor(n) === n ? n : null; }
  function money(n) { return '$' + (Math.round(n * 100) / 100).toFixed(2); }
  // ---- pure rules (the server repeats every one of them) --------------------------------------------------------------------------------------------------------------------------------------------
  function tiersOf(it) {
    var t = Array.isArray(it && it.price_tiers) ? it.price_tiers : (Array.isArray(it && it.tiers) ? it.tiers : []), out = [];
    t.slice(0, 6).forEach(function (x) { var m = int(x && x.min_cases), p = num(x && x.unit_price); if (m !== null && m >= 1 && p !== null && p >= 0) out.push({ min_cases: m, unit_price: p }); });
    return out.sort(function (a, b) { return a.min_cases - b.min_cases; });
  }
  function unitPrice(it, cases) {   // the price per unit for this many cases: the highest tier reached, else the item's own price; null when it is priced on request or has no price
    if (!it || it.price_on_request === true) return null;
    var best = null; tiersOf(it).forEach(function (t) { if (t.min_cases <= cases) best = t.unit_price; });
    if (best !== null) return best; var p = num(it.unit_price); return p !== null && p >= 0 ? p : null;
  }
  function lineEstimate(it, cases) { var p = unitPrice(it, cases), cp = int(it && it.case_pack); return p === null || cp === null || cp < 1 ? null : Math.round(p * cp * cases * 100) / 100; }
  function estimate(items) {   // { total, complete }: complete only when EVERY line has a price and a case pack; otherwise no total is shown (never a partial sum)
    var total = 0, complete = items.length > 0;
    items.forEach(function (l) { var e = lineEstimate(l, l.cases); if (e === null) complete = false; else total += e; });
    return { total: Math.round(total * 100) / 100, complete: complete };
  }
  function minCases(it, sample) { return sample ? 1 : Math.max(int(it && it.moq_cases) || 1, 1); }
  function maxCases(it) { var a = int(it && it.available_cases); return a !== null && a >= 0 ? Math.min(a, MAX_CASES) : MAX_CASES; }
  // ---- the cart: { v: 1, sellers: { LICENSE: { name, items: [ { id, title, unit, case_pack, moq_cases, available_cases, unit_price, price_tiers, price_on_request, samples_ok, cases } ] } } } ----------------------------------------
  function emptyCart() { return { v: 1, sellers: {} }; }
  function cleanItem(x) {
    if (!x || typeof x.id !== 'string' || !UUID.test(x.id)) return null;
    var cases = int(x.cases); if (cases === null || cases < 1 || cases > MAX_CASES) return null;
    var o = { id: x.id.toLowerCase(), title: clean(x.title, 120), unit: clean(x.unit, 24), cases: cases, price_on_request: x.price_on_request === true, samples_ok: x.samples_ok === true };
    if (!o.title) return null;
    ['case_pack', 'moq_cases', 'available_cases'].forEach(function (k) { var v = int(x[k]); if (v !== null && v >= 0 && v <= 100000) o[k] = v; });
    var p = num(x.unit_price); if (p !== null && p >= 0 && p < 1000000) o.unit_price = p;
    var t = tiersOf(x); if (t.length) o.price_tiers = t;
    return o;
  }
  function cleanCart(raw) {   // a stored cart is untrusted input: a fixed shape, license-shaped keys, id-shaped ids, bounded counts; anything else is dropped
    var out = emptyCart(); if (!raw || typeof raw !== 'object' || raw.v !== 1 || !raw.sellers || typeof raw.sellers !== 'object') return out;
    Object.keys(raw.sellers).slice(0, 20).forEach(function (lic) {
      var s = raw.sellers[lic], key = String(lic).toUpperCase(); if (!LIC.test(key) || !s || !Array.isArray(s.items)) return;
      var seen = {}, items = []; s.items.slice(0, MAX_LINES).forEach(function (x) { var c = cleanItem(x); if (c && !seen[c.id]) { seen[c.id] = 1; items.push(c); } });
      if (items.length) out.sellers[key] = { name: clean(s.name, 120) || key, items: items };
    });
    return out;
  }
  function add(cart, license, name, item, cases) {
    var key = String(license || '').toUpperCase(); if (!LIC.test(key)) return false;
    var c = cleanItem(Object.assign({}, item, { cases: cases })); if (!c) return false;
    var g = cart.sellers[key] || (cart.sellers[key] = { name: clean(name, 120) || key, items: [] });
    var at = -1; g.items.forEach(function (x, i) { if (x.id === c.id) at = i; });
    if (at >= 0) { c.cases = Math.min(g.items[at].cases + c.cases, maxCases(c)); g.items[at] = c; } else if (g.items.length < MAX_LINES) g.items.push(c); else return false;
    return true;
  }
  function setCases(cart, license, id, cases) {
    var g = cart.sellers[license]; if (!g) return; g.items = g.items.map(function (x) { if (x.id !== id) return x; var n = int(cases); if (n === null) return x; x.cases = Math.min(Math.max(n, 0), MAX_CASES); return x; }).filter(function (x) { return x.cases >= 1; });
    if (!g.items.length) delete cart.sellers[license];
  }
  function dropSeller(cart, license) { delete cart.sellers[license]; }
  function count(cart) { var n = 0; Object.keys(cart.sellers).forEach(function (k) { cart.sellers[k].items.forEach(function (x) { n += x.cases; }); }); return n; }
  // the request for ONE seller: either { ok: true, body } for fmw_po_place, or { ok: false, error } with a plain sentence. Nothing here decides whether the request is allowed: the server does.
  function plan(license, group, form, today) {
    var f = form || {}, sample = f.sample === true, items = (group && group.items) || [];
    if (!LIC.test(String(license || '').toUpperCase()) || !items.length) return { ok: false, error: COPY.cartEmpty };
    if (items.length > MAX_LINES) return { ok: false, error: COPY.tooMany };
    for (var i = 0; i < items.length; i++) {
      var it = items[i], lo = minCases(it, sample), hi = maxCases(it);
      if (sample && it.samples_ok !== true) return { ok: false, error: COPY.noSamples(it.title) };
      if (it.cases < lo) return { ok: false, error: COPY.belowMin(it.title, lo) };
      if (it.cases > hi) return { ok: false, error: COPY.aboveAvail(it.title, hi) };
    }
    if (!TERMS.some(function (t) { return t[0] === f.terms; })) return { ok: false, error: COPY.needTerms };
    var s = clean(f.from, 10), e = clean(f.to, 10);
    if ((s && !DAY.test(s)) || (e && !DAY.test(e)) || (s && today && s < today) || (s && e && e < s) || (e && !s)) return { ok: false, error: COPY.needDates };
    var rawNote = String(f.note == null ? '' : f.note), rawTerms = String(f.termsNote == null ? '' : f.termsNote), rawRef = String(f.ref == null ? '' : f.ref);
    if (CTRL.test(rawNote.replace(/[\r\n\t]/g, ' ')) || CTRL.test(rawTerms) || CTRL.test(rawRef) || rawNote.length > 1000 || rawTerms.length > 200 || rawRef.length > 40) return { ok: false, error: COPY.badText };
    return { ok: true, body: { p_seller_license: String(license).toUpperCase(), p_lines: items.map(function (x) { return { id: x.id, cases: x.cases }; }), p_terms: f.terms, p_terms_note: clean(rawTerms, 200) || null,
      p_window_start: s || null, p_window_end: e || null, p_buyer_ref: clean(rawRef, 40) || null, p_note: rawNote.replace(CTRL, ' ').trim().slice(0, 1000) || null, p_kind: sample ? 'sample' : 'order' } };
  }
  var PLAIN = /^[A-Za-z0-9 ,.'’()\-]{3,140}$/;
  function explain(status, message) {   // an honest sentence for a failed call: not applied yet / signed out / a plain server sentence / a generic failure
    if (status === 404 || status === 400 && /could not find the function|PGRST202/i.test(String(message || ''))) return COPY.unavailable;
    if (status === 401) return COPY.expired;
    var m = String(message || '').trim(); if ((status === 403 || status === 400 || status === 422) && PLAIN.test(m) && !/function|schema|relation|column|permission denied|sql/i.test(m)) return m.charAt(0).toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? '' : '.');
    return COPY.failed;
  }
  function today(win) { try { return new win.Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }); } catch (e) { return ''; } }
  function safeHttps(u) { var s = String(u || '').trim(); return /^https:\/\/[^\s<>"']{4,500}$/.test(s) ? s : ''; }
  // ---- network ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  function call(win, name, body, token) {
    var cfg = win.FMW_CONFIG && win.FMW_CONFIG.authProject, f = win.fetch;
    if (!cfg || !cfg.url || !cfg.anonKey || !token || typeof f !== 'function') return Promise.resolve({ ok: false, status: 0 });
    return Promise.resolve().then(function () { return f.call(win, cfg.url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + token }, body: JSON.stringify(body || {}) }); })
      .then(function (r) {
        return (typeof r.text === 'function' ? r.text() : Promise.resolve('')).then(function (t) { var d = null; try { d = t ? JSON.parse(t) : null; } catch (e) { d = null; }
          return r.ok ? { ok: true, status: r.status, data: d } : { ok: false, status: r.status, message: d && (d.message || d.error) || '' }; }, function () { return { ok: r.ok, status: r.status, data: null }; });
      }, function () { return { ok: false, status: 0 }; });
  }
  // ---- the page -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  function tierTable(doc, it) {
    var t = tiersOf(it); if (!t.length) return null;
    var box = el(doc, 'div', 'wpo-tiers'); box.appendChild(el(doc, 'p', 'muted', COPY.tiers)); var ul = el(doc, 'ul');
    t.forEach(function (x) { ul.appendChild(el(doc, 'li', null, COPY.tierRow(x.min_cases, money(x.unit_price)))); }); box.appendChild(ul); return box;
  }
  function mount(doc, box, listing, win) {
    win = win || root; var CFG = win.FMW_CONFIG;
    if (!CFG || CFG.wholesaleOrders !== true || !box) return Promise.resolve(false);
    var store = function () { try { return win.sessionStorage || null; } catch (e) { return null; } };
    var token = win.FMW_SESSION && typeof win.FMW_SESSION.token === 'function' ? win.FMW_SESSION.token() : null;
    var license = String(listing && listing.license || '').trim().toUpperCase();
    if (!token) { try { var s0 = store(); if (s0) s0.removeItem(KEY); } catch (e) { /* nothing to clear */ } return Promise.resolve(false); }   // signed out: no cart is kept
    if (!LIC.test(license)) return Promise.resolve(false);
    var cart = emptyCart(); try { var s1 = store(); if (s1) cart = cleanCart(JSON.parse(s1.getItem(KEY))); } catch (e) { cart = emptyCart(); }
    function save() { try { var s = store(); if (s) { if (count(cart)) s.setItem(KEY, JSON.stringify(cart)); else s.removeItem(KEY); } } catch (e) { /* memory only */ } }
    return call(win, 'fmw_wholesale_catalog2', { p_license: license, p_limit: 100, p_offset: 0 }, token).then(function (r) {
      var d = r.ok ? r.data : null;
      if (!d || d.can_po !== true || !Array.isArray(d.items)) return false;   // not a distributor that takes POs, not a verified retailer, or the function is not there yet: the plain catalog stays as it is
      var name = clean(listing && listing.name, 120) || license, sec = el(doc, 'section', 'card wholesale-po'); sec.setAttribute('data-card', 'wholesale-po');
      var old = box.querySelector ? box.querySelector('[data-card="wholesale-catalog"]') : null; if (old && old.parentNode) old.parentNode.removeChild(old);   // this card replaces the read-only catalog
      sec.appendChild(el(doc, 'h2', null, COPY.title + ' (' + (typeof d.total === 'number' ? d.total : d.items.length) + ')'));
      var list = el(doc, 'div', 'wpo-items'), cartBox = el(doc, 'div', 'wpo-cart'), say = el(doc, 'p', 'muted'); say.setAttribute('role', 'status'); say.setAttribute('aria-live', 'polite');
      d.items.filter(function (x) { return x && typeof x.title === 'string' && typeof x.id === 'string' && UUID.test(x.id) && x.in_stock !== false; }).forEach(function (it) {
        var row = el(doc, 'div', 'wpo-item'); row.setAttribute('data-item', it.id);
        row.appendChild(el(doc, 'h3', null, clean(it.title, 120)));
        var facts = []; if (int(it.case_pack)) facts.push(COPY.caseOf(int(it.case_pack), clean(it.unit, 24))); facts.push(COPY.moq(minCases(it, false)));
        if (int(it.available_cases) !== null) facts.push(COPY.avail(int(it.available_cases)));
        var p = unitPrice(it, minCases(it, false)); facts.push(it.price_on_request === true || p === null ? COPY.priceOnRequest : COPY.perUnit(money(p)));
        if (it.samples_ok === true) facts.push(COPY.samplesOk);
        row.appendChild(el(doc, 'p', 'muted', facts.join(' · '))); var tt = tierTable(doc, it); if (tt) row.appendChild(tt);
        var coa = safeHttps(it.coa_url); if (coa) { var a = el(doc, 'a', 'wpo-coa', COPY.coa); a.href = coa; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; row.appendChild(a); }
        var lab = el(doc, 'label', 'wpo-step'), st = el(doc, 'input'); st.type = 'number'; st.min = String(minCases(it, false)); st.max = String(maxCases(it)); st.step = '1'; st.value = String(minCases(it, false)); st.setAttribute('inputmode', 'numeric');
        lab.appendChild(el(doc, 'span', null, COPY.cases)); lab.appendChild(st); row.appendChild(lab);
        var btn = el(doc, 'button', 'btn ghost', COPY.add); btn.type = 'button'; btn.setAttribute('aria-label', COPY.add + ': ' + clean(it.title, 120));
        btn.addEventListener('click', function () {
          var n = int(st.value), lo = minCases(it, false), hi = maxCases(it);
          if (n === null || n < lo) { say.textContent = COPY.belowMin(clean(it.title, 120), lo); return; } if (n > hi) { say.textContent = COPY.aboveAvail(clean(it.title, 120), hi); return; }
          if (add(cart, license, name, it, n)) { save(); say.textContent = COPY.added; drawCart(); } else say.textContent = COPY.tooMany;
        });
        row.appendChild(btn); list.appendChild(row);
      });
      if (!list.firstChild) list.appendChild(el(doc, 'p', 'muted', 'This business has not listed catalog items yet.'));
      sec.appendChild(list); sec.appendChild(say); sec.appendChild(cartBox); box.appendChild(sec);
      function drawCart() {
        while (cartBox.firstChild) cartBox.removeChild(cartBox.firstChild);
        var keys = Object.keys(cart.sellers); cartBox.appendChild(el(doc, 'h3', null, COPY.cartTitle));
        if (!keys.length) { cartBox.appendChild(el(doc, 'p', 'muted', COPY.cartEmpty)); return; }
        keys.forEach(function (lic) { cartBox.appendChild(groupView(lic, cart.sellers[lic])); });
      }
      function groupView(lic, g) {
        var wrap = el(doc, 'div', 'wpo-group'); wrap.setAttribute('data-seller', lic);
        wrap.appendChild(el(doc, 'h4', null, g.name)); var ul = el(doc, 'ul', 'wpo-lines');
        g.items.forEach(function (it) {
          var li = el(doc, 'li'), e = lineEstimate(it, it.cases);
          li.appendChild(el(doc, 'span', 'wpo-line-t', it.title + ' · ' + it.cases + (it.cases === 1 ? ' case' : ' cases') + (e === null ? '' : ' · ' + money(e))));
          var minus = el(doc, 'button', 'btn ghost small', '−'), plus = el(doc, 'button', 'btn ghost small', '+'), rm = el(doc, 'button', 'btn ghost small', COPY.remove);
          [minus, plus, rm].forEach(function (b) { b.type = 'button'; });
          minus.setAttribute('aria-label', 'One case fewer: ' + it.title); plus.setAttribute('aria-label', 'One case more: ' + it.title); rm.setAttribute('aria-label', COPY.remove + ': ' + it.title);
          minus.addEventListener('click', function () { setCases(cart, lic, it.id, Math.max(it.cases - 1, 0)); save(); drawCart(); });
          plus.addEventListener('click', function () { setCases(cart, lic, it.id, Math.min(it.cases + 1, maxCases(it))); save(); drawCart(); });
          rm.addEventListener('click', function () { setCases(cart, lic, it.id, 0); save(); drawCart(); });
          li.appendChild(minus); li.appendChild(plus); li.appendChild(rm); ul.appendChild(li);
        });
        wrap.appendChild(ul); var go = el(doc, 'button', 'btn', COPY.continue); go.type = 'button';
        go.addEventListener('click', function () { go.hidden = true; wrap.appendChild(form(lic, g, wrap, go)); });
        wrap.appendChild(go); return wrap;
      }
      function form(lic, g, wrap, go) {
        var f = el(doc, 'form', 'wpo-form'); f.setAttribute('novalidate', 'novalidate'); f.appendChild(el(doc, 'h4', null, COPY.request));
        function field(label, tag, attrs) { var w = el(doc, 'label', 'field'), i = el(doc, tag === 'textarea' ? 'textarea' : 'input'); if (tag !== 'textarea') i.type = tag || 'text'; Object.keys(attrs || {}).forEach(function (k) { i.setAttribute(k, attrs[k]); }); w.appendChild(el(doc, 'span', null, label)); w.appendChild(i); f.appendChild(w); return i; }
        f.appendChild(el(doc, 'p', null, COPY.window)); var t0 = today(win), from = field(COPY.from, 'date', { min: t0 }), to = field(COPY.to, 'date', { min: t0 });
        var tl = el(doc, 'label', 'field'), sel = el(doc, 'select'); sel.setAttribute('name', 'terms'); TERMS.forEach(function (t) { var o = el(doc, 'option', null, t[1]); o.value = t[0]; sel.appendChild(o); });
        tl.appendChild(el(doc, 'span', null, COPY.terms)); tl.appendChild(sel); f.appendChild(tl); f.appendChild(el(doc, 'p', 'muted', COPY.termsLine));
        var tn = field(COPY.termsNote, 'text', { maxlength: '200' }), ref = field(COPY.ref, 'text', { maxlength: '40' }), note = field(COPY.note, 'textarea', { maxlength: '1000', rows: '3' });
        var sw = el(doc, 'label', 'check'), sm = el(doc, 'input'); sm.type = 'checkbox'; sm.setAttribute('name', 'sample'); sw.appendChild(sm); sw.appendChild(el(doc, 'span', null, COPY.sample)); f.appendChild(sw); f.appendChild(el(doc, 'p', 'muted', COPY.sampleHelp));
        var sum = el(doc, 'div', 'wpo-summary'); f.appendChild(sum);
        var mine = null;   // the signed-in business's own license number, from the server's own account answer (shown in the summary; the server records it from the account, never from this page)
        function drawSum() {
          while (sum.firstChild) sum.removeChild(sum.firstChild); sum.appendChild(el(doc, 'h5', null, COPY.summary));
          sum.appendChild(el(doc, 'p', null, COPY.seller + ': ' + lic)); sum.appendChild(el(doc, 'p', null, COPY.you + ': ' + (mine || COPY.youUnknown)));
          var e = estimate(g.items.map(function (x) { return Object.assign({}, x); })); sum.appendChild(el(doc, 'p', null, e.complete ? COPY.estimate + ' ' + money(e.total) : COPY.estimateNone));
        }
        drawSum();
        try { if (win.FMW_AUTH && win.FMW_AUTH.myAccount) win.FMW_AUTH.myAccount(token).then(function (a) { if (a && a.known && a.license && /^[A-Za-z0-9-]{4,24}$/.test(a.license.number)) { mine = a.license.number; drawSum(); } }, function () {}); } catch (e) { /* the line stays "recorded from your account" */ }
        var msg = el(doc, 'p', 'muted'); msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite'); var submit = el(doc, 'button', 'btn', COPY.send); submit.type = 'submit';
        var back = el(doc, 'button', 'btn ghost', COPY.cancel); back.type = 'button'; back.addEventListener('click', function () { if (f.parentNode) f.parentNode.removeChild(f); go.hidden = false; });
        f.appendChild(submit); f.appendChild(back); f.appendChild(msg); var busy = false;
        f.addEventListener('submit', function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault(); if (busy) return;
          var p = plan(lic, g, { terms: sel.value, from: from.value, to: to.value, termsNote: tn.value, ref: ref.value, note: note.value, sample: sm.checked === true }, today(win));
          if (!p.ok) { msg.textContent = p.error; return; }
          busy = true; submit.setAttribute('disabled', 'disabled'); submit.textContent = COPY.sending; msg.textContent = '';
          var tk = win.FMW_SESSION && typeof win.FMW_SESSION.token === 'function' ? win.FMW_SESSION.token() : null;
          call(win, 'fmw_po_place', p.body, tk).then(function (r) {
            busy = false; submit.removeAttribute('disabled'); submit.textContent = COPY.send;
            if (!r.ok) { msg.textContent = explain(r.status, r.message); return; }
            var po = r.data && typeof r.data.po_number === 'string' && /^[A-Z0-9-]{6,40}$/.test(r.data.po_number) ? r.data.po_number : '';
            dropSeller(cart, lic); save(); drawCart(); say.textContent = po ? COPY.sent(po) : COPY.sentNoNumber;
          });
        });
        return f;
      }
      drawCart(); return true;
    });
  }
  var api = { mount: mount, plan: plan, explain: explain, add: add, setCases: setCases, dropSeller: dropSeller, count: count, cleanCart: cleanCart, emptyCart: emptyCart, estimate: estimate, lineEstimate: lineEstimate, unitPrice: unitPrice,
    tiersOf: tiersOf, minCases: minCases, maxCases: maxCases, TERMS: TERMS, COPY: COPY, KEY: KEY, call: call };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_WHOLESALE_CART = api;
})(typeof window !== 'undefined' ? window : globalThis);
