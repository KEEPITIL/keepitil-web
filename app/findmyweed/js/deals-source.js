// FMW_DEALS_SOURCE for the listing page's Deals card (js/deals-ui.js): the ACTIVE deals of one license from the public read RPC (public.fmw_listing_deals, P2 + W16),
// as rows deals-ui can check and draw. loadDeals(license) -> Promise of rows; any failure is an empty list (the card then says "No deals right now.").
// The RPC is the server's allowlist (title, detail, kind, dates, picture paths); every row is marked src:'public' so deals-ui applies the public-row rules (kind allowlist + ad copy check).
// Nothing is written, no account is read, no cookie; the anon key is the same public one the rest of the site already sends.
(function (root) {
  function cfgOf(win) { return win && win.FMW_CONFIG && win.FMW_CONFIG.authProject; }
  function shape(license, r) {
    return r && typeof r === 'object' && !Array.isArray(r) ? {
      src: 'public', license: String(license || '').toUpperCase(), status: 'published',
      title: typeof r.title === 'string' ? r.title : '', description: typeof r.detail === 'string' ? r.detail : '', kind: typeof r.kind === 'string' ? r.kind : '',
      startsAt: typeof r.starts_at === 'string' ? r.starts_at : null, endsAt: typeof r.ends_at === 'string' ? r.ends_at : null,
      image: typeof r.image === 'string' ? r.image : null, slots: r.slots && typeof r.slots === 'object' && !Array.isArray(r.slots) ? r.slots : null
    } : null;
  }
  function loadDeals(license, win) {
    win = win || root; var cfg = cfgOf(win), f = win.fetch;
    if (!cfg || !cfg.url || !cfg.anonKey || typeof f !== 'function' || !license) return Promise.resolve([]);
    return Promise.resolve().then(function () {
      return f(cfg.url + '/rest/v1/rpc/fmw_listing_deals', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey }, body: JSON.stringify({ p_license: String(license).toUpperCase() }) });
    }).then(function (r) { return r && r.ok ? r.json() : null; }).then(function (j) {
      return j && Array.isArray(j.deals) ? j.deals.map(function (d) { return shape(license, d); }).filter(Boolean) : [];
    }).catch(function () { return []; });
  }
  var api = { shape: shape, loadDeals: loadDeals };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FMW_DEALS_SOURCE = { loadDeals: function (license) { return loadDeals(license, root); }, shape: shape };
})(typeof window !== 'undefined' ? window : globalThis);
