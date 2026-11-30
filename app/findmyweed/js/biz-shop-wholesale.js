// Dashboard "Shop wholesale" tab (Joe 2026-11-28): for a RETAIL business (caps.consumer_menu), owner or manager. Wholesale catalogs, prices, minimums and lead times are visible only to a signed-in verified retail
// business (the server decides: public.fmw_wholesale_catalog, 42501 otherwise), so this tab is the front door: it explains that and links to the seller directories. No request of its own, no storage, no price here.
(function (root) {
  var COPY = {
    tab: 'Shop wholesale', title: 'Shop wholesale',
    lead: 'Buy from licensed cultivators, manufacturers and distributors. Their catalogs show price (or price on request), unit, minimum order and lead time to verified retail businesses, and only while you are signed in.',
    how: 'Open a seller below, then its listing: the catalog and the wholesale message form are there. Nothing is bought or paid for on Find My Weed.',
    sellers: 'Find a seller', cultivation: 'Cultivation', manufacturing: 'Manufacturing', distribution: 'Distribution'
  };
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function canSee(biz) { return !!(biz && biz.caps && biz.caps.consumer_menu === true); }
  function mount(doc, panel) {
    panel.appendChild(el(doc, 'h2', null, COPY.title)); panel.appendChild(el(doc, 'p', 'dash-lead', COPY.lead)); panel.appendChild(el(doc, 'p', 'muted', COPY.how));
    panel.appendChild(el(doc, 'h3', null, COPY.sellers));
    var row = el(doc, 'div', 'dash-actions'); row.setAttribute('data-act', 'shop-wholesale-links');
    [['cultivation', 'cultivation/'], ['manufacturing', 'manufacturing/'], ['distribution', 'distribution/']].forEach(function (x) { var a = el(doc, 'a', 'btn ghost', COPY[x[0]]); a.href = x[1]; row.appendChild(a); });
    panel.appendChild(row);
  }
  var list = root.FMW_DASHBOARD_TABS = root.FMW_DASHBOARD_TABS || [];
  list.push({ key: 'shop-wholesale', label: COPY.tab, roles: ['owner', 'manager'], when: canSee, mount: mount });
  var api = { COPY: COPY, canSee: canSee, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_SHOP_WHOLESALE = api;
})(typeof window !== 'undefined' ? window : globalThis);
