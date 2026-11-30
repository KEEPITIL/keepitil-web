// Dashboard "Service area" tab (wholesale licenses: distributor, manufacturer, cultivator): tick the California counties the business serves. Built against the W21 draft RPCs
// (docs/proposed/migrations/W21_distributor_territories.DRAFT.sql: fmw.my_territories, fmw.set_my_territories). Until that migration is applied the probe below fails and the tab is not drawn at all (pill row, rail and drawer);
// nothing else on the dashboard is affected. The server holds the county list and is the authority. textContent only, no storage, no network of its own.
(function (root) {
  var COPY = {
    tab: 'Service area', title: 'Service area', note: 'Tick the California counties you serve. Retailers looking for a distributor can see this list on your public page. Only county names are stored.',
    loading: 'Loading…', unavailable: 'Could not load your service area. Try again in a moment.', readOnly: 'Only an owner or manager can change the service area.', save: 'Save service area', saved: 'Saved.', saveFail: 'Could not save. Try again in a moment.',
    count: function (n) { return n === 0 ? 'No counties ticked.' : n + (n === 1 ? ' county ticked.' : ' counties ticked.'); }
  };
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function names(a) { return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string' && x.length > 0 && x.length <= 40; }).slice(0, 100) : []; }
  function clean(data) {
    if (!data || typeof data !== 'object' || data.distribution !== true) return null;   // the tab is for DISTRIBUTION licenses; the server says so (W21 has_distribution)
    var allowed = names(data.allowed); if (!allowed.length) return null;
    return { allowed: allowed, counties: names(data.counties).filter(function (c) { return allowed.indexOf(c) >= 0; }) };
  }
  function mount(doc, panel, ctx) {
    var role = ctx.biz && ctx.biz.role, canEdit = role === 'owner' || role === 'manager';
    panel.appendChild(el(doc, 'h2', null, COPY.title)); panel.appendChild(el(doc, 'p', 'muted', COPY.note));
    var box = el(doc, 'div'), say = el(doc, 'p', 'muted'); say.setAttribute('role', 'status'); say.setAttribute('aria-live', 'polite');
    panel.appendChild(box); panel.appendChild(say); box.appendChild(el(doc, 'p', 'muted', COPY.loading));
    Promise.resolve(ctx.rpc('my_territories', {})).then(function (r) {
      box.textContent = '';
      var d = r && r.ok ? clean(r.data) : null;
      if (!d) { box.appendChild(el(doc, 'p', 'muted', COPY.unavailable)); return; }
      var fs = el(doc, 'fieldset', 'dash-flat'), boxes = [], total = el(doc, 'p', 'muted', COPY.count(d.counties.length));
      d.allowed.forEach(function (c) {
        var lab = el(doc, 'label', 'check'), cb = el(doc, 'input'); cb.type = 'checkbox'; cb.setAttribute('data-county', c); cb.checked = d.counties.indexOf(c) >= 0; if (!canEdit) cb.setAttribute('disabled', 'disabled');
        cb.addEventListener('change', function () { total.textContent = COPY.count(boxes.filter(function (b) { return b.checked; }).length); });
        lab.appendChild(cb); lab.appendChild(el(doc, 'span', null, ' ' + c)); fs.appendChild(lab); boxes.push(cb);
      });
      box.appendChild(fs); box.appendChild(total);
      if (!canEdit) { box.appendChild(el(doc, 'p', 'muted', COPY.readOnly)); return; }
      var btn = el(doc, 'button', 'btn', COPY.save); btn.type = 'button'; btn.setAttribute('data-act', 'territories-save'); box.appendChild(btn);
      btn.addEventListener('click', function () {
        var pick = boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.getAttribute('data-county'); });
        btn.setAttribute('disabled', 'disabled'); say.textContent = '';
        Promise.resolve(ctx.rpc('set_my_territories', { p_counties: pick })).then(function (x) { btn.removeAttribute('disabled'); say.textContent = x && x.ok ? COPY.saved : COPY.saveFail; });
      });
    });
  }
  // the tab exists only when the server answers my_territories with a usable list
  function probe(rpc, win) { var cfg = (win && win.FMW_CONFIG) || root.FMW_CONFIG; if (!(cfg && cfg.territories === true)) return Promise.resolve(false); return Promise.resolve(rpc('my_territories', {})).then(function (r) { return !!(r && r.ok && clean(r.data)); }, function () { return false; }); }
  var list = root.FMW_DASHBOARD_TABS = root.FMW_DASHBOARD_TABS || [];
  list.push({ key: 'territories', label: COPY.tab, roles: ['owner', 'manager', 'editor'], when: function (biz) { return !!(biz && biz.caps && biz.caps.wholesale); }, probe: probe, mount: mount });
  var api = { probe: probe, mount: mount, clean: clean, COPY: COPY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_TERRITORIES = api;
})(typeof window !== 'undefined' ? window : globalThis);
