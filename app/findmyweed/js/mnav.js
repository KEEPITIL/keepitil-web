// PHONE bottom bar behaviour (Joe 2026-11-28). Loaded by the markup tools/bottomnav.js writes (only while site.json "mobileNav" is true) and used below 768px only.
//   - FMW tab: a chat-styled finder over the site's OWN data (no AI, no backend): a text box, category chips, and replies built from the existing name / brand / place data. A category chip is drawn
//     ONLY when its page or data exists and has rows (categories(): Doctors has no data, Services has no category rows, Learn needs site.json "learn" and a published guide, Deals has no public list).
//     Never a "coming soon" chip.
//   - More tab: a full-screen list (moreItems()): Orders only with order-ahead on, signed in, and not inside the store app; Learn only with "learn"; the store app never gets cart or Orders.
// Pure helpers are exported for tests/mobile-nav.test.js; the browser part runs only when a #mnav bar is on the page.
(function (root) {
  'use strict';
  var FALLBACK_MAILTO = 'mailto:info@keepitil.com?subject=Report%20an%20unlicensed%20seller';

  // ---- pure helpers -------------------------------------------------------------------------------------------------------------------------------------------------------------
  // facts: { storefront: bool, delivery: bool, brands: n, services: n, learn: n, doctors: n, deals: n } read from our own data files; absent or 0 = the category is not drawn
  function categories(cfg, facts) {
    cfg = cfg || {}; facts = facts || {}; var out = [];
    if (facts.storefront || facts.delivery) out.push({ key: 'shop', label: 'Shops', sub: 'Storefronts and delivery', page: 'dispensaries/' });
    if (facts.deals > 0) out.push({ key: 'deals', label: 'Deals', page: 'dispensaries/?f=deals' });
    if (facts.delivery) out.push({ key: 'delivery', label: 'Delivery', page: 'delivery/' });
    if (facts.storefront) out.push({ key: 'dispensaries', label: 'Storefronts', page: 'dispensaries/' });
    if (facts.brands > 0) out.push({ key: 'brands', label: 'Brands', page: 'brands/' });
    if (facts.services > 0) out.push({ key: 'services', label: 'Services', page: 'services/' });
    if (cfg.learn === true && facts.learn > 0) out.push({ key: 'learn', label: 'Learn', page: 'learn/' });
    if (facts.doctors > 0 && facts.doctorsPage === true) out.push({ key: 'doctors', label: 'Doctors', page: 'doctors/' });
    return out;
  }
  // st: { signedIn: bool, inStoreApp: bool, reportHref: string, theme: 'system'|'light'|'dark' }. Returns rows in display order; { key:'theme' } is drawn as the 3-way switch.
  var FEEDBACK_MAILTO = 'mailto:info@keepitil.com?subject=Find%20My%20Weed%20feedback';
  function moreItems(cfg, st) {
    cfg = cfg || {}; st = st || {}; var acct = cfg.accounts === true, out = [];
    // SIGNED OUT (Joe 2026-11-29): the More page is exactly three things, in order: the Create-account / Sign-in card, Feedback (a mailto, no form, no backend) and Help. Nothing else; Terms, Privacy and the
    // seller report stay in the site footer. Accounts off: no card (there is nothing to create), just Feedback and Help.
    if (st.signedIn !== true) {
      if (acct) out.push({ key: 'account-card', card: true, create: { label: 'Create an account', page: 'signup?as=customer' }, signin: { label: 'Sign in', page: 'signup?mode=signin' } });
      out.push({ key: 'feedback', label: 'Feedback', href: FEEDBACK_MAILTO, external: true, note: 'Tell us what is working and what is not.' }, { key: 'help', label: 'Help', page: 'help' });
      return out;
    }
    if (cfg.orderAhead === true && st.signedIn === true && st.inStoreApp !== true) out.push({ key: 'orders', label: 'Orders', page: 'account.html#orders' });
    if (cfg.favorites === true && acct) out.push({ key: 'favorites', label: 'Favorites', page: 'account.html#saved' });
    if (acct) out.push(st.signedIn === true ? { key: 'account', label: 'Account', page: 'account.html' } : { key: 'signin', label: 'Sign in', page: 'signup.html?mode=signin' });
    if (cfg.learn === true) out.push({ key: 'learn', label: 'Learn', page: 'learn/' });
    out.push({ key: 'help', label: 'Help', page: 'help.html' }, { key: 'about', label: 'About', page: 'about.html' }, { key: 'business', label: 'For business', page: 'business/' });
    out.push({ key: 'report', label: 'Report an unlicensed seller', href: st.reportHref || FALLBACK_MAILTO, external: true });
    out.push({ key: 'terms', label: 'Terms', page: 'terms.html' }, { key: 'privacy', label: 'Privacy', page: 'privacy.html' });
    out.push({ key: 'theme', label: 'Appearance' });
    if (st.signedIn === true) out.push({ key: 'signout', label: 'Sign out', page: 'account.html?signout=1' });
    return out;
  }
  // a typed text -> replies from OUR data. F = js/fmw.js (nameKey, nameIds, bizNameMatches, cleanQuery); data = { names, biz, brands, index }
  // The finder's business rows must be told apart: the names file has only id + name, so the kind and place come from the listings index (storefront -> city, delivery -> county),
  // and rows of the SAME business in the same place (e.g. its REC and its MED license) are ONE row noting how many licenses it holds. The first row's page is the link.
  function bizRows(list, index) {
    var by = {}, ls = (index && Array.isArray(index.listings)) ? index.listings : [];
    if (!bizRows.cache || bizRows.cache.src !== ls) { var m = {}; ls.forEach(function (x) { if (x && x.license) m[String(x.license).toLowerCase()] = x; }); bizRows.cache = { src: ls, map: m }; }
    var out = [];
    (list || []).forEach(function (b) {
      var x = bizRows.cache.map[String(b.id).toLowerCase()], sub = b.sub || '';
      if (!sub && x) { var kind = x.storefront ? 'Storefront' : x.delivery ? 'Delivery' : 'Business', place = x.storefront ? (x.city || x.county || '') : (x.county ? x.county + ' County' : ''); sub = [kind, place].filter(Boolean).join(' \u00b7 '); }
      var key = String(b.name).toLowerCase() + '|' + sub.toLowerCase();
      if (by[key] === undefined) { by[key] = out.length; out.push({ id: b.id, name: b.name, sub: sub, n: 1 }); } else out[by[key]].n += 1;
    });
    out.forEach(function (r) { if (r.n > 1) r.sub = (r.sub ? r.sub + ' \u00b7 ' : '') + r.n + ' licenses'; });
    return out;
  }
  // a category also matches on its own key (never shown), singular or plural, so an older word still finds the renamed category
  function keyMatch(k, q) { var stem = String(k || '').toLowerCase().replace(/ies$|s$/, ''); return !!stem && (String(k).toLowerCase().indexOf(q) >= 0 || (q.length >= stem.length && q.indexOf(stem) === 0)); }
  function find(q, data, F, cats) {
    var text = F.cleanQuery(q), out = { q: text, biz: [], brands: [], places: [], cats: [] };
    if (!text) return out; data = data || {};
    var key = F.nameKey(text);
    F.nameIds(data.names, text).slice(0, 5).forEach(function (id) {
      var row = ((data.names && data.names.names) || []).filter(function (r) { return r && r[0] === id; })[0];
      if (row) out.biz.push({ id: row[0], name: row[1] });
    });
    if (data.biz) F.bizNameMatches(data.biz, text, 3).forEach(function (r) { if (out.biz.length < 6) out.biz.push({ id: r[0], name: r[1], sub: r[2] || '' }); });
    ((data.brands && data.brands.brands) || []).forEach(function (b) { if (key && out.brands.length < 3 && b && b.name && F.nameKey(b.name).indexOf(key) >= 0) out.brands.push({ slug: b.slug, name: b.name, sub: b.category || '' }); });
    var seen = {};
    ((data.index && data.index.places) || []).forEach(function (p) { if (key && out.places.length < 4 && p && p.name && !seen[p.name] && F.nameKey(p.name).indexOf(key) >= 0) { seen[p.name] = true; out.places.push({ name: p.name }); } });
    (cats || []).forEach(function (c) { if (key && (F.nameKey(c.label).indexOf(key) >= 0 || keyMatch(c.key, key)) && out.cats.length < 3) out.cats.push(c); });
    return out;
  }
  // focus trap: given the number of focusable controls, the one holding focus (-1 = none inside) and the direction, the index that gets focus next (wraps both ways)
  function trapIndex(count, current, backwards) {
    if (!(count > 0)) return -1;
    if (current < 0 || current >= count) return backwards ? count - 1 : 0;
    return backwards ? (current === 0 ? count - 1 : current - 1) : (current === count - 1 ? 0 : current + 1);
  }
  var api = { categories: categories, moreItems: moreItems, FEEDBACK_MAILTO: FEEDBACK_MAILTO, find: find, bizRows: bizRows, trapIndex: trapIndex, FALLBACK_MAILTO: FALLBACK_MAILTO };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.FMW_MNAV = api;

  // ---- browser part -------------------------------------------------------------------------------------------------------------------------------------------------------------
  var win = root, doc = win.document; if (!doc || !doc.getElementById) return;
  var bar = doc.getElementById('mnav'); if (!bar) return;
  var cfg = win.FMW_CONFIG || {}, F = win.FMW, body = doc.body;
  var deep = !!(body.getAttribute('data-county') || body.getAttribute('data-deep') || body.getAttribute('data-page') === 'notfound');
  var P = deep ? (cfg.basePath || '') + '/' : '';
  // The two full-screen panels are NOT in the page markup: they are built here, once, the first time a tab opens one (so a page carries no dialog and no second form until the visitor asks for it).
  var finder = null, locRow = null, locText = null, locBtn = null, more = null, thread = null, chips = null, form = null, input = null, list = null, built = false;
  var tabs = {}; Array.prototype.forEach.call(bar.querySelectorAll('.mnav-tab'), function (t) { tabs[t.getAttribute('data-tab')] = t; });
  var baseActive = bar.getAttribute('data-active') || '', openKey = '', data = null, facts = null, loading = null, slugOf = {};

  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function inStoreApp() {   // the same bridge answer js/pages.js freezes; read at use time so a late script cannot matter
    if (win.FMW_IN_STORE_APP === true) return true;
    var c = win.Capacitor; try { return !!c && ((typeof c.isNativePlatform === 'function' && c.isNativePlatform() === true) || (typeof c.getPlatform === 'function' && c.getPlatform() !== 'web')); } catch (e) { return false; }
  }
  function signedIn() { var S = win.FMW_SESSION; return cfg.accounts === true && !!S && S.signedIn === true; }
  function href(page) { return P + page; }
  function highlight() { Object.keys(tabs).forEach(function (k) { var panel = k === 'fmw' || k === 'more', on = openKey ? k === openKey : (!panel && k === baseActive); tabs[k].removeAttribute('aria-current'); tabs[k].removeAttribute('aria-pressed'); if (on) tabs[k].setAttribute(panel ? 'aria-pressed' : 'aria-current', panel ? 'true' : 'page'); }); }
  var SVGNS = 'http://www.w3.org/2000/svg';
  function icon(paths) { var v = doc.createElementNS(SVGNS, 'svg'); v.setAttribute('class', 'mnav-ico'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.setAttribute('focusable', 'false'); paths.forEach(function (d) { var q = doc.createElementNS(SVGNS, 'path'); q.setAttribute('d', d); v.appendChild(q); }); return v; }
  function panelHead(id, title) { var h = el('div', 'mnav-ph'), h2 = el('h2', '', title); h2.id = id; var x = el('button', 'mnav-x'); x.type = 'button'; x.setAttribute('data-close', ''); x.setAttribute('aria-label', 'Close'); x.appendChild(icon(['M6 6l12 12M18 6 6 18'])); x.addEventListener('click', function () { close(); }); h.appendChild(h2); h.appendChild(x); return h; }
  function panel(id, labelledby) { var n = el('section', 'mnav-panel'); n.id = id; n.setAttribute('role', 'dialog'); n.setAttribute('aria-modal', 'true'); n.setAttribute('aria-labelledby', labelledby); n.hidden = true; return n; }
  function build() {
    if (built) return; built = true;
    finder = panel('fmw-finder', 'fmw-finder-h'); finder.appendChild(panelHead('fmw-finder-h', 'Find My Weed'));
    // the Location chooser lives HERE (the phone header is one row: wordmark, search, bell): "<place> · Change". Change closes the sheet and opens the header's own Location panel, the same chooser as before.
    locRow = el('div', 'fmw-loc'); locRow.appendChild(icon(['M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z', 'M12 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z'])); locText = el('span', 'fmw-loc-t', 'California');
    locBtn = el('button', 'fmw-loc-change', 'Change'); locBtn.type = 'button'; locBtn.setAttribute('data-act', 'change-location'); locBtn.setAttribute('aria-label', 'Change location');
    locBtn.addEventListener('click', function () { close(); var b = doc.getElementById('loc-btn'); if (b && b.click) b.click(); });
    locRow.appendChild(locText); locRow.appendChild(doc.createTextNode(' \u00b7 ')); locRow.appendChild(locBtn); finder.appendChild(locRow);
    thread = el('ol', 'fmw-thread'); thread.id = 'fmw-thread'; thread.setAttribute('aria-live', 'polite');
    var hi = el('li', 'fmw-msg fmw-bot'); hi.appendChild(el('span', 'fmw-who', 'Find My Weed')); hi.appendChild(doc.createTextNode('What are you looking for? Type a storefront, brand or place, or pick a category.')); thread.appendChild(hi); finder.appendChild(thread);
    chips = el('div', 'fmw-chips'); chips.id = 'fmw-chips'; chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Browse by category'); finder.appendChild(chips);
    form = el('form', 'fmw-form'); form.id = 'fmw-form'; form.setAttribute('role', 'search'); form.action = href('dispensaries/'); form.method = 'get';
    var lab = el('label', 'sr', 'What are you looking for?'); lab.setAttribute('for', 'fmw-q');
    input = el('input'); input.id = 'fmw-q'; input.name = 'q'; input.type = 'search'; input.placeholder = 'What are you looking for?'; input.maxLength = 80; input.setAttribute('autocomplete', 'off'); input.setAttribute('autocorrect', 'off'); input.setAttribute('autocapitalize', 'off'); input.setAttribute('spellcheck', 'false'); input.setAttribute('enterkeyhint', 'search');
    var send = el('button', 'fmw-send'); send.type = 'submit'; send.setAttribute('aria-label', 'Search'); send.appendChild(icon(['M4 12 20 5l-4 14-4-5.5z', 'm12 13.5 8-8.5']));
    form.appendChild(lab); form.appendChild(input); form.appendChild(send); finder.appendChild(form);
    form.addEventListener('submit', function (e) { e.preventDefault(); var q = F && F.cleanQuery ? F.cleanQuery(input.value) : input.value.trim(); if (!q) return; input.value = ''; reply(q); });
      more = panel('more-panel', 'more-h'); more.appendChild(panelHead('more-h', 'More'));
    list = el('ul', 'more-list'); list.id = 'more-list'; more.appendChild(list);
    var ver = bar.getAttribute('data-version'); var vp = el('p', 'more-ver', 'Find My Weed' + (ver ? ' ' + ver : '')); vp.id = 'more-ver'; more.appendChild(vp);
    body.appendChild(finder); body.appendChild(more);
  }
  // A panel is modal (aria-modal="true"): while one is open the page behind it is inert, Tab / Shift+Tab stay inside it, Escape or the close button closes it, and focus goes back to the tab that opened it.
  var BEHIND = ['body > header', 'body > main', 'body > footer', 'body > .draft', 'body > #side-rail'], opener = null;
  function behind(on) { BEHIND.forEach(function (sel) { Array.prototype.forEach.call(doc.querySelectorAll(sel), function (n) { if (on) n.setAttribute('inert', ''); else n.removeAttribute('inert'); }); }); }
  function panelOf(k) { return k === 'fmw' ? finder : k === 'more' ? more : null; }
  function focusables(p) { return Array.prototype.filter.call(p.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'), function (n) { return !n.hidden && n.offsetParent !== null; }); }
  function close() { var back = opener; setOpen(''); if (back && back.focus) back.focus(); }
  function setOpen(key) {
    if (key) build();
    var was = openKey; if (key && !was) opener = (doc.activeElement && bar.contains(doc.activeElement)) ? doc.activeElement : tabs[key];
    if (key && was && key !== was) opener = tabs[key];
    openKey = key; behind(!!key); var f = key === 'fmw', m = key === 'more';
    if (built) { finder.hidden = !f; more.hidden = !m; } tabs.fmw.setAttribute('aria-expanded', f ? 'true' : 'false'); tabs.more.setAttribute('aria-expanded', m ? 'true' : 'false');
    body.classList.toggle('mnav-open', !!key); highlight();
    if (f) { refreshLocation(); loadFacts(); if (input && win.matchMedia && win.matchMedia('(max-width:767px)').matches) input.focus(); }
    if (m) drawMore();
    if (key && !(f && input && win.matchMedia && win.matchMedia('(max-width:767px)').matches)) { var first = focusables(panelOf(key))[0]; if (first) first.focus(); }
  }
  function refreshLocation() { var n = doc.getElementById('loc-now'), t = n && String(n.textContent || '').trim(); if (locText) locText.textContent = t || 'California'; }
  function toggle(key) { setOpen(openKey === key ? '' : key); }
  function fetchJson(url, ok) { return F && F.loadPart ? F.loadPart(F.fetchOf(win), url, ok).catch(function () { return null; }) : Promise.resolve(null); }
  function loadFacts() {
    if (loading) return loading;
    var isArr = function (k) { return function (d) { return d && Array.isArray(d[k]); }; };
    loading = Promise.all([
      fetchJson(P + 'data/offered.json', function (d) { return d && typeof d === 'object'; }),
      fetchJson(P + 'data/brands.json', isArr('brands')), fetchJson(P + 'data/business-summary.json', function (d) { return d && d.categories; }),
      fetchJson(P + 'data/learn.json', isArr('items')), fetchJson(P + 'data/doctors.json', isArr('items')),
      fetchJson(P + 'data/listings-names.json', isArr('names')), fetchJson(P + 'data/business-names.json', isArr('names')), fetchJson(P + 'data/listings-index.json', function (d) { return d && Array.isArray(d.places); }),
      fetchJson(P + 'data/listing-slugs.json', function (d) { return d && d.slugs && typeof d.slugs === 'object'; })
    ]).then(function (r) {
      slugOf = {}; Object.keys((r[8] && r[8].slugs) || {}).forEach(function (s) { var id = r[8].slugs[s]; if (/^l[a-z2-7]{10}$/.test(s) && typeof id === 'string') slugOf[id] = s; });   // the opaque slug for a licensed listing, once the slug file has it
      var sum = r[2] && r[2].categories || {}, svc = sum.services && sum.services.count || 0;
      var learnN = ((r[3] && r[3].items) || []).filter(function (i) { return i && i.status === 'published'; }).length, docN = ((r[4] && r[4].items) || []).length;
      data = { names: r[5], biz: r[6], brands: r[1], index: r[7] };
      facts = { storefront: !!(r[0] && r[0].storefront), delivery: !!(r[0] && r[0].delivery), brands: r[1] ? r[1].brands.length : 0, services: svc, learn: learnN, doctors: docN, doctorsPage: false };
      if (!docN) return facts;
      return win.fetch(href('doctors/'), { method: 'HEAD' }).then(function (x) { facts.doctorsPage = !!(x && x.ok); }, function () {}).then(function () { return facts; });   // a Doctors chip needs rows AND a page
    }).then(function () { drawChips(); return facts; });
    return loading;
  }
  function drawChips() {
    clear(chips); categories(cfg, facts).forEach(function (c) {
      var a = el('a', 'fmw-chip'); a.href = href(c.page); a.setAttribute('data-cat', c.key); a.appendChild(el('span', 'fmw-chip-t', c.label)); if (c.sub) a.appendChild(el('span', 'fmw-chip-s', c.sub)); chips.appendChild(a);
    });
    chips.hidden = !chips.firstChild;
  }
  function say(who, node) { var li = el('li', 'fmw-msg ' + (who === 'me' ? 'fmw-me' : 'fmw-bot')); if (who !== 'me') li.appendChild(el('span', 'fmw-who', 'Find My Weed')); li.appendChild(node); thread.appendChild(li); li.scrollIntoView && li.scrollIntoView({ block: 'end' }); return li; }
  function linkRow(label, sub, to) { var a = el('a', 'fmw-hit'); a.href = to; a.appendChild(el('span', 'fmw-hit-t', label)); if (sub) a.appendChild(el('span', 'fmw-hit-s', sub)); return a; }
  function reply(q) {
    say('me', el('span', null, q));
    var wait = say('bot', el('span', null, '…'));
    loadFacts().then(function () {
      var r = find(q, data, F, categories(cfg, facts)), box = el('div', 'fmw-reply'), n = r.biz.length + r.brands.length + r.places.length + r.cats.length;
      box.appendChild(el('p', 'fmw-line', n ? 'Here is what I found for “' + r.q + '”:' : 'I found no business, brand or place named “' + r.q + '”. You can still search everything:'));
      bizRows(r.biz, data && data.index).forEach(function (b) { box.appendChild(linkRow(b.name, b.sub, href('listing.html?' + (slugOf[b.id] ? 's=' + slugOf[b.id] : 'id=' + encodeURIComponent(b.id))))); });
      r.brands.forEach(function (b) { box.appendChild(linkRow(b.name, b.sub || 'Brand', href('listing.html?id=' + encodeURIComponent('brand-' + b.slug)))); });
      r.places.forEach(function (p) { box.appendChild(linkRow(p.name, 'Place', href('dispensaries/?q=' + encodeURIComponent(p.name)))); });
      r.cats.forEach(function (c) { box.appendChild(linkRow(c.label, 'Category', href(c.page))); });
      box.appendChild(linkRow('See all results for “' + r.q + '”', null, href('dispensaries/?q=' + encodeURIComponent(r.q))));
      wait.querySelector('span:not(.fmw-who)').replaceWith(box);
    });
  }
  function themeSwitch() {
    var T = win.FMW_THEME, now = T ? T.get() : 'light', wrap = el('div', 'theme-pill'); wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', 'Appearance');
    [['system', 'System'], ['light', 'Bright'], ['dark', 'Dark']].forEach(function (x) {
      var b = el('button', 'theme-opt', x[1]); b.type = 'button'; b.setAttribute('data-theme-choice', x[0]); b.setAttribute('aria-pressed', now === x[0] ? 'true' : 'false');
      b.addEventListener('click', function () { if (T) T.set(x[0]); Array.prototype.forEach.call(doc.querySelectorAll('.theme-opt'), function (o) { o.setAttribute('aria-pressed', o.getAttribute('data-theme-choice') === x[0] ? 'true' : 'false'); }); });
      wrap.appendChild(b);
    });
    return wrap;
  }
  function reportHref() { var a = doc.querySelector('.foot .report-seller a'); return a && a.getAttribute('href') || ''; }
  function drawMore() {
    clear(list); moreItems(cfg, { signedIn: signedIn(), inStoreApp: inStoreApp(), reportHref: reportHref() }).forEach(function (it) {
      var li = el('li', 'more-item'); li.setAttribute('data-more', it.key);
      if (it.card) {   // the signed-out top card: heading, one line, a primary button and a text link
        li.className += ' more-card'; li.appendChild(el('h3', 'more-card-h', 'Create your Find My Weed account'));
        li.appendChild(el('p', 'more-card-p', cfg.orderAhead === true ? 'Create a free account to save, favorite and order ahead.' : 'Create a free account to save and favorite.'));
        var go = el('a', 'more-create', it.create.label); go.href = href(it.create.page); go.setAttribute('data-act', 'create-account'); li.appendChild(go);
        var si = el('a', 'more-signin', it.signin.label); si.href = href(it.signin.page); si.setAttribute('data-act', 'sign-in'); li.appendChild(si);
        list.appendChild(li); return;
      }
      if (it.key === 'theme') { li.appendChild(el('span', 'more-t', it.label)); li.appendChild(themeSwitch()); }
      else { var a = el('a', 'more-link'); a.href = it.href || href(it.page); if (it.external) a.rel = 'noopener'; a.appendChild(el('span', 'more-t', it.label)); if (it.note) a.appendChild(el('span', 'more-s', it.note)); li.appendChild(a); }
      list.appendChild(li);
    });
  }

  // The phone header is ONE row everywhere: wordmark | Search | Alerts. The Search icon opens the same sheet as the FMW tab, with the input focused; Escape / close return focus to it.
  (function headerSearch() {
    var tools = doc.querySelector('.top .hdr-tools'); if (!tools || doc.getElementById('hdr-search-btn')) return;
    var b = el('button', 'icon-btn hdr-icon hdr-search-btn'); b.id = 'hdr-search-btn'; b.type = 'button'; b.setAttribute('aria-label', 'Search'); b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-controls', 'fmw-finder');
    var v = doc.createElementNS(SVGNS, 'svg'); v.setAttribute('class', 'ico'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); v.setAttribute('focusable', 'false');
    var c = doc.createElementNS(SVGNS, 'circle'); c.setAttribute('cx', '11'); c.setAttribute('cy', '11'); c.setAttribute('r', '7'); var pth = doc.createElementNS(SVGNS, 'path'); pth.setAttribute('d', 'm20 20-4-4'); v.appendChild(c); v.appendChild(pth); b.appendChild(v);
    b.addEventListener('click', function () { if (openKey !== 'fmw') setOpen('fmw'); opener = b; if (input && input.focus) input.focus(); });
    tools.insertBefore(b, tools.firstChild);
  })();
  tabs.fmw.addEventListener('click', function () { toggle('fmw'); });
  tabs.more.addEventListener('click', function () { toggle('more'); });
  ['home', 'maps', 'brands'].forEach(function (k) { if (tabs[k]) tabs[k].addEventListener('click', function () { if (openKey) setOpen(''); }); });
  doc.addEventListener('keydown', function (e) {
    if (!openKey) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    var list = focusables(panelOf(openKey)), at = list.indexOf(doc.activeElement), to = trapIndex(list.length, at, e.shiftKey);
    if (to < 0) { e.preventDefault(); return; }
    if (at < 0 || (!e.shiftKey && at === list.length - 1) || (e.shiftKey && at === 0)) { e.preventDefault(); list[to].focus(); }   // inside the list the browser's own Tab order is kept
  });
  if (win.matchMedia) { var mq = win.matchMedia('(max-width:767px)'); var fn = function () { if (!mq.matches && openKey) setOpen(''); }; if (mq.addEventListener) mq.addEventListener('change', fn); }
  highlight();
})(typeof window !== 'undefined' ? window : globalThis);
