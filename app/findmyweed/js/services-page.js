// The public Services pages (site.json "services", default false; nothing is drawn while it is off or while there is nothing to show):
//   mountDetail  - listing.html?svc=<slug>: one approved listing (name, about, service types, area, website and social links, a Contact button). Never a menu, cart, order, price or license badge.
//   mountList    - the Services section at the top of /services/: the approved listings as cards. With NONE approved the section stays hidden: no heading, no "coming soon".
// Everything comes from the public readers (fixed allow-list, approved + live owners only). Text with textContent only.
(function (root) {
  var K = root.FMW_SERVICES_COPY || (typeof require === 'function' ? require('./services-copy.js') : null);
  var SVC = function () { return root.FMW_SERVICES || (typeof require === 'function' ? require('./services.js') : null); };
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // true when this page is a Services listing page (so pages.js stops); false leaves the normal listing page alone
  function mountDetail(win, doc, box, back, slug, o) {
    o = o || {}; if (!SVC().on(win) || !SVC().SLUG.test(String(slug || ''))) return false;
    if (back && o.allHref) { back.href = o.allHref; if (back.textContent !== undefined) back.textContent = K.page.back; }
    while (box.firstChild) box.removeChild(box.firstChild);
    var wait = el(doc, 'p', 'muted', K.page.loading); box.appendChild(wait);
    SVC().one(win, slug).then(function (s) {
      while (box.firstChild) box.removeChild(box.firstChild);
      if (!s) { doc.title = K.page.notFound + ' · Find My Weed'; var h = el(doc, 'h1', 'name', K.page.notFound); box.appendChild(h); return; }
      doc.title = s.name + ' · Find My Weed';
      box.appendChild(SVC().detail(doc, s, win));
    });
    return true;
  }
  // host: an empty hidden element (the page template carries it). Shown only when at least one listing comes back.
  function mountList(win, doc, host) {
    if (!host || !SVC().on(win)) return Promise.resolve(0);
    return SVC().list(win, {}).then(function (rows) {
      if (!rows.length) { host.hidden = true; return 0; }
      while (host.firstChild) host.removeChild(host.firstChild);
      host.appendChild(el(doc, 'h2', null, K.page.heading)); host.appendChild(el(doc, 'p', 'muted', K.page.intro));
      var ul = el(doc, 'ul', 'svc-cards'); rows.forEach(function (s) { ul.appendChild(SVC().card(doc, s, win)); }); host.appendChild(ul);
      host.hidden = false; return rows.length;
    });
  }
  function boot(win, doc) { var h = doc && doc.getElementById && doc.getElementById('svc-list'); if (h) mountList(win, doc, h); }
  var api = { mountDetail: mountDetail, mountList: mountList, boot: boot };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FMW_SERVICES_PAGE = api; if (root.document) { if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', function () { boot(root, root.document); }); else boot(root, root.document); } }
})(typeof window !== 'undefined' ? window : globalThis);
