// /brands/ tabs (Joe 2026-11-28): "Product brands" (the existing cards and grid) and "Businesses" (the public licensed-business directory by name, grouped by license type, each row a link to its listing page).
// Data is the site's own existing files, read in the browser: data/listings-names.json + data/listings-index.json (storefronts and delivery services) and data/business-names.json (cultivators, manufacturers, distributors,
// labs, microbusinesses). A tab with no rows is not drawn; when only one tab has rows there are no tabs at all. Never "coming soon". Pure helpers are exported for tests/brands-tabs.test.js.
(function (root) {
  'use strict';
  var TYPES = [['storefront', 'Dispensaries', 'Dispensary'], ['delivery', 'Delivery', 'Delivery service'], ['cultivation', 'Cultivators', 'Cultivator'], ['manufacturing', 'Manufacturers', 'Manufacturer'], ['distribution', 'Distributors', 'Distributor'], ['testing', 'Labs', 'Lab'], ['microbusiness', 'Microbusinesses', 'Microbusiness']];
  var PAGE = 60;
  function titleCase(k) { return String(k || '').split('-').filter(Boolean).map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' '); }
  // names = data/listings-names.json, index = data/listings-index.json, biz = data/business-names.json -> [{ id, name, type, county }] sorted by name; unusable rows dropped
  function rowsFrom(names, index, biz) {
    var kinds = {}, out = [];
    ((index && index.listings) || []).forEach(function (l) { if (l && typeof l.license === 'string') kinds[l.license.toLowerCase()] = l; });
    ((names && names.names) || []).forEach(function (r) {
      if (!Array.isArray(r) || typeof r[0] !== 'string' || typeof r[1] !== 'string' || !r[1].trim() || /^\[/.test(r[1].trim())) return;   // placeholder names ("[Equity Retailer]") are never listed
      var k = kinds[r[0]], type = k ? (k.storefront ? 'storefront' : (k.delivery ? 'delivery' : '')) : '';
      if (type) out.push({ id: r[0], name: r[1].trim(), type: type, county: k.county ? String(k.county) : '' });
    });
    ((biz && biz.names) || []).forEach(function (r) {
      if (!Array.isArray(r) || typeof r[0] !== 'string' || typeof r[1] !== 'string' || !r[1].trim()) return;
      if (!TYPES.some(function (t) { return t[0] === r[2] && t[0] !== 'storefront' && t[0] !== 'delivery'; })) return;
      out.push({ id: r[0], name: r[1].trim(), type: r[2], county: titleCase(r[3]) });
    });
    return out.sort(function (a, b) { return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1); });
  }
  // the chips: only license types that have rows, in a fixed order
  function groups(rows) {
    var n = {}; rows.forEach(function (r) { n[r.type] = (n[r.type] || 0) + 1; });
    return TYPES.filter(function (t) { return n[t[0]] > 0; }).map(function (t) { return { key: t[0], label: t[1], count: n[t[0]] }; });
  }
  function key(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function filter(rows, type, q) {
    var words = key(q).split(' ').filter(Boolean);
    return rows.filter(function (r) { if (type && r.type !== type) return false; if (!words.length) return true; var n = key(r.name); return words.every(function (w) { return n.indexOf(w) >= 0; }); });
  }
  // data/listing-slugs.json (slug -> id) turned round: { id: slug }; the same rule as js/listing-slug.js invert()
  function invert(file) { var m = file && file.slugs, out = {}; if (!m || typeof m !== 'object') return out; Object.keys(m).forEach(function (s) { var id = m[s]; if (/^l[a-z2-7]{10}$/.test(s) && typeof id === 'string' && /^[a-z0-9-]{3,60}$/.test(id)) out[id] = s; }); return out; }
  // a listing link: the opaque slug once the slug file has it, else the id (the page serves both directly)
  function listingQuery(id, slugOf) { return slugOf && slugOf[id] ? 's=' + slugOf[id] : 'id=' + encodeURIComponent(id); }
  var api = { invert: invert, listingQuery: listingQuery, TYPES: TYPES, PAGE: PAGE, rowsFrom: rowsFrom, groups: groups, filter: filter, titleCase: titleCase };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.FMW_BRANDS_TABS = api;

  var doc = root.document, F = root.FMW;
  if (!doc || !doc.body || doc.body.getAttribute('data-page') !== 'brands' || !F || !F.loadPart) return;
  var art = doc.getElementById('info'), h1 = art && art.querySelector('h1'); if (!art || !h1) return;
  var base = ((root.FMW_CONFIG && root.FMW_CONFIG.basePath) || '') + '/';
  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function load(name, ok) { return F.loadPart(F.fetchOf(root), base + 'data/' + name, ok).catch(function () { return null; }); }
  Promise.all([load('listings-names.json', function (d) { return d && Array.isArray(d.names); }), load('listings-index.json', function (d) { return d && Array.isArray(d.listings); }), load('business-names.json', function (d) { return d && Array.isArray(d.names); }), load('listing-slugs.json', function (d) { return d && d.slugs && typeof d.slugs === 'object'; })]).then(function (r) {
    var slugOf = invert(r[3]);
    var rows = rowsFrom(r[0], r[1], r[2]); if (!rows.length) return;                 // no businesses: no tab, the page is as it was
    var products = art.querySelectorAll('.brand-card, .brand-slide').length > 0;
    var panel = el('section', 'biz-panel'); panel.id = 'brands-biz'; panel.setAttribute('aria-label', 'Businesses');
    var type = '', q = '', shown = PAGE, chips = el('div', 'biz-chips'), list = el('ul', 'biz-list'), more = el('button', 'btn ghost biz-more'), count = el('p', 'muted biz-count');
    chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'License type'); count.setAttribute('role', 'status'); more.type = 'button';
    var search = el('input', 'biz-q'); search.type = 'search'; search.id = 'biz-q'; search.placeholder = 'Search businesses by name'; search.setAttribute('aria-label', 'Search businesses by name'); search.maxLength = 80; search.autocomplete = 'off'; search.setAttribute('enterkeyhint', 'search');
    function draw() {
      var hit = filter(rows, type, q); while (list.firstChild) list.removeChild(list.firstChild);
      hit.slice(0, shown).forEach(function (b) {
        var li = el('li', 'biz-row'), a = el('a', 'biz-link'); a.href = base + 'listing.html?' + listingQuery(b.id, slugOf);
        a.appendChild(el('span', 'biz-nm', b.name)); a.appendChild(el('span', 'biz-sub', (TYPES.filter(function (t) { return t[0] === b.type; })[0] || [0, '', ''])[2] + (b.county ? ' · ' + b.county : '')));
        li.appendChild(a); list.appendChild(li);
      });
      count.textContent = hit.length ? (hit.length === 1 ? '1 business' : hit.length.toLocaleString('en-US') + ' businesses') : 'No business matches that name.';
      more.hidden = hit.length <= shown; more.textContent = 'Show more (' + (hit.length - shown).toLocaleString('en-US') + ' left)';
      Array.prototype.forEach.call(chips.children, function (c) { c.setAttribute('aria-pressed', (c.getAttribute('data-type') || '') === type ? 'true' : 'false'); });
    }
    function chip(k, label) { var b = el('button', 'biz-chip', label); b.type = 'button'; b.setAttribute('data-type', k); b.addEventListener('click', function () { type = k; shown = PAGE; draw(); }); chips.appendChild(b); }
    chip('', 'All'); groups(rows).forEach(function (g) { chip(g.key, g.label + ' (' + g.count.toLocaleString('en-US') + ')'); });
    search.addEventListener('input', function () { q = search.value; shown = PAGE; draw(); }); more.addEventListener('click', function () { shown += PAGE; draw(); });
    panel.appendChild(search); panel.appendChild(chips); panel.appendChild(count); panel.appendChild(list); panel.appendChild(more); art.appendChild(panel);
    draw();
    if (!products) { art.classList.add('show-biz'); return; }                         // only businesses have rows: shown straight away, no tabs
    var tabs = el('div', 'btabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Brands');
    function select(which) {
      var biz = which === 'biz'; art.classList.toggle('show-biz', biz);
      Array.prototype.forEach.call(tabs.children, function (t) { var on = t.getAttribute('data-tab') === which; t.setAttribute('aria-selected', on ? 'true' : 'false'); t.tabIndex = on ? 0 : -1; });
      try { if (root.history && root.history.replaceState) root.history.replaceState(null, '', biz ? '#businesses' : root.location.pathname + root.location.search); } catch (e) { /* no history: fine */ }
    }
    [['prod', 'Product brands'], ['biz', 'Businesses']].forEach(function (t) {
      var b = el('button', 'btab', t[1]); b.type = 'button'; b.id = 'btab-' + t[0]; b.setAttribute('role', 'tab'); b.setAttribute('data-tab', t[0]); b.setAttribute('aria-controls', t[0] === 'biz' ? 'brands-biz' : 'info');
      b.addEventListener('click', function () { select(t[0]); });
      b.addEventListener('keydown', function (e) { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { var o = tabs.querySelector('[data-tab="' + (t[0] === 'prod' ? 'biz' : 'prod') + '"]'); select(o.getAttribute('data-tab')); o.focus(); } });
      tabs.appendChild(b);
    });
    art.insertBefore(tabs, h1.nextSibling); select(root.location && root.location.hash === '#businesses' ? 'biz' : 'prod');
  });
})(typeof window !== 'undefined' ? window : globalThis);
