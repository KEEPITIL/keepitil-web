// Dashboard "Partners" tab (site.json "partners", default false): "Where to find us" for a non-retail listing (cultivator, manufacturer, distributor, lab, brand) and the requests screen for a retailer.
// Built against the W25 draft RPCs (docs/proposed/migrations/W25_partner_retailers.DRAFT.sql: fmw.partner_search / partner_request / partner_list / partner_incoming / partner_respond / partner_remove).
// A partner shows on the public listing only when BOTH sides confirm: the non-retail owner asks (this tab), the retailer accepts here in its own dashboard. Until the migration is applied the probe fails and the tab is not
// drawn at all. Owner / manager write; an editor only reads. textContent only, no storage, no network of its own (every call goes through ctx.rpc, the dashboard's authenticated RPC helper).
(function (root) {
  var COPY = {
    tab: 'Partners', title: 'Where to find us', retailTitle: 'Partner requests',
    note: 'Pick the retailers that carry you. A retailer shows on your public page only after it accepts your request in its own dashboard.',
    retailNote: 'Brands, growers and distributors that want to list you as a place to find them. Accept to appear on their public page; decline and nothing is shown.',
    searchLabel: 'Find a retailer by name or license number', searchGo: 'Search', searchShort: 'Type at least 3 letters or a license number.', none: 'No retailers found.', ask: 'Ask to partner', asked: 'Request sent.',
    st: { none: '', pending: 'Waiting for the retailer', accepted: 'Live on your page', declined: 'Declined' },
    mine: 'Your partner retailers', noneYet: 'No partner retailers yet.', remove: 'Remove', removed: 'Removed.', declinedNote: 'This retailer declined. Only the retailer can change that.',
    inbox: 'Requests to you', inboxNone: 'No requests.', accept: 'Accept', decline: 'Decline', stopShowing: 'Stop showing', accepted: 'Accepted.', declinedDone: 'Declined.',
    readOnly: 'Only an owner or manager can change partners.', loading: 'Loading…', unavailable: 'Could not load partners. Try again in a moment.', fail: 'Could not do that. Try again.'
  };
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var LIC = /^[A-Za-z0-9-]{4,24}$/, ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, STATUS = ['pending', 'accepted', 'declined'];
  function str(v, n) { return typeof v === 'string' ? v.slice(0, n) : ''; }
  function cleanRows(a) { return (Array.isArray(a) ? a : []).filter(function (r) { return r && typeof r.id === 'string' && ID.test(r.id) && typeof r.license === 'string' && LIC.test(r.license) && STATUS.indexOf(r.status) >= 0; }).slice(0, 100).map(function (r) { return { id: r.id, license: r.license, name: str(r.name, 120) || 'this business', status: r.status }; }); }
  function cleanFound(a) { return (Array.isArray(a) ? a : []).filter(function (r) { return r && typeof r.license === 'string' && LIC.test(r.license); }).slice(0, 10).map(function (r) { return { license: r.license, name: str(r.name, 120) || 'this business', city: str(r.city, 60), status: STATUS.indexOf(r.status) >= 0 ? r.status : 'none' }; }); }
  function isRetail(biz) { return !!(biz && biz.caps && biz.caps.consumer_menu === true); }
  function isNonRetail(biz) { return !!(biz && biz.caps && biz.caps.consumer_menu !== true && (biz.caps.wholesale === true || biz.caps.brand === true || biz.caps.lab === true)); }
  function mount(doc, panel, ctx) {
    var role = ctx.biz && ctx.biz.role, canEdit = role === 'owner' || role === 'manager', nonRetail = isNonRetail(ctx.biz), retail = isRetail(ctx.biz);
    var say = el(doc, 'p', 'muted'); say.setAttribute('role', 'status'); say.setAttribute('aria-live', 'polite');
    function why(r) { return (ctx.why ? ctx.why(r, COPY.fail) : COPY.fail); }
    function sec(title, note) { var s = el(doc, 'section', 'card'); s.appendChild(el(doc, 'h2', null, title)); if (note) s.appendChild(el(doc, 'p', 'muted', note)); panel.appendChild(s); return s; }
    function row(name, lic, status) { var r = el(doc, 'div', 'biz-menu-row'), t = el(doc, 'div', 'biz-menu-txt'); t.appendChild(el(doc, 'p', null, name)); t.appendChild(el(doc, 'p', 'muted', lic.toUpperCase() + (status ? ' · ' + status : ''))); r.appendChild(t); return r; }
    function btn(label, act, fn) { var b = el(doc, 'button', 'btn ghost', label); b.type = 'button'; b.setAttribute('data-act', act); b.addEventListener('click', fn); return b; }
    if (nonRetail) {
      var s1 = sec(COPY.title, COPY.note), list = el(doc, 'div'), found = el(doc, 'div');
      if (canEdit) {
        var f = el(doc, 'form'), lab = el(doc, 'label', 'field'), q = el(doc, 'input'); q.type = 'search'; q.name = 'partner-q'; q.setAttribute('maxlength', '60'); q.setAttribute('autocomplete', 'off');
        lab.appendChild(el(doc, 'span', null, COPY.searchLabel)); lab.appendChild(q); f.appendChild(lab);
        var go = el(doc, 'button', 'btn', COPY.searchGo); go.type = 'submit'; go.setAttribute('data-act', 'partner-search'); f.appendChild(go); s1.appendChild(f); s1.appendChild(found);
        f.addEventListener('submit', function (e) {
          if (e && e.preventDefault) e.preventDefault(); found.textContent = ''; var v = String(q.value || '').trim(); if (v.length < 3) { say.textContent = COPY.searchShort; return; }
          say.textContent = ''; Promise.resolve(ctx.rpc('partner_search', { p_q: v })).then(function (r) {
            if (!(r && r.ok)) { say.textContent = why(r); return; } var rows = cleanFound(r.data); if (!rows.length) { found.appendChild(el(doc, 'p', 'muted', COPY.none)); return; }
            rows.forEach(function (x) {
              var rw = row(x.name, x.license, x.city ? x.city + (COPY.st[x.status] ? ' · ' + COPY.st[x.status] : '') : COPY.st[x.status]);
              if (x.status === 'none') rw.appendChild(btn(COPY.ask, 'partner-ask', function () { Promise.resolve(ctx.rpc('partner_request', { p_license: x.license })).then(function (z) { say.textContent = z && z.ok ? COPY.asked : why(z); if (z && z.ok) { found.textContent = ''; load(); } }); }));
              found.appendChild(rw);
            });
          });
        });
      } else s1.appendChild(el(doc, 'p', 'muted', COPY.readOnly));
      var s2 = sec(COPY.mine); s2.appendChild(list);
      var load = function () {
        list.textContent = ''; list.appendChild(el(doc, 'p', 'muted', COPY.loading));
        Promise.resolve(ctx.rpc('partner_list', {})).then(function (r) {
          list.textContent = ''; if (!(r && r.ok)) { list.appendChild(el(doc, 'p', 'muted', COPY.unavailable)); return; }
          var rows = cleanRows(r.data); if (!rows.length) { list.appendChild(el(doc, 'p', 'muted', COPY.noneYet)); return; }
          rows.forEach(function (x) {
            var rw = row(x.name, x.license, COPY.st[x.status]); if (x.status === 'declined') rw.appendChild(el(doc, 'p', 'muted', COPY.declinedNote));
            else if (canEdit) rw.appendChild(btn(COPY.remove, 'partner-remove', function () { Promise.resolve(ctx.rpc('partner_remove', { p_id: x.id })).then(function (z) { say.textContent = z && z.ok ? COPY.removed : why(z); load(); }); }));
            list.appendChild(rw);
          });
        });
      };
      load();
    }
    if (retail) {
      var s3 = sec(nonRetail ? COPY.inbox : COPY.retailTitle, COPY.retailNote), inbox = el(doc, 'div'); s3.appendChild(inbox);
      var loadIn = function () {
        inbox.textContent = ''; inbox.appendChild(el(doc, 'p', 'muted', COPY.loading));
        Promise.resolve(ctx.rpc('partner_incoming', {})).then(function (r) {
          inbox.textContent = ''; if (!(r && r.ok)) { inbox.appendChild(el(doc, 'p', 'muted', COPY.unavailable)); return; }
          var rows = cleanRows(r.data); if (!rows.length) { inbox.appendChild(el(doc, 'p', 'muted', COPY.inboxNone)); return; }
          rows.forEach(function (x) {
            var rw = row(x.name, x.license, x.status === 'pending' ? COPY.st.pending.replace('Waiting for the retailer', 'Waiting for you') : x.status === 'accepted' ? 'Live on their page' : COPY.st.declined);
            if (canEdit) {
              var answer = function (yes) { return function () { Promise.resolve(ctx.rpc('partner_respond', { p_id: x.id, p_accept: yes })).then(function (z) { say.textContent = z && z.ok ? (yes ? COPY.accepted : COPY.declinedDone) : why(z); loadIn(); }); }; };
              if (x.status !== 'accepted') rw.appendChild(btn(COPY.accept, 'partner-accept', answer(true)));
              if (x.status !== 'declined') rw.appendChild(btn(x.status === 'accepted' ? COPY.stopShowing : COPY.decline, 'partner-decline', answer(false)));
            }
            inbox.appendChild(rw);
          });
        });
      };
      loadIn(); if (!canEdit && !nonRetail) s3.appendChild(el(doc, 'p', 'muted', COPY.readOnly));
    }
    panel.appendChild(say);
  }
  // the tab exists only when the flag is on and the server answers (the W25 migration is applied)
  function probe(rpc, win, biz) {
    var cfg = (win && win.FMW_CONFIG) || root.FMW_CONFIG; if (!(cfg && cfg.partners === true)) return Promise.resolve(false);
    return Promise.resolve(rpc('partner_list', {})).then(function (r) { return !!(r && r.ok && Array.isArray(r.data)); });
  }
  var list = root.FMW_DASHBOARD_TABS = root.FMW_DASHBOARD_TABS || [];
  list.push({ key: 'partners', label: COPY.tab, roles: ['owner', 'manager', 'editor'], when: function (biz) { return isNonRetail(biz) || isRetail(biz); }, probe: probe, mount: mount });
  var api = { probe: probe, mount: mount, cleanRows: cleanRows, cleanFound: cleanFound, COPY: COPY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_PARTNERS = api;
})(typeof window !== 'undefined' ? window : globalThis);
