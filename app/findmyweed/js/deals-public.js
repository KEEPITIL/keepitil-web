// PUBLIC DEALS (Find My Weed): the /deals/ page (the home's Deals row is plain markup linking to it, no request). Reads ONE public RPC, public.fmw_public_deals (docs/proposed/migrations/WD1_public_deals_all.DRAFT.sql):
// the current, PUBLISHED deals of approved, live licenses, with the business name and license. Until that function is applied the call fails and both places show the honest empty state ("No deals right now.").
// The page applies the same rules as the listing page: no hidden / unpublished deal, no BOGO, no "free" offer (the shared js/free-offer.js rule, resolved when used, FAIL CLOSED), dates in Pacific time
// ("Until Dec 20", the shared FMW_RETAIL.untilText; the home row shows no date). Text goes in with textContent only; a link is a same-site listing page; no storage, no tracker, nothing written.
(function (root) {
  var LIC = /^[A-Z0-9][A-Z0-9-]{5,23}$/;
  var COPY = {
    title: 'Offers', homeTitle: 'Offers', all: 'See all offers', none: 'No offers right now.', noneHome: 'No offers right now. Check back soon.',
    at: function (name) { return 'at ' + name; }, note: 'Offers are posted by the licensed businesses themselves and may change. Find My Weed sells nothing: check the details with the business. 21+ only.', view: 'View listing',
    back: 'Back to Find My Weed'
  };
  function t(v, n) { return typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, n) : ''; }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // the one shared rule (js/free-offer.js), resolved when USED; missing = the old plain word check (fail CLOSED: a free-word deal is dropped, never shown)
  function freeDeal(d) { var F = root.FMW_FREE; if (!F && typeof require === 'function') { try { F = require('./free-offer.js'); } catch (e) { F = null; } }
    return F && typeof F.dealIsFree === 'function' ? F.dealIsFree(d) : /(^|[^\w-])free\b/i.test(String((d && d.title) || '') + ' ' + String((d && d.detail) || '')); }
  function bogo(d) { return String(d.kind || '') === 'bogo' || /\b(bogo|buy one,? get one)\b/i.test(String(d.title || '') + ' ' + String(d.detail || '')); }
  function ms(s) { return typeof s === 'string' && s ? Date.parse(s) : NaN; }
  // rows -> the deals we may show: well formed, published, hidden never, inside its dates, no BOGO, no free offer; featured first (stable); at most `max`
  function clean(r, now, max) {
    var rows = r && Array.isArray(r.deals) ? r.deals : [], n = (now instanceof Date ? now : new Date()).getTime();
    return rows.map(function (d, i) { return { d: d, i: i }; }).filter(function (x) {
      var d = x.d; if (!d || typeof d !== 'object' || d.published === false || d.hidden === true) return false;
      if (!t(d.title, 120) || typeof d.license !== 'string' || !LIC.test(d.license.toUpperCase())) return false;
      var a = ms(d.starts_at), b = ms(d.ends_at); if (!isNaN(a) && a > n) return false; if (!isNaN(b) && b < n) return false;
      return !bogo(d) && !freeDeal(d);
    }).sort(function (a, b) { return ((b.d.featured === true ? 1 : 0) - (a.d.featured === true ? 1 : 0)) || a.i - b.i; }).slice(0, max || 24).map(function (x) {
      var d = x.d; return { license: d.license.toUpperCase(), business: t(d.business, 120), title: t(d.title, 120), detail: t(d.detail, 300), ends: typeof d.ends_at === 'string' ? d.ends_at : '', featured: d.featured === true };
    });
  }
  function enabled(win) { var c = win && win.FMW_CONFIG, p = c && c.authProject; return !!(c && c.deals === true && p && p.url && p.anonKey && typeof win.fetch === 'function'); }
  function load(win, limit) {
    if (!enabled(win)) return Promise.resolve(null);
    var cfg = win.FMW_CONFIG.authProject;
    return Promise.resolve().then(function () { return win.fetch.call(win, cfg.url + '/rest/v1/rpc/fmw_public_deals', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey }, body: JSON.stringify({ p_limit: limit || 24, p_offset: 0 }) }); })
      .then(function (r) { return r && r.ok ? r.json() : null; }).then(function (j) { return j && typeof j === 'object' && !Array.isArray(j) ? j : null; }, function () { return null; });
  }
  function until(win, iso, now) { var R = win && win.FMW_RETAIL; return R && typeof R.untilText === 'function' && iso ? R.untilText(iso, now) : ''; }
  function href(win, lic, base) { return (base || '') + '/listing.html?id=' + encodeURIComponent(lic.toLowerCase()); }
  function draw(win, doc, box, rows, o) {
    o = o || {}; while (box.firstChild) box.removeChild(box.firstChild);
    if (!rows.length) { var p = el(doc, 'p', 'muted deals-none', o.home ? COPY.noneHome : COPY.none); p.setAttribute('data-state', 'deals-none'); box.appendChild(p); return; }
    var ul = el(doc, 'ul', o.home ? 'listings hscroll-cards deals-list' : 'deals-list'); var base = (win.FMW_CONFIG && win.FMW_CONFIG.basePath) || '', now = o.now || new Date();
    rows.forEach(function (r) {
      var li = el(doc, 'li', 'card deal-card'); li.setAttribute('data-deal', r.license);
      var a = el(doc, 'a', 'deal-link'); a.href = href(win, r.license, base); a.appendChild(el(doc, 'strong', 'deal-title', r.title)); li.appendChild(a);
      if (r.business) li.appendChild(el(doc, 'p', 'muted deal-biz', COPY.at(r.business)));
      if (!o.home && r.detail) li.appendChild(el(doc, 'p', 'deal-detail', r.detail));
      var u = o.home ? '' : until(win, r.ends, now); if (u) li.appendChild(el(doc, 'p', 'muted deal-until', u));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }
  // /deals/: fills #deals-list; a failed read is the empty state
  function mountPage(win, doc, o) {
    var box = doc.getElementById('deals-list'); if (!box) return Promise.resolve(false);
    return load(win, 48).then(function (j) { draw(win, doc, box, clean(j, new Date(), 48), { now: new Date() }); return true; });
  }
  function auto(win, doc) {
    if (!win || !doc || !doc.body) return;
    var pg = doc.body.getAttribute('data-page'); if (pg === 'deals') mountPage(win, doc);
  }
  var api = { COPY: COPY, clean: clean, enabled: enabled, load: load, draw: draw, mountPage: mountPage, freeDeal: freeDeal, href: href };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else { root.FMW_DEALS_PUBLIC = api; if (root.document) { if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', function () { auto(root, root.document); }); else auto(root, root.document); } }
})(typeof window !== 'undefined' ? window : globalThis);
