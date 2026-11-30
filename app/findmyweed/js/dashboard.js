// Business dashboard for an approved account. The server (fmw.my_business and the write RPCs) decides what a role and a
// license type may change. This file only draws that answer. Text goes in with textContent. Nothing here takes a payment.
(function (root) {
  var RETAIL = ['Flower', 'Pre-rolls', 'Vapes', 'Edibles', 'Concentrates', 'Tinctures', 'Topicals', 'Accessories', 'Seeds/Clones'];
  var WHOLESALE = ['Bulk flower', 'Trim', 'Genetics', 'White label', 'Co-packing', 'Distribution'];
  var LABELS = { overview: 'Overview', profile: 'Profile', photos: 'Photos & logo', catalog: 'Inventory / services', deals: 'Deals & promos', inquiries: 'Inquiries', team: 'Team', verification: 'License', account: 'Account settings' };
  // One icon set for every dashboard tab: inline SVG paths on a 24 grid, drawn with currentColor (stroke 2, round), sized by css/fmw.css (.dash-ico). No image request.
  var DICON = {
    overview: 'M3 11 12 4l9 7v9h-6v-6H9v6H3z', profile: 'M4 9h16l-1.5-5h-13zM5 9v11h14V9M9 20v-6h6v6', photos: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M8.5 9.5h.01',
    catalog: 'M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10', deals: 'M3 3h8l10 10-8 8L3 11zM7.5 7.5h.01', inquiries: 'M3 5h18v14H3zM3 6l9 7 9-7',
    team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20c0-3.5 3-6 7-6s7 2.5 7 6M17 5a3 3 0 0 1 0 6M19 14c2 .7 3 2.6 3 6',
    verification: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5', account: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1.5-2-3.5-2.3.8-1.7-1L14.5 4h-4L10 6.8l-1.7 1L6 7 4 10.5 6 12l-2 1.5L6 17l2.3-.8 1.7 1.2.5 2.6h4l.5-2.6 1.7-1.2 2.3.8 2-3.5z',
    stats: 'M4 20V10M10 20V4M16 20v-7M22 20H2', reviews: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4l-5.5 2.9 1-6.2L3 9.7l6.2-.9z', hours: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    events: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5', 'csv-import': 'M12 4v11M7 10l5 5 5-5M4 20h16', placements: 'M3 5h18v6H3zM3 15h10v4H3z', capabilities: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6',
    territories: 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', orders: 'M6 8h12l-1 12H7zM9 8a3 3 0 0 1 6 0', preview: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', collabs: 'M8 15a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM16 17a4 4 0 1 1 0-8 4 4 0 0 1 0 8z', 'api-keys': 'M8 15a4 4 0 1 1 3.5-6H21v3h-3v3h-3v-3h-3.5A4 4 0 0 1 8 15z'
  };
  function tabIcon(doc, tab) {
    if (typeof doc.createElementNS !== 'function') return null;
    var NS = 'http://www.w3.org/2000/svg', s = doc.createElementNS(NS, 'svg'), p = doc.createElementNS(NS, 'path');
    s.setAttribute('class', 'dash-ico'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    p.setAttribute('d', DICON[tab] || 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'); s.appendChild(p); return s;
  }
  function panelsFor(role, caps) {
    var c = caps || {}, out = ['overview'];
    if (role === 'owner' || role === 'manager') out.push('profile');
    out.push('photos');
    if (c.consumer_menu || c.wholesale || c.lab || c.events || c.brand) out.push('catalog');
    if (c.deals) out.push('deals');
    out.push('inquiries', 'verification');
    if (role === 'owner' || role === 'manager') out.splice(out.length - 1, 0, 'team');
    return out;
  }
  function catalogTitle(caps) {
    var c = caps || {};
    if (c.consumer_menu && c.wholesale) return 'Menu and wholesale catalog';
    if (c.consumer_menu) return 'Menu';
    if (c.wholesale) return 'Wholesale catalog';
    if (c.lab) return 'Testing services';
    if (c.events) return 'Events';
    if (c.brand) return 'Where to buy';
    return 'Inventory / services';
  }
  function httpsUrl(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (s.length > 300 || !/^https:\/\//i.test(s)) return null;
    try {
      var u = new URL(s);
      if (u.protocol !== 'https:' || u.username || u.password || u.hostname.indexOf('.') < 0) return null;
      return u.href;
    } catch (e) { return null; }
  }
  // EXTRA TABS (an extension point, so a new tab can live in its own file): FMW_DASHBOARD.registerTab(key, label, mountFn(doc, panel, ctx), roles?) or, before this file loads, window.FMW_DASHBOARD_TABS = [{ key, label (text, or a function of FMW_COPY), roles, mount }].
  // ctx = { win, biz, token, rpc(name, body) -> Promise<{ ok, data, status, message }>, why(r, fallback) }. A tab is added for the roles it names (default: every role) just before the License tab; it never replaces a built-in tab.
  var BUILTIN = ['overview', 'profile', 'photos', 'catalog', 'deals', 'inquiries', 'team', 'verification'], EXTRA = [];
  // options (4th argument): a list of roles, or { roles, when(biz) -> boolean, after: 'profile' } (when: show the tab only if it returns true, e.g. a license capability; after: sit after that tab instead of just before License)
  function tabEntry(key, label, mountFn, opts) {
    var o = Array.isArray(opts) ? { roles: opts } : (opts && typeof opts === 'object' ? opts : {});
    return { probe: typeof o.probe === 'function' ? o.probe : null, key: key, label: label, mount: mountFn, roles: Array.isArray(o.roles) && o.roles.length ? o.roles : ['owner', 'manager', 'editor'], when: typeof o.when === 'function' ? o.when : null, after: typeof o.after === 'string' ? o.after : null };
  }
  function registerTab(key, label, mountFn, opts) {
    if (typeof key !== 'string' || !/^[a-z][a-z0-9-]{0,30}$/.test(key) || BUILTIN.indexOf(key) >= 0 || typeof mountFn !== 'function') return false;
    EXTRA = EXTRA.filter(function (x) { return x.key !== key; }); EXTRA.push(tabEntry(key, label, mountFn, opts)); return true;
  }
  function hasTab(key) { return EXTRA.some(function (x) { return x.key === key; }); }
  // a tab may carry probe(rpc, win) -> Promise<boolean>: when the backend piece it needs is not there yet the tab is not drawn at all (pill row, rail and drawer all come from extraTabs)
  var HIDDEN = {};
  function probeTabs(win, token, biz) {
    HIDDEN = {};   // every dashboard load asks again
    var jobs = extraTabs(win, biz.role, biz).filter(function (x) { return typeof x.probe === 'function'; }).map(function (x) {
      var call = function (name, body) { return rpc(win, token, name, body); };
      return Promise.resolve().then(function () { return x.probe(call, win); }).then(function (ok) { HIDDEN[x.key] = ok !== true; }, function () { HIDDEN[x.key] = true; });
    });
    return Promise.all(jobs);
  }
  function extraTabs(win, role, biz) {
    var list = EXTRA.slice();
    (Array.isArray(win.FMW_DASHBOARD_TABS) ? win.FMW_DASHBOARD_TABS : []).forEach(function (x) {
      if (x && typeof x.key === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(x.key) && BUILTIN.indexOf(x.key) < 0 && typeof x.mount === 'function' && !list.some(function (y) { return y.key === x.key; })) list.push(tabEntry(x.key, x.label, x.mount, { roles: x.roles, when: x.when, after: x.after, probe: x.probe }));
    });
    return list.filter(function (x) { if (x.roles.indexOf(role) < 0 || HIDDEN[x.key] === true) return false; try { return !x.when || x.when(biz) === true; } catch (e) { return false; } });
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // A failed call keeps the server's message (the RPCs raise short plain messages for the cases a person can fix); why() turns it into one line for the page.
  function rpc(win, token, name, body) {
    var cfg = win.FMW_CONFIG && win.FMW_CONFIG.authProject, f = win.fetch;
    if (!cfg || !cfg.url || !cfg.anonKey || !token || typeof f !== 'function') return Promise.resolve({ ok: false });
    function fail(r) { return (r && typeof r.json === 'function' ? r.json() : Promise.resolve(null)).then(function (j) { return { ok: false, status: r && r.status, message: j && typeof j.message === 'string' ? j.message : '' }; }, function () { return { ok: false, status: r && r.status, message: '' }; }); }
    return f(cfg.url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + token, 'Content-Profile': 'fmw' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r && r.ok ? r.json().then(function (j) { return { ok: true, data: j }; }, function () { return { ok: false }; }) : fail(r); }, function () { return { ok: false }; });
  }
  // One plain line for a failed call: the server's own message when it is a short sentence about the input (400 / 403), otherwise the fallback. Never a database error.
  function why(r, fallback) {
    var m = r && typeof r.message === 'string' ? r.message.trim() : '';
    if (r && (r.status === 400 || r.status === 403) && m && m.length <= 120 && !/[{}<>\[\]()]|syntax|violat|relation|column|function|constraint|uuid|type /i.test(m)) return m.charAt(0).toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? '' : '.');
    return fallback;
  }
  function field(doc, label, value, act, kind) {
    var l = el(doc, 'label', null, label), i = el(doc, kind === 'area' ? 'textarea' : 'input');
    i.value = value || ''; if (kind !== 'area') i.type = kind || 'text';
    i.setAttribute('data-act', act); l.appendChild(i); return { label: l, input: i };
  }
  // The left sidebar becomes the dashboard menu (Joe 2026-11-27) while this account page is in the Account view: from 1024px up the page has a left rail (js/pages.js) holding the public menu; here it holds the dashboard tabs instead.
  // js/pages.js stops redrawing the rail while <body data-dash-rail> is set. Below 1024px there is no rail and the tabs stay as pills at the top of the page. -> the rail's <nav>, or null.
  function adoptRail(doc, win, biz, fill) {
    var rail = doc.getElementById ? doc.getElementById('side-rail') : null, body = doc.body;
    if (!rail || !body || !body.setAttribute || !rail.appendChild) return null;
    while (rail.firstChild) rail.removeChild(rail.firstChild);
    var n = el(doc, 'nav', 'dash-rail-nav'); n.setAttribute('aria-label', 'Business dashboard');
    var name = (biz.license && biz.license.legal_name) || (biz.profile && biz.profile.display_name) || '';
    n.appendChild(el(doc, 'p', 'dash-rail-h', 'Business dashboard'));
    if (name) n.appendChild(el(doc, 'p', 'dash-rail-name', name));
    var list = el(doc, 'div', 'dash-rail-list'); n.appendChild(list); fill(list, 'rail-link dash-rail-link');
    rail.appendChild(n); body.setAttribute('data-dash-rail', '1');
    // below 1024px there is no rail: the menu drawer opens with the same dashboard nav on top (js/pages.js keeps it there when it redraws the drawer), and picking a tab closes the drawer
    var panel = doc.getElementById ? doc.getElementById('menu-panel') : null;
    if (panel && panel.insertBefore) {
      var dn = el(doc, 'nav', 'dash-drawer-nav'); dn.setAttribute('aria-label', 'Business dashboard');
      dn.appendChild(el(doc, 'p', 'dash-rail-h', 'Business dashboard')); if (name) dn.appendChild(el(doc, 'p', 'dash-rail-name', name));
      var dl = el(doc, 'div', 'dash-rail-list'); dn.appendChild(dl); fill(dl, 'menu-link dash-rail-link');
      buttonsIn(dl).forEach(function (b) { b.addEventListener('click', function () { var mb = doc.getElementById('menu-btn'); if (mb && mb.getAttribute && mb.getAttribute('aria-expanded') === 'true' && mb.click) mb.click(); }); });
      win.FMW_DASH_DRAWER = dn; panel.insertBefore(dn, panel.firstChild);
    }
    if (body.classList && body.classList.add) body.classList.add('has-rail');
    return n;
  }
  // the id of this business's own public listing (data/listings-index.json, matched by license number), for the header's Customer view; resolves '' when it cannot be found
  function listingId(win, biz) {
    var f = win.fetch, want = String(biz && biz.license && biz.license.number || '').trim().toUpperCase();
    if (typeof f !== 'function' || !want) return Promise.resolve('');
    return Promise.resolve().then(function () { return f.call(win, 'data/listings-index.json', { cache: 'no-store' }); })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (j) {
        var hits = j && Array.isArray(j.listings) ? j.listings.filter(function (l) { return l && String(l.license || '').trim().toUpperCase() === want; }) : [];
        var row = hits.filter(function (l) { return l.published !== false; })[0];
        return row && typeof row.id === 'string' ? row.id : '';
      }).catch(function () { return ''; });
  }
  function buttonsIn(n) { var out = []; (function walk(x) { Array.prototype.forEach.call(x.children || [], function (c) { if (String(c.tagName).toLowerCase() === 'button') out.push(c); else walk(c); }); })(n); return out; }
  function mount(doc, box, ctx) {
    var win = ctx.win, token = ctx.token;
    var shell = el(doc, 'section', 'dash'); shell.setAttribute('data-state', 'dashboard');
    var nav = el(doc, 'nav', 'dash-nav'); nav.setAttribute('aria-label', 'Business dashboard');
    var panel = el(doc, 'div', 'dash-panel');
    shell.appendChild(nav); shell.appendChild(panel);
    // the workspace comes FIRST on the account page (owner QA: it sat about 1,700px down the page, under the business and checklist cards); without the page's own #account holder it is first in the holder it was given
    var page = doc.getElementById ? doc.getElementById('account') : null;
    if (page && typeof page.insertBefore === 'function' && page.firstChild) page.insertBefore(shell, page.firstChild);
    else if (box.firstChild && typeof box.insertBefore === 'function') box.insertBefore(shell, box.firstChild); else box.appendChild(shell);
    var state = { biz: null, tab: 'overview' }, railNav = null, drawerNav = null;
    // SHELL (Joe 2026-11-27): while the dashboard is on screen the account page shows ONLY the workspace for the chosen tab; the account cards (sign-in, license, checklist, contact, hours, your data) are the "Account settings" tab.
    // CSS does the hiding from these two attributes on #account (css/fmw.css "dashboard shell").
    if (page && page.setAttribute) { page.setAttribute('data-dash', 'on'); page.setAttribute('data-dash-view', 'work'); }
    var VW = win.FMW_VIEW || null; if (VW && VW.set) VW.set('account');   // landing on the dashboard = the Account view (the header button then offers Customer)
    function say(text) { var p = el(doc, 'p', 'muted', text); p.setAttribute('role', 'status'); panel.appendChild(p); return p; }
    function show(tab) {
      state.tab = tab; panel.textContent = '';
      [nav, railNav, drawerNav].forEach(function (n) { if (n) buttonsIn(n).forEach(function (b) { if (b.getAttribute('data-tab') === tab) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }); });
      if (page && page.setAttribute) page.setAttribute('data-dash-view', tab === 'account' ? 'account' : 'work');
      var biz = state.biz, caps = biz && biz.caps || {}, role = biz && biz.role;
      var ext = extraTabs(win, role, biz).filter(function (x) { return x.key === tab; })[0];
      if (ext) {
        try { ext.mount(doc, panel, { win: win, biz: biz, token: token, rpc: function (name, body) { return rpc(win, token, name, body); }, why: why }); }
        catch (e) { panel.textContent = ''; say('This tab could not load. Try again.'); }
        return;
      }
      if (tab === 'overview') overview(biz);
      else if (tab === 'profile' && (role === 'owner' || role === 'manager')) profile(biz);
      else if (tab === 'photos') {
        // HOOK for the photos panel (js/biz-photos.js): when window.FMW_BIZ_PHOTOS.mount(doc, panel, ctx) exists it draws this tab; otherwise the built-in uploader below does. ctx is the same object a registered tab gets.
        var ph = win.FMW_BIZ_PHOTOS || root.FMW_BIZ_PHOTOS;
        if (ph && typeof ph.mount === 'function') {
          try { ph.mount(doc, panel, { win: win, biz: biz, token: token, rpc: function (name, body) { return rpc(win, token, name, body); }, why: why, upload: upload, remove: uploadDelete, upMsg: upMsg }); }
          catch (e) { panel.textContent = ''; say('This tab could not load. Try again.'); }
        } else photos(biz);
      }
      else if (tab === 'account') accountSettings();
      else if (tab === 'catalog') catalog(biz, caps);
      else if (tab === 'deals') deals();
      else if (tab === 'inquiries') inquiries();
      else if (tab === 'team' && (role === 'owner' || role === 'manager')) team(role);
      else if (tab === 'verification') verification(biz);
    }
    // hours exist only for a license that has them (caps.hours + the site switch): a license without hours is never pointed at an hours section
    function hasHours(b) { return !!(win.FMW_CONFIG && win.FMW_CONFIG.hours && b && b.caps && b.caps.hours); }
    function accountSettings() {
      panel.appendChild(el(doc, 'h2', null, 'Account settings'));
      panel.appendChild(el(doc, 'p', 'muted', 'Your sign-in, password, license record, checklist, contact details' + (hasHours(state.biz) ? ', opening hours' : '') + ' and your data are below.'));
    }
    function overview(biz) {
      panel.appendChild(el(doc, 'h2', null, 'Overview'));
      var L = biz.license || {}, name = L.legal_name || biz.profile && biz.profile.display_name || 'Your business';
      var hero = el(doc, 'div', 'dash-hero');
      hero.appendChild(el(doc, 'p', 'dash-biz-name', name));
      if (L.number) hero.appendChild(el(doc, 'p', 'mono dash-biz-lic', L.number));
      var chips = el(doc, 'p', 'dash-chips');
      [L.type, L.county ? L.county + ' County' : ''].filter(Boolean).forEach(function (t) { chips.appendChild(el(doc, 'span', 'dash-chip', t)); });
      if (L.status) { var sc = el(doc, 'span', 'dash-chip dash-chip-status', 'License status: ' + L.status); sc.setAttribute('data-status', String(L.status).toLowerCase().replace(/[^a-z]+/g, '-')); chips.appendChild(sc); }
      if (L.expires) chips.appendChild(el(doc, 'span', 'dash-chip', 'Expires ' + L.expires));
      if (chips.children.length) hero.appendChild(chips);
      panel.appendChild(hero);
      if (biz.renewal_soon) { var al = el(doc, 'p', 'dash-alert', 'Renewal is due within 60 days. Renew it with the state, then the register updates here.'); al.setAttribute('role', 'status'); panel.appendChild(al); }
      // all-time counts for the listing (the Stats tab has ranges and trends)
      var a = biz.analytics || {}, tiles = el(doc, 'ul', 'stat-tiles'); tiles.setAttribute('data-act', 'ov-tiles');
      [['Listing views', a.views], ['Website clicks', a.website_clicks], ['Phone clicks', a.phone_clicks], ['Directions', a.directions_clicks], ['Inquiries', a.inquiries], ['Saved by', a.favorites]].forEach(function (t) {
        var li = el(doc, 'li', 'stat-tile'); li.appendChild(el(doc, 'span', 'stat-n', String(t[1] || 0))); li.appendChild(el(doc, 'span', 'stat-l', t[0])); tiles.appendChild(li);
      });
      panel.appendChild(tiles); panel.appendChild(el(doc, 'p', 'muted', 'All-time counts. Ranges and trends are on the Stats tab. Your checklist and contact details are under Account settings.' + (hasHours(biz) ? (hasTab('hours') ? ' Your hours are on the Hours tab.' : ' Your hours are under Account settings.') : '')));
      if (biz.role === 'owner') panel.appendChild(el(doc, 'p', 'muted', 'Find My Weed does not take a payment on this page.'));
      // the checklist reflects the account: profile from what was loaded, photos and the menu from their own lists
      panel.appendChild(el(doc, 'h3', null, 'Getting started'));
      var list = el(doc, 'ul', 'dash-check'); list.setAttribute('data-act', 'ov-list'); panel.appendChild(list);
      var p = biz.profile || {}, caps = biz.caps || {};
      function line(done, text) { var li = el(doc, 'li', null, (done ? 'Done: ' : 'To do: ') + text); li.setAttribute('data-done', done ? 'true' : 'false'); list.appendChild(li); }
      line(!!(p.display_name && p.about), 'Profile filled in');
      var slot = el(doc, 'li', 'muted', 'Checking photos…'), slot2 = null; list.appendChild(slot);
      if (panelsFor(biz.role, caps).indexOf('catalog') >= 0) { slot2 = el(doc, 'li', 'muted', 'Checking your ' + catalogTitle(caps).toLowerCase() + '…'); list.appendChild(slot2); }
      function done(node, ok, text) { node.className = ''; node.textContent = (ok ? 'Done: ' : 'To do: ') + text; node.setAttribute('data-done', ok ? 'true' : 'false'); }
      rpc(win, token, 'media_list', {}).then(function (r) { if (r.ok && Array.isArray(r.data)) done(slot, r.data.length > 0, 'A photo added'); else slot.textContent = 'Photos: could not check.'; });
      if (slot2) {
        var calls = [];
        if (caps.consumer_menu || caps.wholesale) calls.push('inventory_list');
        if (caps.lab) calls.push('service_list');
        if (caps.events) calls.push('event_list');
        if (caps.brand) calls.push('where_list');
        Promise.all(calls.map(function (n) { return rpc(win, token, n, {}); })).then(function (rs) {
          if (rs.some(function (r) { return !r.ok; })) { slot2.textContent = catalogTitle(caps) + ': could not check.'; return; }
          done(slot2, rs.some(function (r) { return Array.isArray(r.data) && r.data.length > 0; }), 'Your ' + catalogTitle(caps).toLowerCase() + ' started');
        });
      }
    }
    function profile(biz) {
      var hoursOn = !!(win.FMW_CONFIG && win.FMW_CONFIG.hours && biz && biz.caps && biz.caps.hours), hoursTab = hasTab('hours');
      var oc = doc.querySelector && doc.querySelector('[data-card="contact"]'); if (oc && oc.parentNode) oc.parentNode.removeChild(oc);
      panel.appendChild(el(doc, 'h2', null, hoursOn && !hoursTab ? 'Profile & hours' : 'Profile'));
      panel.appendChild(el(doc, 'p', 'muted', 'The state record (legal name, license number, type, status, expiration, county) stays read-only.' + (hoursTab && biz.caps && biz.caps.hours ? ' Weekly hours are on the Hours tab.' : (hoursOn && !hoursTab ? ' Weekly hours are under Account settings.' : ''))));
      var p = biz.profile || {}, caps = biz.caps || {};
      var fields = [
        field(doc, 'Public name', p.display_name, 'pf-name'),
        field(doc, 'Tagline', p.tagline, 'pf-tag'),
        field(doc, 'About', p.about, 'pf-about', 'area'),
        field(doc, 'Public email', p.public_email, 'pf-email', 'email'),
        field(doc, 'Phone', p.phone, 'pf-phone', 'tel'),
        field(doc, 'Website', p.website, 'pf-web', 'url')
      ];
      if (caps.storefront) fields.push(field(doc, 'Street address', p.address_line1, 'pf-line'), field(doc, 'City', p.address_city, 'pf-city'), field(doc, 'ZIP', p.address_zip, 'pf-zip'));
      if (caps.delivery) fields.push(field(doc, 'Delivery cities or ZIPs', p.zones, 'pf-zones', 'area'), field(doc, 'Delivery minimum', p.delivery_minimum, 'pf-min'));
      fields.forEach(function (f) { panel.appendChild(f.label); });
      var social = p.social || {}, SOCIAL = [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['x', 'X'], ['youtube', 'YouTube'], ['tiktok', 'TikTok']];
      SOCIAL.forEach(function (s) { var f = field(doc, s[1] + ' link', social[s[0]], 'pf-social-' + s[0], 'url'); panel.appendChild(f.label); });
      var PAY = [['cash', 'Cash'], ['debit', 'Debit'], ['atm', 'ATM on site']], AMEN = [['ada', 'Wheelchair accessible'], ['parking', 'Parking'], ['pickup', 'In-store pickup'], ['curbside', 'Curbside'], ['medical', 'Medical patients welcome']];
      function group(legend, rows, store, prefix) {
        var fs = el(doc, 'fieldset', 'dash-group'); fs.appendChild(el(doc, 'legend', null, legend));
        rows.forEach(function (r) { var lab = el(doc, 'label', 'check'), boxc = el(doc, 'input'); boxc.type = 'checkbox'; boxc.checked = !!(store && store[r[0]]); boxc.setAttribute('data-act', prefix + r[0]); lab.appendChild(boxc); lab.appendChild(el(doc, 'span', null, ' ' + r[1])); fs.appendChild(lab); });
        panel.appendChild(fs);
      }
      if (caps.amenities) { group('Ways to pay', PAY, p.payments, 'pf-pay-'); group('Amenities', AMEN, p.amenities, 'pf-amen-'); }
      var save = el(doc, 'button', 'btn', 'Save profile'); save.type = 'button'; save.setAttribute('data-act', 'pf-save');
      panel.appendChild(save);
      var msg = say(''); msg.setAttribute('data-act', 'pf-msg');
      save.addEventListener('click', function () {
        var body = { display_name: val('pf-name'), tagline: val('pf-tag'), about: val('pf-about'), public_email: val('pf-email'), phone: val('pf-phone'), website: val('pf-web'), social: {} };
        if (caps.storefront) { body.address_line1 = val('pf-line'); body.address_city = val('pf-city'); body.address_zip = val('pf-zip'); }
        if (caps.delivery) { body.zones = val('pf-zones'); body.delivery_minimum = val('pf-min'); }
        ['instagram', 'facebook', 'x', 'youtube', 'tiktok'].forEach(function (k) { body.social[k] = val('pf-social-' + k); });
        if (body.website && httpsUrl(body.website) === null) { msg.textContent = 'Website must start with https://'; return; }
        for (var si = 0; si < SOCIAL.length; si++) { var sv = body.social[SOCIAL[si][0]]; if (sv && httpsUrl(sv) === null) { msg.textContent = SOCIAL[si][1] + ' link must start with https://'; return; } }
        if (caps.amenities) {
          body.payments = {}; body.amenities = {};
          ['cash', 'debit', 'atm'].forEach(function (k) { body.payments[k] = checked('pf-pay-' + k); });
          ['ada', 'parking', 'pickup', 'curbside', 'medical'].forEach(function (k) { body.amenities[k] = checked('pf-amen-' + k); });
        }
        // the Account page's own Contact card is not drawn beside this tab, so a phone/website saved here also feeds the public contact block
        if (win.FMW_CONTACT && win.FMW_CONTACT_UTIL && win.FMW_CONTACT_UTIL.cleanPhone(body.phone || '') !== null && win.FMW_CONTACT_UTIL.cleanWebsite(body.website || '') !== null) { try { Promise.resolve(win.FMW_CONTACT.save(token, body.phone || '', body.website || '')).catch(function () { /* the profile save below still runs */ }); } catch (e) { /* same */ } }
        rpc(win, token, 'set_my_profile', { p: body }).then(function (r) {
          if (r.ok && r.data) { state.biz = r.data; msg.textContent = 'Saved.'; } else msg.textContent = why(r, 'Could not save. Try again.');
        });
      });
    }
    function val(act) { var n = panel.querySelector('[data-act="' + act + '"]'); return n ? n.value : ''; }
    function checked(act) { var n = panel.querySelector('[data-act="' + act + '"]'); return !!(n && n.checked); }
    function photos() {   // the manager (js/biz-photos.js) is mounted by the hook above; this is only the message when that file did not load
      panel.appendChild(el(doc, 'h2', null, 'Photos & media')); panel.appendChild(el(doc, 'p', 'muted', 'Photos could not load. Reload the page and try again.'));
    }
    function upMsg(code) { return root.FMW_UPLOAD_IMAGE ? root.FMW_UPLOAD_IMAGE.messageFor(code) : 'Could not upload. Try again.'; }
    function upload(file, category, itemId) {
      var cfg = win.FMW_CONFIG && win.FMW_CONFIG.authProject, f = win.fetch, U = root.FMW_UPLOAD_IMAGE;
      if (!cfg || !f) return Promise.resolve({ ok: false, error: 'other' });
      // a phone photo is shrunk first (longest side 1920, EXIF rotation applied, JPEG ~0.85, a PNG logo stays PNG); a document or an undecodable file goes as it is
      return (U ? U.prepare(win, file, category) : Promise.resolve({ file: file })).then(function (p) {
        if (p.error) return { ok: false, error: p.error };
        var fd = new win.FormData(); fd.append('file', p.file); fd.append('category', category); if (itemId) fd.append('item_id', itemId);
        return f(cfg.url + '/functions/v1/fmw-upload-media', { method: 'POST', headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + token }, body: fd })
          .then(function (r) { return U ? U.outcome(r) : { ok: !!(r && r.ok) }; }, function () { return { ok: false, error: 'network' }; });
      });
    }
    function uploadDelete(id) {
      var cfg = win.FMW_CONFIG && win.FMW_CONFIG.authProject, f = win.fetch;
      if (!cfg || !f) return Promise.resolve({ ok: false });
      return f(cfg.url + '/functions/v1/fmw-upload-media', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'delete', id: id }) })
        .then(function (r) { return { ok: !!(r && r.ok) }; }, function () { return { ok: false }; });
    }
    // one status line per screen (role=status, so a screen reader hears the result of a save, an import or a remove)
    function statusLine(act) { var p = el(doc, 'p', 'muted', ''); p.setAttribute('role', 'status'); p.setAttribute('data-act', act); return p; }
    function removeBtn(name, what, onClick) { var b = el(doc, 'button', 'btn ghost', 'Remove'); b.type = 'button'; b.setAttribute('aria-label', 'Remove ' + what); b.addEventListener('click', onClick); return b; }
    function parseCsvLine(line) {   // commas inside "double quotes" stay in the cell; "" is a quote
      var out = [], cur = '', q = false;
      for (var k = 0; k < line.length; k++) {
        var ch = line.charAt(k);
        if (q) { if (ch === '"') { if (line.charAt(k + 1) === '"') { cur += '"'; k++; } else q = false; } else cur += ch; }
        else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
      }
      out.push(cur); return out;
    }
    function catalog(biz, caps) {
      panel.appendChild(el(doc, 'h2', null, catalogTitle(caps)));
      var msg = statusLine('cat-msg');
      function say2(text) { msg.textContent = text; }
      // A license that does several things (a microbusiness, a multi-activity account) has ONE tab; it is split into labelled sections, each with its own form and list, and a short "Jump to" row.
      var eventsTab = !!(caps.events && extraTabs(win, biz && biz.role, biz).some(function (x) { return x.key === 'events'; })), menuMod = !!(caps.consumer_menu && root.FMW_BIZ_MENU), catMod = !!(caps.wholesale && root.FMW_BIZ_CATALOG);
      var SEC = [['menu', 'Menu', !!caps.consumer_menu], ['wholesale', 'Wholesale catalog', !!caps.wholesale], ['services', 'Services', !!caps.lab], ['events', 'Events', !!caps.events], ['where', 'Where to buy', !!caps.brand]]
        .filter(function (x) { return x[2]; });
      var many = SEC.length > 1, sections = {}, lists = {};
      if (many) {
        var jump = el(doc, 'nav', 'dash-jump'); jump.setAttribute('aria-label', 'Sections of this tab'); jump.appendChild(el(doc, 'span', 'muted', 'Jump to: '));
        SEC.forEach(function (x) { var jb = el(doc, 'button', 'btn ghost', x[1]); jb.type = 'button'; jb.setAttribute('data-act', 'jump-' + x[0]); jb.addEventListener('click', function () { var n = sections[x[0]]; if (n && n.scrollIntoView) { try { n.scrollIntoView({ block: 'start' }); } catch (e) { /* not scrollable */ } } var h = n && n.firstChild; if (h && h.focus) h.focus(); }); jump.appendChild(jb); });
        panel.appendChild(jump);
      }
      SEC.forEach(function (x) {
        var sn = el(doc, 'section', 'dash-sec'); sn.setAttribute('data-sec', x[0]); sn.setAttribute('aria-labelledby', 'dash-sec-' + x[0]);
        if (many) { var h = el(doc, 'h3', 'dash-sec-h', x[1]); h.id = 'dash-sec-' + x[0]; h.setAttribute('tabindex', '-1'); sn.appendChild(h); }
        var ls = el(doc, 'div'); ls.setAttribute('data-act', 'list-' + x[0]); lists[x[0]] = ls; sections[x[0]] = sn; panel.appendChild(sn);
      });
      if (caps.consumer_menu) sections.menu.appendChild(el(doc, 'p', 'muted', 'A live menu. Nothing is sold or reserved on Find My Weed.'));
      if (caps.wholesale) sections.wholesale.appendChild(el(doc, 'p', 'muted', 'Products for other licensed businesses. Nothing is sold or priced for the public on Find My Weed.'));
      if (caps.brand) whereToBuy(sections.where);
      if (caps.lab) serviceForm(sections.services);
      if (caps.events) eventSection(sections.events);
      // the retail menu is drawn by js/biz-menu.js (cards, duplicate, quick add, stock pictures); this file keeps the older forms and hands the menu builder the same calls
      if (menuMod) { var mh = el(doc, 'div'); mh.setAttribute('data-act', 'menu-host'); sections.menu.appendChild(mh); root.FMW_BIZ_MENU.mount(doc, mh, { win: win, rpc: function (name, body) { return rpc(win, token, name, body); }, why: why, upload: upload, remove: uploadDelete, upMsg: upMsg, importCsv: importCsv }); }
      // the wholesale catalog is drawn by js/biz-catalog.js (cards, photos, description, unit, price on request); without it the older form below is used
      if (catMod) { var ch = el(doc, 'div'); ch.setAttribute('data-act', 'catalog-host'); sections.wholesale.appendChild(ch); root.FMW_BIZ_CATALOG.mount(doc, ch, { win: win, rpc: function (name, body) { return rpc(win, token, name, body); }, why: why, upload: upload, remove: uploadDelete, upMsg: upMsg, fallbackCategories: WHOLESALE }); }
      if (!catMod && (menuMod ? caps.wholesale : (caps.consumer_menu || caps.wholesale))) itemForm(menuMod ? { wholesale: true } : caps, menuMod || !caps.consumer_menu ? sections.wholesale : sections.menu);
      Object.keys(lists).forEach(function (k) { sections[k].appendChild(lists[k]); });   // each section's list sits under its form
      panel.appendChild(msg);
      var list = el(doc, 'div'); list.setAttribute('data-act', 'cat-list'); panel.appendChild(list);
      function group(title, key) { var g = el(doc, 'div'); g.appendChild(el(doc, many ? 'h4' : 'h3', null, title)); (many && lists[key] ? lists[key] : list).appendChild(g); return g; }
      function item(g, text, buttons) { var row = el(doc, 'p', 'dash-row', text); buttons.forEach(function (b) { row.appendChild(b); }); g.appendChild(row); }
      function del(name, arg, id, what) { return removeBtn(name, what, function () { var body = {}; body[arg] = id; rpc(win, token, name, body).then(function (r) { if (r.ok) { say2('Removed.'); refresh(); } else say2(why(r, 'Could not remove it. Try again.')); }); }); }
      function refresh() {
        list.textContent = ''; Object.keys(lists).forEach(function (k) { lists[k].textContent = ''; });
        var jobs = [];
        if ((caps.consumer_menu && !menuMod) || (caps.wholesale && !catMod)) jobs.push(rpc(win, token, 'inventory_list', {}).then(function (r) { return { kind: 'inv', r: r }; }));
        if (caps.lab || caps.consumer_menu) jobs.push(rpc(win, token, 'service_list', {}).then(function (r) { return { kind: 'svc', r: r }; }));
        if (caps.events) jobs.push(rpc(win, token, 'event_list', {}).then(function (r) { return { kind: 'ev', r: r }; }));
        if (caps.brand) jobs.push(rpc(win, token, 'where_list', {}).then(function (r) { return { kind: 'where', r: r }; }));
        Promise.all(jobs).then(function (groups) {
          var any = false;
          groups.forEach(function (res) {
            if (!res.r.ok) { list.appendChild(el(doc, 'p', 'muted', 'Could not load this list. Try again.')); return; }
            var rows = Array.isArray(res.r.data) ? res.r.data : []; if (menuMod && res.kind === 'inv') rows = rows.filter(function (x) { return x.kind === 'wholesale'; }); if (catMod && res.kind === 'inv') rows = rows.filter(function (x) { return x.kind !== 'wholesale'; }); if (!rows.length) return; any = true;
            if (res.kind === 'inv') {
              var gs = {};   // retail rows under Menu items, wholesale rows under Catalog items, each in its own section
              rows.forEach(function (row) {
                var wk = row.kind === 'wholesale' ? 'wholesale' : 'menu', g = gs[wk] || (gs[wk] = group(wk === 'menu' ? 'Menu items' : 'Catalog items', wk));
                var whole = row.kind === 'wholesale', offWord = whole ? 'unavailable' : 'out of stock', onWord = whole ? 'available' : 'in stock';
                var stock = el(doc, 'button', 'btn ghost', row.in_stock ? 'Mark ' + offWord : 'Mark ' + onWord); stock.type = 'button'; stock.setAttribute('aria-label', (row.in_stock ? 'Mark ' + offWord + ': ' : 'Mark ' + onWord + ': ') + row.title);
                stock.addEventListener('click', function () {
                  var p = { id: row.id, kind: row.kind, category: row.category, title: row.title, description: row.description, brand: row.brand, strain_type: row.strain_type, thc: row.thc, cbd: row.cbd, size: row.size, price: row.price, featured: row.featured, coa_url: row.coa_url, moq: row.moq, lead_time: row.lead_time, in_stock: !row.in_stock, featured: row.featured, coa_url: row.coa_url, moq: row.moq, lead_time: row.lead_time };
                  rpc(win, token, 'inventory_save', { p: p }).then(function (r) { if (r.ok) { say2('Saved.'); refresh(); } else say2(why(r, 'Could not save. Try again.')); });
                });
                item(g, row.title + (row.category ? ' · ' + row.category : '') + (whole ? (row.moq ? ' · Minimum ' + row.moq : '') + (row.lead_time ? ' · Lead time ' + row.lead_time : '') : (row.price ? ' · ' + row.price : '')) + (row.in_stock ? '' : ' · ' + offWord), [stock, del('inventory_delete', 'p_id', row.id, row.title)]);
              });
            } else if (res.kind === 'svc') {
              var g2 = group('Services', 'services');
              rows.forEach(function (row) { item(g2, row.title + (row.price ? ' · ' + row.price : ''), [del('service_delete', 'p_id', row.id, row.title)]); });
            } else if (res.kind === 'ev') {
              var g3 = group('Events', 'events');
              rows.forEach(function (row) { item(g3, row.title + (row.venue ? ' · ' + row.venue : '') + (row.starts_on ? ' · ' + String(row.starts_on).slice(0, 10) : ''), [del('event_delete', 'p_id', row.id, row.title)]); });
            } else {
              var g4 = group('Linked retailers', 'where');
              rows.forEach(function (row) { item(g4, row.target_license, [del('where_delete', 'p_id', row.id, row.target_license)]); });
            }
          });
          if (!any && !menuMod && !catMod && groups.every(function (x) { return x.r.ok; })) list.appendChild(el(doc, 'p', 'muted', 'Nothing here yet.'));
        });
      }
      function itemForm(c, into) {
        // A license that has BOTH a consumer menu and a wholesale catalog (a microbusiness with retail and cultivation / manufacturing / distribution) picks the type per item.
        var both = !!(c.consumer_menu && c.wholesale);
        var kindSel = null, kindLab = null;
        if (both) {
          kindLab = el(doc, 'label', null, 'Item type'); kindSel = el(doc, 'select'); kindSel.setAttribute('data-act', 'item-kind');
          [['retail', 'Menu item'], ['wholesale', 'Wholesale product']].forEach(function (k) { var o = el(doc, 'option', null, k[1]); o.value = k[0]; kindSel.appendChild(o); }); kindLab.appendChild(kindSel);
        }
        var kindNow = function () { return both ? kindSel.value : (c.consumer_menu ? 'retail' : 'wholesale'); };
        var title = field(doc, 'Name', '', 'item-title');
        var catLab = el(doc, 'label', null, 'Category'), cat = el(doc, 'select'); cat.setAttribute('data-act', 'item-cat');
        // the wholesale categories come from the server (they fit the license: a cultivator, a manufacturer, a distributor each get their own); the fixed list is only the fallback until it answers
        var catSrc = { wholesale: WHOLESALE };
        var fillCats = function () { while (cat.firstChild) cat.removeChild(cat.firstChild); (kindNow() === 'retail' ? RETAIL : catSrc.wholesale).forEach(function (n) { var o = el(doc, 'option', null, n); o.value = n; cat.appendChild(o); }); };
        fillCats(); catLab.appendChild(cat);
        if (c.wholesale && win.FMW_CONFIG && win.FMW_CONFIG.wholesaleCategories === true) rpc(win, token, 'inventory_categories', {}).then(function (r) { if (r && r.ok && r.data && Array.isArray(r.data.wholesale) && r.data.wholesale.length) { catSrc.wholesale = r.data.wholesale.filter(function (x) { return typeof x === 'string'; }); fillCats(); } });
        var wholesaleOnly = !c.consumer_menu;
        var price = (wholesaleOnly && !both) ? null : field(doc, 'Price (display only)', '', 'item-price');
        var moq = (wholesaleOnly || both) ? field(doc, 'Minimum order', '', 'item-moq') : null, lead = (wholesaleOnly || both) ? field(doc, 'Lead time', '', 'item-lead') : null;
        var save = el(doc, 'button', 'btn', 'Add item'); save.type = 'button'; save.setAttribute('data-act', 'item-save');
        if (kindLab) into.appendChild(kindLab);
        into.appendChild(title.label); into.appendChild(catLab); if (price) into.appendChild(price.label); if (moq) { into.appendChild(moq.label); into.appendChild(lead.label); } into.appendChild(save);
        var showKind = function () { var r = kindNow() === 'retail'; if (price) price.label.hidden = !r; if (moq) { moq.label.hidden = r; lead.label.hidden = r; } };
        showKind();
        if (both) kindSel.addEventListener('change', function () { fillCats(); showKind(); });
        if (c.consumer_menu) {
          var csvLab = el(doc, 'label', null, 'Import a CSV'), csv = el(doc, 'input'); csv.type = 'file'; csv.accept = '.csv,text/csv'; csv.setAttribute('data-act', 'item-csv'); csvLab.appendChild(csv);
          into.appendChild(el(doc, 'p', 'muted', 'CSV columns: title, category, price. A bad row stops the import; the rows before it are kept.'));
          into.appendChild(csvLab);
          csv.addEventListener('change', function () {
            var file = csv.files && csv.files[0]; if (!file || !win.FileReader) return;
            var reader = new win.FileReader();
            reader.onload = function () { say2('Importing…'); importCsv(String(reader.result || ''), 'retail').then(function (res) { say2(res.ok ? 'Imported ' + res.done + ' item' + (res.done === 1 ? '' : 's') + '.' : 'Stopped at row ' + res.row + ': ' + why(res.r, 'the row was refused') + ' ' + res.done + ' earlier row' + (res.done === 1 ? ' was' : 's were') + ' added.'); csv.value = ''; refresh(); }); };
            reader.readAsText(file);
          });
        }
        save.addEventListener('click', function () {
          if (!title.input.value.trim()) { say2('Enter a name.'); return; }
          var body = { kind: kindNow(), category: cat.value, title: title.input.value, in_stock: true };
          if (body.kind === 'retail') body.price = price.input.value; else { body.moq = moq.input.value; body.lead_time = lead.input.value; }   // a wholesale item carries a minimum order and a lead time, never a price
          rpc(win, token, 'inventory_save', { p: body }).then(function (r) {
            if (r.ok) { title.input.value = ''; if (price) price.input.value = ''; if (moq) { moq.input.value = ''; lead.input.value = ''; } say2('Added.'); refresh(); } else say2(why(r, 'Could not add the item. Try again.'));
          });
        });
      }
      function serviceForm(into) {
        var title = field(doc, 'Service', '', 'svc-title'), price = field(doc, 'Price or quote', '', 'svc-price');
        var save = el(doc, 'button', 'btn', 'Add service'); save.type = 'button'; save.setAttribute('data-act', 'svc-save');
        into.appendChild(title.label); into.appendChild(price.label); into.appendChild(save);
        save.addEventListener('click', function () {
          if (!title.input.value.trim()) { say2('Enter the service name.'); return; }
          rpc(win, token, 'service_save', { p: { title: title.input.value, price: price.input.value } }).then(function (r) { if (r.ok) { title.input.value = ''; price.input.value = ''; say2('Added.'); refresh(); } else say2(why(r, 'Could not add the service. Try again.')); });
        });
      }
      // ONE event editor: the Events tab (js/biz-events.js: drafts, publishing, flyer) when it is there; this tab then only points to it and still LISTS older events so they can be removed.
      // Without the Events tab (it is off, or this role cannot see it) the short form below is the editor.
      function eventSection(into) {
        if (eventsTab) {
          into.appendChild(el(doc, 'p', 'muted', 'Create and edit your events in the Events tab: drafts, publishing and flyers are all there.'));
          var go = el(doc, 'button', 'btn', 'Open the Events tab'); go.type = 'button'; go.setAttribute('data-act', 'ev-open'); go.addEventListener('click', function () { show('events'); }); into.appendChild(go); return;
        }
        var title = field(doc, 'Event', '', 'ev-title'), venue = field(doc, 'Venue', '', 'ev-venue'), when = field(doc, 'Date', '', 'ev-date', 'date'), ticket = field(doc, 'Ticket link', '', 'ev-ticket', 'url');
        var save = el(doc, 'button', 'btn', 'Add event'); save.type = 'button'; save.setAttribute('data-act', 'ev-save');
        into.appendChild(title.label); into.appendChild(venue.label); into.appendChild(when.label); into.appendChild(ticket.label); into.appendChild(save);
        save.addEventListener('click', function () {
          if (!title.input.value.trim()) { say2('Enter the event name.'); return; }
          if (ticket.input.value && httpsUrl(ticket.input.value) === null) { say2('The ticket link must start with https://'); return; }
          rpc(win, token, 'event_save', { p: { title: title.input.value, venue: venue.input.value, starts_on: when.input.value, ticket_url: ticket.input.value } }).then(function (r) {
            if (r.ok) { title.input.value = ''; venue.input.value = ''; when.input.value = ''; ticket.input.value = ''; say2('Added.'); refresh(); } else say2(why(r, 'Could not add the event. Try again.'));
          });
        });
      }
      function whereToBuy(into) {
        var lic = field(doc, 'Retailer license number', '', 'wtb-lic');
        var save = el(doc, 'button', 'btn', 'Link a retailer'); save.type = 'button'; save.setAttribute('data-act', 'wtb-save');
        into.appendChild(el(doc, 'p', 'muted', 'Where to buy links only to an approved, live licensed retailer.'));
        into.appendChild(lic.label); into.appendChild(save);
        save.addEventListener('click', function () {
          if (!lic.input.value.trim()) { say2('Enter the retailer\'s license number.'); return; }
          rpc(win, token, 'where_save', { p_license: lic.input.value }).then(function (r) { if (r.ok) { lic.input.value = ''; say2('Linked.'); refresh(); } else say2(why(r, 'Could not link that retailer. Check the license number.')); });
        });
      }
      refresh();
    }
    // returns { ok: true, done } or { ok: false, row, r, done }: row = the 1-based line that stopped it
    function importCsv(text, kind) {
      var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); });
      var head = lines.length ? parseCsvLine(lines[0]).map(function (c) { return c.trim().toLowerCase(); }) : [];
      var start = head[0] === 'title' && head[1] === 'category' ? 1 : 0;
      var chain = Promise.resolve({ ok: true, done: 0 });
      for (var i = start; i < lines.length; i++) {
        (function (line, n) {
          chain = chain.then(function (prev) {
            if (!prev.ok) return prev;
            var cols = parseCsvLine(line);
            var title = (cols[0] || '').trim(), category = (cols[1] || '').trim(), price = (cols[2] || '').trim();
            return rpc(win, token, 'inventory_save', { p: { kind: kind, title: title, category: category, price: price, in_stock: true } }).then(function (r) {
              return r.ok ? { ok: true, done: prev.done + 1 } : { ok: false, row: n, r: r, done: prev.done };
            });
          });
        })(lines[i], i + 1);
      }
      return chain;
    }
    var DEAL_KINDS = { daily: 'Daily deal', first: 'First-time customers', bogo: 'Buy one, get one', percent: 'Percent off' };
    function deals() {
      panel.appendChild(el(doc, 'h2', null, 'Deals & promos'));
      panel.appendChild(el(doc, 'p', 'muted', 'Shown on your listing while they are current. No coupon checkout.'));
      // the deals builder (js/biz-deals.js) adds four picture slots per deal (card, square, banner, portrait); without it the plain form below still works
      if (root.FMW_BIZ_DEALS) { var dh = el(doc, 'div'); dh.setAttribute('data-act', 'deals-host'); panel.appendChild(dh); root.FMW_BIZ_DEALS.mount(doc, dh, { win: win, rpc: function (name, body) { return rpc(win, token, name, body); }, why: why, upload: upload, remove: uploadDelete, upMsg: upMsg, kinds: DEAL_KINDS }); return; }
      var title = field(doc, 'Deal', '', 'deal-title'), detail = field(doc, 'Details', '', 'deal-detail'), from = field(doc, 'Starts (optional)', '', 'deal-from', 'date'), to = field(doc, 'Ends (optional)', '', 'deal-to', 'date');
      var kindLab = el(doc, 'label', null, 'Type'), kind = el(doc, 'select'); kind.setAttribute('data-act', 'deal-kind'); Object.keys(DEAL_KINDS).forEach(function (k) { var o = el(doc, 'option', null, DEAL_KINDS[k]); o.value = k; kind.appendChild(o); }); kindLab.appendChild(kind);
      var save = el(doc, 'button', 'btn', 'Publish deal'); save.type = 'button'; save.setAttribute('data-act', 'deal-save');
      var msg = statusLine('deal-msg'), list = el(doc, 'div'); list.setAttribute('data-act', 'deal-list');
      panel.appendChild(title.label); panel.appendChild(detail.label); panel.appendChild(kindLab); panel.appendChild(from.label); panel.appendChild(to.label); panel.appendChild(save); panel.appendChild(msg); panel.appendChild(list);
      function refresh() {
        list.textContent = '';
        rpc(win, token, 'deal_list', {}).then(function (r) {
          if (!r.ok) { list.appendChild(el(doc, 'p', 'muted', 'Could not load your deals. Try again.')); return; }
          var rows = Array.isArray(r.data) ? r.data : [];
          if (!rows.length) { list.appendChild(el(doc, 'p', 'muted', 'No deals yet.')); return; }
          rows.forEach(function (d) {
            var when = (d.starts_at || d.ends_at) ? ' · ' + (d.starts_at ? String(d.starts_at).slice(0, 10) : '') + ' to ' + (d.ends_at ? String(d.ends_at).slice(0, 10) : '') : '';
            var row = el(doc, 'p', 'dash-row', d.title + ' · ' + (DEAL_KINDS[d.kind] || d.kind) + when + ' · ' + (d.published ? 'Showing' : 'Hidden'));
            var tog = el(doc, 'button', 'btn ghost', d.published ? 'Hide' : 'Show'); tog.type = 'button'; tog.setAttribute('aria-label', (d.published ? 'Hide deal: ' : 'Show deal: ') + d.title);
            tog.addEventListener('click', function () {
              rpc(win, token, 'deal_save', { p: { id: d.id, title: d.title, detail: d.detail, kind: d.kind, starts_at: d.starts_at, ends_at: d.ends_at, inventory_id: d.inventory_id, published: !d.published } }).then(function (rr) { if (rr.ok) { msg.textContent = 'Saved.'; refresh(); } else msg.textContent = why(rr, 'Could not save. Try again.'); });
            });
            row.appendChild(tog);
            row.appendChild(removeBtn('deal_delete', d.title, function () { rpc(win, token, 'deal_delete', { p_id: d.id }).then(function (rr) { if (rr.ok) { msg.textContent = 'Removed.'; refresh(); } else msg.textContent = why(rr, 'Could not remove it. Try again.'); }); }));
            list.appendChild(row);
          });
        });
      }
      save.addEventListener('click', function () {
        if (!title.input.value.trim()) { msg.textContent = 'Enter the deal.'; return; }
        rpc(win, token, 'deal_save', { p: { title: title.input.value, detail: detail.input.value, kind: kind.value, starts_at: from.input.value, ends_at: to.input.value, published: true } }).then(function (r) {
          if (r.ok) { title.input.value = ''; detail.input.value = ''; from.input.value = ''; to.input.value = ''; msg.textContent = 'Published.'; refresh(); } else msg.textContent = why(r, 'Could not publish the deal. Try again.');
        });
      });
      refresh();
    }
    function contactLink(kind, raw) {   // a mailto: or tel: link only for a value that looks like one; anything else is plain text
      var s = String(raw == null ? '' : raw).trim(); if (!s) return null;
      if (kind === 'email' && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s) && s.length <= 254) { var a = el(doc, 'a', null, s); a.href = 'mailto:' + s; return a; }
      if (kind === 'phone' && /^\+?[0-9 ().-]{7,20}$/.test(s)) { var b = el(doc, 'a', null, s); b.href = 'tel:' + (s.charAt(0) === '+' ? '+' : '') + s.replace(/[^0-9]/g, ''); return b; }
      return el(doc, 'span', null, s);
    }
    // INQUIRIES: a header that says what this is, a how-it-works line, an honest empty state with a clearly labelled SAMPLE (never counted, never a real person), and the list once there are real ones.
    var INQ = {
      intro: 'Questions customers send from your listing, through its contact or ask button, land here. You see the name and the way to reach them. Reply by email or phone, then mark the question handled.',
      introWholesale: 'Questions licensed retailers send about your catalog land here. You see the name and the way to reach them. Reply by email or phone, then mark the question handled.',
      how: 'How it works: a customer sends a question from your listing, it shows up here, you reply to the contact they left, and you mark it handled.',
      empty: 'No inquiries yet.', emptyNote: 'When someone asks a question from your listing, it appears here. Nothing to set up.',
      sampleHead: 'Sample, not a real inquiry', sampleName: 'A customer', sampleKind: 'question', sampleMsg: 'Do you have pre-rolls in stock, and are you open late on Friday?', sampleReply: 'Reply: customer@example.com',
      howWholesale: 'How it works: a licensed retailer sends a question from your listing, it shows up here, you reply to the contact they left, and you mark it handled.', emptyNoteWholesale: 'When a licensed retailer asks about your catalog, it appears here. Nothing to set up.',
      sampleNameWholesale: 'A licensed retailer', sampleMsgWholesale: 'Do you have this in bulk, and what is your minimum order and lead time?', sampleReplyWholesale: 'Reply: buyer@example.com'
    };
    function inquiries() {
      var wholesale = !!(state.biz && state.biz.caps && state.biz.caps.wholesale);
      panel.appendChild(el(doc, 'h2', null, wholesale ? 'Wholesale inquiries' : 'Inquiries'));
      panel.appendChild(el(doc, 'p', 'dash-lead', wholesale ? INQ.introWholesale : INQ.intro));
      var msg = statusLine('inq-msg'), summary = el(doc, 'p', 'dash-count', ''), list = el(doc, 'div', 'dash-list'); summary.setAttribute('data-act', 'inq-summary'); panel.appendChild(summary); panel.appendChild(msg); panel.appendChild(list);
      rpc(win, token, 'inquiry_list', {}).then(function (r) {
        if (!r.ok) { list.appendChild(el(doc, 'p', 'muted', 'Could not load your inquiries. Try again.')); return; }
        var rows = Array.isArray(r.data) ? r.data : [];
        if (!rows.length) {
          var empty = el(doc, 'div', 'dash-empty'); empty.setAttribute('data-act', 'inq-empty');
          empty.appendChild(el(doc, 'p', 'dash-empty-h', INQ.empty)); empty.appendChild(el(doc, 'p', 'muted', wholesale ? INQ.emptyNoteWholesale : INQ.emptyNote)); empty.appendChild(el(doc, 'p', 'muted', wholesale ? INQ.howWholesale : INQ.how));
          var ex = el(doc, 'article', 'dash-item dash-sample'); ex.setAttribute('data-act', 'inq-sample'); ex.setAttribute('aria-label', INQ.sampleHead);
          ex.appendChild(el(doc, 'p', 'dash-sample-tag', INQ.sampleHead)); ex.appendChild(el(doc, 'p', null, (wholesale ? INQ.sampleNameWholesale : INQ.sampleName) + ' · ' + INQ.sampleKind)); ex.appendChild(el(doc, 'p', null, wholesale ? INQ.sampleMsgWholesale : INQ.sampleMsg)); ex.appendChild(el(doc, 'p', 'muted', wholesale ? INQ.sampleReplyWholesale : INQ.sampleReply));
          empty.appendChild(ex); list.appendChild(empty); return;
        }
        var fresh = rows.filter(function (q) { return !q.handled; }).length;
        summary.textContent = fresh + ' new · ' + (rows.length - fresh) + ' handled';
        rows.forEach(function (q) {
          var card = el(doc, 'article', 'dash-item'); if (!q.handled) card.setAttribute('data-new', 'true');
          card.appendChild(el(doc, 'p', null, (q.name || 'Someone') + ' · ' + (q.kind || 'inquiry') + (q.created_at ? ' · ' + String(q.created_at).slice(0, 10) : '') + (q.handled ? ' · handled' : '')));
          card.appendChild(el(doc, 'p', null, q.message || ''));
          // how to answer them: the contact they left, as links
          var how = el(doc, 'p', 'muted', ''), e = contactLink('email', q.email), ph = contactLink('phone', q.phone);
          if (e || ph) { how.appendChild(doc.createTextNode('Reply: ')); if (e) how.appendChild(e); if (e && ph) how.appendChild(doc.createTextNode(' · ')); if (ph) how.appendChild(ph); card.appendChild(how); }
          var btn = el(doc, 'button', 'btn ghost', q.handled ? 'Mark new' : 'Mark handled'); btn.type = 'button';
          btn.addEventListener('click', function () { rpc(win, token, 'inquiry_mark', { p_id: q.id, p_handled: !q.handled }).then(function (rr) { if (rr.ok) show('inquiries'); else msg.textContent = why(rr, 'Could not update it. Try again.'); }); });
          card.appendChild(btn); list.appendChild(card);
        });
      });
    }
    function team(role) {
      panel.appendChild(el(doc, 'h2', null, 'Team'));
      var list = el(doc, 'div'); panel.appendChild(list);
      if (role === 'owner') {
        var email = field(doc, 'Email', '', 'tm-email', 'email');
        var roleLab = el(doc, 'label', null, 'Role'), sel = el(doc, 'select'); sel.setAttribute('data-act', 'tm-role'); [['manager', 'Manager (edits the profile and everything below)'], ['editor', (state.biz && state.biz.caps && state.biz.caps.consumer_menu) ? 'Editor (menu, deals, photos, inquiries)' : 'Editor (catalog, photos, inquiries)']].forEach(function (r) { var o = el(doc, 'option', null, r[1]); o.value = r[0]; sel.appendChild(o); }); roleLab.appendChild(sel);
        var save = el(doc, 'button', 'btn', 'Create invite'); save.type = 'button'; save.setAttribute('data-act', 'tm-invite');
        var msg = el(doc, 'p', 'muted', ''); msg.setAttribute('data-act', 'tm-msg');
        panel.appendChild(email.label); panel.appendChild(roleLab); panel.appendChild(save); panel.appendChild(msg);
        save.addEventListener('click', function () {
          var to = email.input.value.trim();
          rpc(win, token, 'team_invite', { p_email: to, p_role: sel.value }).then(function (r) {
            msg.textContent = '';
            var d = r.ok ? r.data : null;
            if (d && d.ok && d.token) {
              msg.textContent = 'Invite code for ' + to + ' (one use, 72 hours): ';
              var code = el(doc, 'code', 'mono', d.token); code.setAttribute('data-act', 'tm-code'); msg.appendChild(code);
              msg.appendChild(el(doc, 'span', null, ' Send it to them. They sign in with that email address, open Account, and paste it under Join a business team.'));
              if (win.navigator && win.navigator.clipboard && win.navigator.clipboard.writeText) {
                var copy = el(doc, 'button', 'btn ghost', 'Copy code'); copy.type = 'button'; copy.setAttribute('data-act', 'tm-copy');
                copy.addEventListener('click', function () { win.navigator.clipboard.writeText(d.token).then(function () { copy.textContent = 'Copied'; }, function () { copy.textContent = 'Select the code and copy it'; }); });
                msg.appendChild(copy);
              }
              email.input.value = ''; loadList();
            } else if (d && d.error === 'limit') msg.textContent = 'Too many invites. Try again tomorrow.';
            else if (d && d.error === 'email') msg.textContent = 'Enter a valid email address.';
            else msg.textContent = why(r, 'Could not create the invite. Try again.');
          });
        });
      }
      function loadList() {
        list.textContent = '';
        rpc(win, token, 'my_team', {}).then(function (r) {
          if (!r.ok) { list.appendChild(el(doc, 'p', 'muted', 'Could not load the team. Try again.')); return; }
          var rows = Array.isArray(r.data) ? r.data : [];
          rows.forEach(function (m) {
            var row = el(doc, 'p', null, (m.display_name ? m.display_name + ' · ' : '') + (m.email || '') + ' · ' + m.role + (m.status && m.status !== 'active' ? ' (' + m.status + ')' : ''));
            if (role === 'owner' && m.role !== 'owner') {
              var rev = el(doc, 'button', 'btn ghost', 'Remove'); rev.type = 'button'; rev.setAttribute('aria-label', 'Remove ' + (m.email || 'this member'));
              rev.addEventListener('click', function () { rpc(win, token, 'team_revoke', { p_member: m.member_id }).then(function (rr) { if (rr.ok) loadList(); else list.insertBefore(el(doc, 'p', 'muted', why(rr, 'Could not remove that member.')), list.firstChild); }); });
              row.appendChild(rev);
            }
            list.appendChild(row);
          });
        });
      }
      loadList();
    }
    // W27: every license on this login with where it honestly stands, and the form that adds another. Drawn only when the server answers my_licenses (before the SQL is applied nothing is drawn).
    // Adding runs the same check as sign-up and never approves: a license that passes the check waits for a person on our team. Owners and managers only; the server checks the role again.
    var LIC_STATE = { approved: 'Approved', pending: 'Pending manual review', flagged: 'Flagged', not_found: 'Not found', paused: 'Paused', revoked: 'Removed' };
    var LIC_NOTE = {
      approved: 'This license is on your account.',
      pending: 'Checked against the state record. A person on our team reviews it next; it joins your account, and the business switcher, once approved. Nothing else is needed from you.',
      flagged: 'We could not match this license number and legal name to the state record. Check both exactly as the state shows them, then add it again. If both are right, write to us and a person will review it.',
      not_found: 'No license with that number is in the state record we check. Check the number and add it again.',
      paused: 'This license is not live in the state record, or it is on hold, so it is switched off for now.',
      revoked: 'This license is no longer on your account.'
    };
    function licenses(biz) {
      var canAdd = biz.role === 'owner' || biz.role === 'manager';
      var box = el(doc, 'section', 'dash-licenses'); box.setAttribute('data-act', 'licenses'); box.hidden = true;
      box.appendChild(el(doc, 'h3', null, 'Your licenses'));
      var list = el(doc, 'div'); list.setAttribute('data-act', 'license-list'); box.appendChild(list);
      function draw(rows) {
        while (list.firstChild) list.removeChild(list.firstChild);
        rows.forEach(function (x) {
          var row = el(doc, 'div', 'dash-license'); row.setAttribute('data-license', String(x.license)); row.setAttribute('data-state', String(x.state));
          row.appendChild(el(doc, 'p', null, String(x.name || x.license)));
          row.appendChild(el(doc, 'p', 'mono', String(x.license)));
          var chip = el(doc, 'span', 'dash-chip', x.state === 'approved' && x.active ? 'Approved · active now' : (LIC_STATE[x.state] || String(x.state))); chip.setAttribute('data-state', String(x.state));
          row.appendChild(chip);
          row.appendChild(el(doc, 'p', 'muted', LIC_NOTE[x.state] || ''));
          if (x.state === 'approved' && !x.active && x.business_id) {
            var sw = el(doc, 'button', 'btn ghost', 'Switch to this license'); sw.type = 'button'; sw.setAttribute('data-act', 'license-switch'); sw.setAttribute('aria-label', 'Switch to license ' + x.license);
            sw.addEventListener('click', function () {
              sw.disabled = true;
              rpc(win, token, 'switch_business', { p_business: String(x.business_id) }).then(function (r) {
                if (r.ok) { if (win.location && win.location.reload) win.location.reload(); } else { sw.disabled = false; note.textContent = why(r, 'Could not switch. Try again.'); }
              });
            });
            row.appendChild(sw);
          }
          if (x.state === 'pending' && x.check_id && canAdd) {   // W29: take back a request that is still waiting for review (the server only withdraws the caller's own pending request)
            var wd = el(doc, 'button', 'btn ghost', 'Withdraw request'); wd.type = 'button'; wd.setAttribute('data-act', 'license-withdraw'); wd.setAttribute('aria-label', 'Withdraw the request for license ' + x.license);
            wd.addEventListener('click', function () {
              wd.disabled = true;
              rpc(win, token, 'withdraw_license_request', { p_check: String(x.check_id) }).then(function (r) {
                if (r.ok) { note.textContent = r.data && r.data.withdrawn === false ? 'That request was already withdrawn.' : 'Request withdrawn. You can add the license again any time.'; load(); }
                else { wd.disabled = false; note.textContent = why(r, 'Could not withdraw that request. Try again.'); }
              });
            });
            row.appendChild(wd);
          }
          list.appendChild(row);
        });
      }
      var note = el(doc, 'p', 'muted', ''); note.setAttribute('role', 'status'); note.setAttribute('data-act', 'license-msg');
      function load() {
        return rpc(win, token, 'my_licenses', {}).then(function (r) {
          if (!r.ok || !Array.isArray(r.data)) return;
          draw(r.data); box.hidden = false;
        });
      }
      if (canAdd) {
        box.appendChild(el(doc, 'h3', null, 'Add a license'));
        box.appendChild(el(doc, 'p', 'muted', 'Run more than one licensed business from this account. We check the license against the state record the same way sign-up does. A person on our team approves it before it appears here.'));
        var num = field(doc, 'License number', '', 'license-number'); num.input.setAttribute('autocomplete', 'off'); num.input.setAttribute('spellcheck', 'false'); num.input.setAttribute('maxlength', '24');
        var nm = field(doc, 'Legal name on the license', '', 'license-name'); nm.input.setAttribute('autocomplete', 'off'); nm.input.setAttribute('maxlength', '200');
        box.appendChild(num.label); box.appendChild(nm.label);
        var go = el(doc, 'button', 'btn', 'Check and add license'); go.type = 'button'; go.setAttribute('data-act', 'license-add'); box.appendChild(go);
        go.addEventListener('click', function () {
          var n = num.input.value.trim(), l = nm.input.value.trim();
          if (!n || !l) { note.textContent = 'Enter the license number and the legal name exactly as the state shows them.'; return; }
          go.disabled = true; note.textContent = 'Checking…';
          rpc(win, token, 'add_license', { p_license: n, p_legal_name: l }).then(function (r) {
            go.disabled = false;
            if (!r.ok) { note.textContent = r.status === 403 ? 'Only an owner or manager of an approved business can add a license.' : why(r, 'Could not check that license. Try again in a moment.'); return; }
            var d = r.data || {}, s = String(d.state || '');
            note.textContent = s === 'pending' && d.added === false ? 'This license is already on your account and waiting for review.' : (LIC_NOTE[s] || 'Done.');
            if (s === 'pending' && d.added !== false) { num.input.value = ''; nm.input.value = ''; }
            load();
          });
        });
      }
      box.appendChild(note);
      panel.appendChild(box);
      load();
    }
    function verification(biz) {
      panel.appendChild(el(doc, 'h2', null, 'License'));
      var L = biz.license || {};
      panel.appendChild(el(doc, 'p', null, biz.role === 'owner' ? 'This account is approved for this license.' : 'You are ' + (biz.role === 'editor' ? 'an ' : 'a ') + (biz.role || 'member') + ' on this account.'));
      panel.appendChild(el(doc, 'p', 'mono', L.number || ''));
      if (L.status) panel.appendChild(el(doc, 'p', null, L.status));
      panel.appendChild(el(doc, 'p', 'muted', 'If the name on the account does not match the state record, upload a document for a person on our team to review. It is never shown on the public listing.'));
      var input = el(doc, 'input'); input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp,application/pdf'; input.setAttribute('data-act', 'claim-file'); input.setAttribute('aria-label', 'Document that shows the name on this license');   // the only control on the License tab: named for assistive tech (axe: label)
      panel.appendChild(input);
      var msg = say('');
      input.addEventListener('change', function () {
        var file = input.files && input.files[0]; if (!file) return;
        upload(file, 'claim', null).then(function (r) { msg.textContent = r.ok ? 'Uploaded for review.' : upMsg(r.error); });
      });
      licenses(biz);
      if (biz.role === 'owner') {
        var rel = el(doc, 'button', 'btn ghost', 'Release this business'); rel.type = 'button'; rel.setAttribute('data-act', 'release');
        panel.appendChild(rel);
        var armed = false;   // two steps: this removes the business from the account, so the first click only asks
        rel.addEventListener('click', function () {
          if (!armed) { armed = true; rel.textContent = 'Yes, release this business'; rel.className = 'btn ghost danger'; msg.setAttribute('data-armed', 'true'); msg.textContent = 'This deletes the photos of this business, ends its approval and removes everyone on the team from it. Click again to confirm.'; var no = el(doc, 'button', 'btn ghost', 'Cancel'); no.type = 'button'; no.setAttribute('data-act', 'release-cancel'); no.addEventListener('click', function () { armed = false; rel.textContent = 'Release this business'; rel.className = 'btn ghost'; msg.removeAttribute('data-armed'); msg.textContent = ''; if (no.parentNode) no.parentNode.removeChild(no); }); rel.parentNode.insertBefore(no, rel.nextSibling); return; }
          rpc(win, token, 'release_my_business', {}).then(function (r) {
            msg.textContent = r.ok ? 'This business is no longer on your account. You can delete the account from Your data.' : 'Could not release. Transfer ownership first if someone else should keep it.';
            if (r.ok && r.data && r.data.paths && win.fetch) {
              var cfg = win.FMW_CONFIG.authProject;
              win.fetch(cfg.url + '/functions/v1/fmw-upload-media', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'purge', paths: r.data.paths }) });
            }
          });
        });
      }
    }
    return rpc(win, token, 'my_business', {}).then(function (r) { return r.ok && r.data ? probeTabs(win, token, r.data).then(function () { return r; }) : r; }).then(function (r) {
      if (!r.ok || !r.data) { say('Business tools are not available for this account yet.'); return 'off'; }
      state.biz = r.data;
      LABELS.catalog = catalogTitle(r.data.caps);
      LABELS.profile = win.FMW_CONFIG && win.FMW_CONFIG.hours && r.data.caps && r.data.caps.hours && !hasTab('hours') ? 'Profile & hours' : 'Profile';   // hours are on their own tab when it is registered (js/dashboard-hours.js)
      var order = panelsFor(r.data.role, r.data.caps), more = extraTabs(win, r.data.role, r.data), ids = order.slice();
      more.forEach(function (x) {   // each extra goes after the tab it asks for (when that tab is there), else just before License, else last
        var a = x.after ? ids.indexOf(x.after) : -1, v = ids.indexOf('verification');
        ids.splice(a >= 0 ? a + 1 : (v >= 0 ? v : ids.length), 0, x.key);
      });
      ids.push('account');   // last: the account cards (sign-in, password, data) live here
      var labels = ids.map(function (tab) {
        var ex = more.filter(function (x) { return x.key === tab; })[0], text = ex ? (typeof ex.label === 'function' ? ex.label(win.FMW_COPY) : ex.label) : (LABELS[tab] || tab);
        return String(text == null ? tab : text);
      });
      function fill(into, cls) {
        ids.forEach(function (tab, i) {
          var b = el(doc, 'button', cls || null, labels[i]); b.type = 'button'; b.setAttribute('data-tab', tab);
          var ic = tabIcon(doc, tab); if (ic) { if (b.insertBefore && b.firstChild) b.insertBefore(ic, b.firstChild); else b.appendChild(ic); }
          b.addEventListener('click', function () { show(tab); var h = panel.querySelector('h2'); if (h) { h.setAttribute('tabindex', '-1'); if (h.focus) h.focus(); } }); into.appendChild(b);
        });
      }
      fill(nav);
      railNav = adoptRail(doc, win, r.data, fill); drawerNav = win.FMW_DASH_DRAWER || null;
      // a phone does not get a 2000px strip of pills: the tabs live in the menu drawer, and one button opens it (the pills are hidden with the rail, see css)
      if (drawerNav && typeof shell.insertBefore === 'function') {
        var om = el(doc, 'button', 'btn ghost dash-open-menu', 'Dashboard menu'); om.type = 'button'; om.setAttribute('data-act', 'open-menu');
        om.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation();   // the page closes the drawer on any click outside the menu: without this the same click that opens it bubbles up and closes it again (390px: the drawer never showed)
          var mb = doc.getElementById ? doc.getElementById('menu-btn') : null; if (mb && mb.click && mb.getAttribute && mb.getAttribute('aria-expanded') !== 'true') mb.click(); });
        shell.insertBefore(om, nav);
      }
      // a count badge on a tab (the Orders tab shows how many new orders are waiting): FMW_DASH_BADGE(tab, n) redraws it on the pill, rail and drawer buttons; 0 removes it
      win.FMW_DASH_BADGE = function (tabKey, count) {
        [nav, railNav, drawerNav].forEach(function (n2) { if (!n2) return; buttonsIn(n2).forEach(function (b) {
          if (b.getAttribute('data-tab') !== tabKey) return;
          var old = b.querySelector ? b.querySelector('.dash-badge') : null; if (old && old.parentNode) old.parentNode.removeChild(old);
          var c = Math.floor(Number(count)); if (c > 0) { var sp = el(doc, 'span', 'dash-badge', c > 99 ? '99+' : String(c)); sp.setAttribute('aria-label', c + ' new'); b.appendChild(sp); }
        }); });
      };
      if (ids.indexOf('orders') >= 0) rpc(win, token, 'order_counts', {}).then(function (oc) { if (oc && oc.ok && oc.data) win.FMW_DASH_BADGE('orders', oc.data.placed); });
      if (VW && VW.setListing) listingId(win, r.data).then(function (id) { if (id) VW.setListing(id); });
      show(String((win.location && win.location.hash) || '') === '#preview' && ids.indexOf('preview') >= 0 ? 'preview' : 'overview');   // the header's Customer button lands on the private Preview when the listing is not published
      // A login that holds several licensed businesses (W13) picks which one the dashboard acts on. One business, or the SQL not applied yet: nothing is drawn.
      rpc(win, token, 'my_businesses', {}).then(function (rb) {
        var rows = rb.ok && Array.isArray(rb.data) ? rb.data : [];
        if (rows.length < 2) return;
        var lab = el(doc, 'label', 'dash-switch', 'Business '), sel = el(doc, 'select'); sel.setAttribute('data-act', 'biz-switch'); sel.setAttribute('aria-label', 'Switch business');
        rows.forEach(function (b) { var o = el(doc, 'option', null, String(b.name || b.license) + ' · ' + String(b.license)); o.value = String(b.business_id); if (b.active) o.selected = true; sel.appendChild(o); });
        lab.appendChild(sel); if (typeof shell.insertBefore === 'function') shell.insertBefore(lab, nav); else shell.appendChild(lab);
        sel.addEventListener('change', function () {
          sel.disabled = true;
          rpc(win, token, 'switch_business', { p_business: sel.value }).then(function (r) {
            if (r.ok) { if (win.location && win.location.reload) win.location.reload(); } else { sel.disabled = false; say(why(r, 'Could not switch business. Try again.')); }
          });
        });
      });
      return 'dashboard';
    }, function () { say('Business tools are not available for this account yet.'); return 'off'; });
  }
  // The invite code card: for a signed-in account that is not (yet) a member of any business. team_accept checks the code and that the signed-in email is the invited one.
  function joinCard(doc, holder, ctx) {
    var win = ctx.win, sec = el(doc, 'details', 'dash dash-join'); sec.setAttribute('data-state', 'join-team');   // collapsed: most signed-in accounts are customers and never need it
    sec.appendChild(el(doc, 'summary', null, 'Have a business invite code?'));
    var panel = el(doc, 'div', 'dash-panel'); sec.appendChild(panel);
    panel.appendChild(el(doc, 'h2', null, 'Join a business team'));
    panel.appendChild(el(doc, 'p', 'muted', 'Invited to help run a business on Find My Weed? Sign in with the email address that was invited, then paste the invite code here.'));
    var f = field(doc, 'Invite code', '', 'inv-code'); f.input.setAttribute('autocomplete', 'off'); f.input.setAttribute('spellcheck', 'false'); panel.appendChild(f.label);
    var btn = el(doc, 'button', 'btn', 'Join this business'); btn.type = 'button'; btn.setAttribute('data-act', 'inv-join'); panel.appendChild(btn);
    var msg = el(doc, 'p', 'muted', ''); msg.setAttribute('role', 'status'); msg.setAttribute('data-act', 'inv-msg'); panel.appendChild(msg);
    btn.addEventListener('click', function () {
      var code = f.input.value.trim();
      if (!/^[0-9a-f]{64}$/i.test(code)) { msg.textContent = 'That does not look like an invite code. Paste the whole code you were sent.'; return; }
      btn.disabled = true; msg.textContent = 'Checking…';
      rpc(win, ctx.token, 'team_accept', { p_token: code }).then(function (r) {
        btn.disabled = false;
        if (r.ok && r.data && r.data.ok) {
          msg.textContent = 'You have joined this business. ';
          var go = el(doc, 'button', 'btn', 'Open business tools'); go.type = 'button'; go.addEventListener('click', function () { if (win.location && win.location.reload) win.location.reload(); }); msg.appendChild(go);
        } else msg.textContent = r.status === 403 ? 'That code did not work. Check that you signed in with the invited email, and that the code is less than 72 hours old and not used yet.' : why(r, 'Could not join. Try again.');
      });
    });
    holder.appendChild(sec); return sec;
  }
  // For any signed-in account: the dashboard when it belongs to a business (owner, manager or editor), otherwise the join card. -> Promise of 'dashboard' | 'join'.
  function mountMember(doc, box, ctx) {
    var holder = el(doc, 'div'); box.appendChild(holder);
    return rpc(ctx.win, ctx.token, 'my_business', {}).then(function (r) {
      if (r.ok && r.data) { mount(doc, holder, ctx); return 'dashboard'; }
      joinCard(doc, holder, ctx); return 'join';
    });
  }
  var api = { mount: mount, registerTab: registerTab, hasTab: hasTab, mountMember: mountMember, joinCard: joinCard, why: why, panelsFor: panelsFor, catalogTitle: catalogTitle, httpsUrl: httpsUrl, RETAIL: RETAIL, WHOLESALE: WHOLESALE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FMW_DASHBOARD = api;
})(typeof window !== 'undefined' ? window : globalThis);
