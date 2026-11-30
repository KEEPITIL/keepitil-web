// Public listing overlay. Reads the approved business record and draws it with textContent only.
// Image addresses are set with img.src and only when the host is this project's Storage host.
(function (root) {
  var PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(logo|hero|gallery|inventory|service|deal)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webp|png)$/i;
  var CP = root.FMW_COPY || (typeof require === 'function' ? require('./copy.js') : null);
  function licenseShape(s) { return !!CP && CP.licenseShape(s); }   // the one shared helper (js/copy.js)
  function httpsUrl(raw) {
    var s = String(raw || '').trim();
    if (!s || s.length > 300 || !/^https:\/\//i.test(s)) return '';
    try {
      var u = new URL(s);
      if (u.protocol !== 'https:' || u.username || u.password) return '';
      var h = u.hostname.toLowerCase();
      if (h === 'localhost' || h.endsWith('.local') || h.indexOf('.') < 0) return '';
      if (/^(127\.|10\.|192\.168\.|0\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(h)) return '';
      return u.href;
    } catch (e) { return ''; }
  }
  function mediaUrl(base, path) {
    var b = String(base || '').replace(/\/$/, '');
    var p = String(path || '');
    if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/i.test(b) || !PATH_RE.test(p)) return '';
    return b + '/storage/v1/object/public/fmw-business-media/' + p;
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function rpc(win, name, body) {
    var cfg = win.FMW_CONFIG && win.FMW_CONFIG.authProject, f = win.fetch;
    if (!cfg || !cfg.url || !cfg.anonKey || typeof f !== 'function') return Promise.resolve(null);
    return f(cfg.url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r && r.ok ? r.json().then(function (j) { return j; }, function () { return null; }) : null; }, function () { return null; });   // an empty body (the void tracking call answers with none) is null, never an unhandled rejection
  }
  function track(win, license, kind) { rpc(win, 'fmw_track_event', { p_license: license, p_kind: kind }); }
  // The menu and the deals come as bounded pages from their own RPCs (P2: fmw_listing_menu, fmw_listing_deals) once the overlay answers menu_total / deal_count (numbers); an older overlay that still
  // carries items / deals arrays is drawn as before, so this ships before the SQL does. ctx = { win, license } (without it nothing is fetched).
  var PAGE = 25;
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function menuLine(it, wholesale) {
    var bits = [it.title];
    if (it.category) bits.push(it.category);
    if (wholesale) { if (it.unit) bits.push('per ' + it.unit); if (it.moq) bits.push('MOQ ' + it.moq); if (it.lead_time) bits.push('Lead time ' + it.lead_time); if (it.price_on_request === true) bits.push('Price on request'); }
    else { if (it.price) bits.push(it.price); if (it.in_stock === false) bits.push('Out of stock'); }
    return bits.join(' · ');
  }
  // the item's own picture (a storage path the RPC returned, accepted only as one of our public media paths) or, when it has none, the house stock picture for its category (js/menu.js)
  function menuPic(doc, ctx, it) {
    var cfg = ctx.win && ctx.win.FMW_CONFIG && ctx.win.FMW_CONFIG.authProject, M = (ctx.win && ctx.win.FMW_MENU) || root.FMW_MENU, own = cfg && typeof it.image === 'string' ? mediaUrl(cfg.url, it.image) : '', src = own, stock = false;
    if (!src && M && M.imageFor) { var f = M.imageFor(it, ''); src = f.src; stock = f.stock; }
    if (!src) return null;
    var im = el(doc, 'img', 'biz-menu-pic' + (stock ? ' stock' : '')); im.src = src; im.alt = ''; im.loading = 'lazy'; im.width = 64; im.height = 64; return im;
  }
  function drawMenu(doc, sec, ctx, total, wholesale) {
    var wrap = el(doc, 'div', 'biz-menu'); wrap.setAttribute('data-card', 'menu');
    wrap.appendChild(el(doc, 'h3', 'biz-h', (wholesale ? 'Wholesale catalog' : 'Menu') + ' (' + total + ')'));
    var list = el(doc, 'div', 'biz-menu-list'), more = el(doc, 'button', 'btn ghost', 'Show more'), msg = el(doc, 'p', 'muted', ''); more.type = 'button'; more.hidden = true; msg.setAttribute('role', 'status');
    wrap.appendChild(list); wrap.appendChild(msg); wrap.appendChild(more); sec.appendChild(wrap);
    var shown = 0;
    function load() {
      more.disabled = true; msg.textContent = '';
      rpc(ctx.win, 'fmw_listing_menu', { p_license: ctx.license, p_limit: PAGE, p_offset: shown }).then(function (r) {
        more.disabled = false;
        if (r && r.wholesale_gated === true && Array.isArray(r.items) && !r.items.length) { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); return; }   // the server says the catalog is gated: no empty heading
        if (!r || !Array.isArray(r.items)) { msg.textContent = 'Could not load the ' + (wholesale ? 'catalog' : 'menu') + '.'; more.textContent = 'Try again'; more.hidden = false; return; }
        var ORD = ctx.win && ctx.win.FMW_ORDER, canOrder = !wholesale && r.orders_open === true && !!ORD && typeof ORD.add === 'function';   // Add to cart: a claimed retail menu whose owner turned Accept orders on (the server says so), never before
        r.items.forEach(function (it) {
          var row = el(doc, 'div', 'biz-menu-row'), txt = el(doc, 'div', 'biz-menu-txt'), pic = menuPic(doc, ctx, it);
          if (pic) row.appendChild(pic);
          txt.appendChild(el(doc, 'p', null, menuLine(it, wholesale)));
          if (it.description) txt.appendChild(el(doc, 'p', 'muted', it.description));
          row.appendChild(txt);
          if (canOrder && typeof it.id === 'string' && it.in_stock !== false) {
            var ab = el(doc, 'button', 'btn ghost biz-add', ORD.COPY.add); ab.type = 'button'; ab.setAttribute('data-act', 'add-to-cart'); ab.setAttribute('aria-label', 'Add to cart: ' + it.title);
            var q0 = typeof ORD.qtyOf === 'function' ? ORD.qtyOf(it.id) : 0; if (q0 > 0) ab.textContent = ORD.COPY.added(q0);   // already in the cart (kept for the tab)
            ab.addEventListener('click', function () { var q = ORD.add({ license: ctx.license, business: ctx.business || '', delivery: !!(ctx.caps && ctx.caps.delivery === true), id: it.id, title: it.title, size: it.size, price: it.price }); if (q) ab.textContent = ORD.COPY.added(q); });
            row.appendChild(ab);
          }
          list.appendChild(row);
        });
        shown += r.items.length;
        more.textContent = 'Show more'; more.hidden = !(r.items.length > 0 && shown < (typeof r.total === 'number' ? r.total : total));
      });
    }
    more.addEventListener('click', load); load();
  }
  // a hidden deal is never drawn on a public page (the server already filters; this keeps an older or odd answer from showing one): published === false or hidden === true is dropped
  // the one shared rule (js/free-offer.js), resolved when it is USED, not when this file loads; if it is missing the old plain word check still applies (fail CLOSED: a free-word deal is dropped, never shown)
  function freeDeal(d) { var F = root.FMW_FREE; if (!F && typeof require === 'function') { try { F = require('./free-offer.js'); } catch (e) { F = null; } }
    return F && typeof F.dealIsFree === 'function' ? F.dealIsFree(d) : /(^|[^\w-])free\b/i.test(String((d && d.title) || '') + ' ' + String((d && d.detail) || '')); }
  function shownDeals(rows) { return (Array.isArray(rows) ? rows : []).filter(function (d) { return d && d.published !== false && d.hidden !== true && !freeDeal(d); }); }   // same rules as the retail page: no hidden deal, no free offer
  // "Until Dec 7" in Pacific time: the SAME function the retail page uses (js/retail-page.js untilText), not a copy; '' when it is not loaded or the date is not usable
  function untilOf(ctx, iso) { var RP = (ctx && ctx.win && ctx.win.FMW_RETAIL) || root.FMW_RETAIL; return RP && typeof RP.untilText === 'function' ? RP.untilText(iso, (ctx && ctx.now instanceof Date) ? ctx.now : new Date()) : ''; }
  function drawDeals(doc, sec, ctx, count) {
    var wrap = el(doc, 'div', 'biz-deals'); wrap.setAttribute('data-card', 'deals');
    wrap.appendChild(el(doc, 'h3', 'biz-h', plural(count, 'deal', 'deals')));
    var list = el(doc, 'div'), msg = el(doc, 'p', 'muted', ''); msg.setAttribute('role', 'status'); wrap.appendChild(list); wrap.appendChild(msg); sec.appendChild(wrap);
    rpc(ctx.win, 'fmw_listing_deals', { p_license: ctx.license }).then(function (r) {
      if (!r || !Array.isArray(r.deals)) { msg.textContent = 'Could not load the deals.'; return; }
      shownDeals(r.deals).forEach(function (d) { var un = untilOf(ctx, d.ends_at); list.appendChild(el(doc, 'p', null, d.title + (d.detail ? ' — ' + d.detail : '') + (un ? ' · ' + un.charAt(0).toLowerCase() + un.slice(1) : ''))); });
    });
  }
  function bizName(data, ctx) {
    var p = (data && data.profile) || {}, lic = (data && data.license) || {}, c = [p.display_name, p.dba, lic.dba, p.legal_name, lic.legal_name, ctx && ctx.listingName];
    for (var i = 0; i < c.length; i++) { var t = typeof c[i] === 'string' ? c[i].trim() : ''; if (t && !licenseShape(t)) return t.slice(0, 120); }
    return '';
  }
  function draw(doc, box, data, base, ctx) {
    var paged = !!data && (typeof data.menu_total === 'number' || typeof data.deal_count === 'number');
    var dealsOn = !!(data && data.caps && data.caps.deals === true), retail = !!(data && data.caps && data.caps.consumer_menu === true);   // deals only for a license whose capabilities say so; prices and stock only on a retail menu   // the P2 shape: counts here, rows from their own RPCs
    if (!data || !data.profile && !(data.media && data.media.length) && !(data.items && data.items.length) && !(data.menu_total > 0) && !(data.deal_count > 0)) return false;
    // the retail store page (site.json "retailPage"): a claimed retail license is drawn by js/retail-page.js instead of this section; any other listing, and every page with the flag off, is drawn exactly as before
    var RP = ctx && ctx.win && (ctx.win.FMW_RETAIL || root.FMW_RETAIL), rcfg = (ctx && ctx.win && ctx.win.FMW_CONFIG) || root.FMW_CONFIG || {};
    if (RP && (rcfg.retailPage === true || (RP.enabled && RP.enabled(ctx.win))) && data.caps && data.caps.consumer_menu === true && data.profile && (!RP.ready || RP.ready(data, ctx))) { ctx.rpc = rpc; return RP.draw(doc, box, data, base, ctx); }
    var sec = el(doc, 'section', 'card biz-overlay'); sec.setAttribute('data-card', 'overlay');
    var p = data.profile || {}, nm = bizName(data, ctx);
    var h2 = el(doc, 'h2', null, nm ? 'From ' + nm : 'From this business'); sec.appendChild(h2);   // the order section names the business: its display name (dba), else its legal name, else the public listing's name
    if (p.display_name && p.display_name !== nm && !licenseShape(p.display_name)) sec.appendChild(el(doc, 'p', null, p.display_name));
    // the counts the page now gets from the overlay: "3 deals · 120 menu items"
    var counts = [];
    if (dealsOn && data.deal_count > 0) counts.push(plural(data.deal_count, 'deal', 'deals'));
    if (data.menu_total > 0) counts.push(plural(data.menu_total, (data.caps && data.caps.consumer_menu) ? 'menu item' : 'catalog item', (data.caps && data.caps.consumer_menu) ? 'menu items' : 'catalog items'));
    if (counts.length) { var cl = el(doc, 'p', 'biz-counts', counts.join(' · ')); cl.setAttribute('data-card', 'counts'); sec.appendChild(cl); }
    if (p.tagline) sec.appendChild(el(doc, 'p', 'muted', p.tagline));
    if (p.about) sec.appendChild(el(doc, 'p', null, p.about));
    if (p.address_line1) sec.appendChild(el(doc, 'p', null, [p.address_line1, p.address_city, p.address_zip].filter(Boolean).join(', ')));
    if (p.zones) sec.appendChild(el(doc, 'p', null, 'Delivery area: ' + p.zones));
    if (p.delivery_minimum) sec.appendChild(el(doc, 'p', null, 'Delivery minimum: ' + p.delivery_minimum));
    // amenities and payments the business ticked, as plain chips (only ticked ones; nothing is implied for the rest)
    var chips = function (map, labels, title) {
      var on = Object.keys(labels).filter(function (k) { return map && map[k] === true; });
      if (!on.length) return;
      sec.appendChild(el(doc, 'h3', 'biz-h', title));
      var row = el(doc, 'p', 'biz-chips'); on.forEach(function (k) { row.appendChild(el(doc, 'span', 'offer', labels[k])); }); sec.appendChild(row);
    };
    chips(p.amenities, { ada: 'Wheelchair accessible', parking: 'Parking', pickup: 'Pickup', curbside: 'Curbside', medical: 'Medical patients welcome', age21: '21+ only' }, 'Amenities');
    chips(p.payments, { cash: 'Cash', debit: 'Debit', atm: 'ATM on site' }, 'Payments accepted');
    var social = p.social || {};
    Object.keys(social).forEach(function (k) {
      var href = httpsUrl(social[k]); if (!href) return;
      var a = el(doc, 'a', null, k); a.href = href; a.rel = 'noopener noreferrer nofollow'; a.target = '_blank'; sec.appendChild(a);
    });
    (data.media || []).forEach(function (m) {
      var src = mediaUrl(base, m.path); if (!src) return;
      var img = el(doc, 'img', 'biz-photo'); img.src = src; img.alt = ''; sec.appendChild(img);
    });
    // a wholesale-only business: the public sees the info-only listing and this line, never an empty "Wholesale catalog (N)" (Joe 12:19). A signed-in retailer's catalog (js/wholesale-inquiry.js) replaces the line.
    if (data.caps && data.caps.wholesale === true && data.caps.consumer_menu !== true) { var gate = el(doc, 'p', 'muted', 'Wholesale catalog is for licensed retailers. '); gate.setAttribute('data-card', 'wholesale-gated');
      var si = el(doc, 'a', null, 'Sign in with a retail license.'); si.href = 'signup?mode=signin'; gate.appendChild(si);
      if (!((ctx && ctx.win && ctx.win.FMW_WHOLESALE_CATALOG_SHOWN) || root.FMW_WHOLESALE_CATALOG_SHOWN)) sec.appendChild(gate); }   // the retailer catalog (js/wholesale-inquiry.js) may have arrived first: then no line
    if (ctx) { ctx.caps = data && data.caps; ctx.business = bizName(data, ctx);
      // no display name and no listing record on this page path: ask the server for the public name (display name, else the legal name; W28 fmw_listing_name). Until it answers (or if the SQL is not applied) the header says "this business".
      if (!ctx.business && ctx.win && ctx.license) rpc(ctx.win, 'fmw_listing_name', { p_license: ctx.license }).then(function (r) { var t = r && typeof r.name === 'string' ? r.name.trim().slice(0, 120) : ''; if (t && !licenseShape(t)) { ctx.business = t; h2.textContent = 'From ' + t; } }); }
    if (paged && ctx && ctx.win && ctx.license && data.menu_total > 0 && !(data.caps && data.caps.wholesale === true && data.caps.consumer_menu !== true)) drawMenu(doc, sec, ctx, data.menu_total, !(data.caps && data.caps.consumer_menu));
    if (!paged && (data.items || []).length) sec.appendChild(el(doc, 'h3', 'biz-h', (!retail && data.caps && data.caps.wholesale === true) ? 'Wholesale catalog' : 'Menu'));   // the older overlay shape: a wholesale list is never headed Menu
    (paged ? [] : (data.items || [])).forEach(function (it) {
      // the older overlay shape: a price and a stock note only on a RETAIL menu (a wholesale row never shows either, whatever the old SQL sent)
      var row = el(doc, 'p', null, it.title + (retail && it.price ? ' · ' + it.price : '') + (retail && it.in_stock === false ? ' · Out of stock' : ''));
      sec.appendChild(row);
      if (it.description) sec.appendChild(el(doc, 'p', 'muted', it.description));
    });
    (data.services || []).forEach(function (s) { sec.appendChild(el(doc, 'p', null, s.title + (s.price ? ' · ' + s.price : ''))); });
    if (paged && dealsOn && ctx && ctx.win && ctx.license && data.deal_count > 0) drawDeals(doc, sec, ctx, data.deal_count);
    if (!paged && dealsOn && shownDeals(data.deals).length) sec.appendChild(el(doc, 'h3', 'biz-h', 'Deals'));
    (paged || !dealsOn ? [] : shownDeals(data.deals)).forEach(function (d) { sec.appendChild(el(doc, 'p', null, d.title + (d.detail ? ' — ' + d.detail : ''))); });
    if ((data.events || []).length) sec.appendChild(el(doc, 'h3', 'biz-h', 'Events'));
    (data.events || []).forEach(function (ev) {
      sec.appendChild(el(doc, 'p', null, ev.title + (ev.starts_on ? ' · ' + ev.starts_on : '')));
      var href = httpsUrl(ev.ticket_url);
      if (href) { var a = el(doc, 'a', null, 'Tickets'); a.href = href; a.rel = 'noopener noreferrer nofollow'; a.target = '_blank'; sec.appendChild(a); }
    });
    // a brand's "Where to buy": each licence is a link to that retailer's own listing (the server already limits it to approved, live retailers)
    var partnersOn = !!((ctx && ctx.win && ctx.win.FMW_CONFIG ? ctx.win.FMW_CONFIG : root.FMW_CONFIG || {}).partners === true);
    var where = partnersOn ? [] : (data.where || []).filter(licenseShape);   // with partners on, only the confirmed ones ("Where to find us" below) are public: the old one-sided list is not drawn
    if (where.length) sec.appendChild(el(doc, 'h3', 'biz-h', 'Where to buy'));
    where.forEach(function (lic) { var p = el(doc, 'p', 'mono'), a = el(doc, 'a', null, String(lic).toUpperCase()); a.href = 'listing.html?id=' + encodeURIComponent(String(lic).toLowerCase()); p.appendChild(a); sec.appendChild(p); });
    box.appendChild(sec);
    return true;
  }
  // "Where to find us" (partner retailers that BOTH sides confirmed) and "About / Learn" posts, for a non-retail listing. Each is drawn only when the server returns at least one row, so there is never an empty heading.
  function drawPartners(doc, box, r) {
    var rows = r && Array.isArray(r.partners) ? r.partners.filter(function (x) { return x && licenseShape(x.license) && typeof x.name === 'string' && x.name; }).slice(0, 30) : [];
    if (!rows.length) return false;
    var sec = el(doc, 'section', 'card biz-partners'); sec.setAttribute('data-card', 'partners'); sec.appendChild(el(doc, 'h2', null, 'Where to find us'));
    rows.forEach(function (x) { var p = el(doc, 'p', null), a = el(doc, 'a', null, x.name.slice(0, 120)); a.href = 'listing.html?id=' + encodeURIComponent(String(x.license).toLowerCase()); p.appendChild(a); if (typeof x.city === 'string' && x.city) p.appendChild(doc.createTextNode(' · ' + x.city.slice(0, 60))); sec.appendChild(p); });
    box.appendChild(sec); return true;
  }
  var FLYER_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/flyer\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webp|png)$/;   // a post picture is one of the owner's flyer uploads in the public media bucket (every other surface still refuses a flyer path)
  function drawPosts(doc, box, r, base) {
    var rows = r && Array.isArray(r.posts) ? r.posts.filter(function (x) { return x && typeof x.title === 'string' && x.title && typeof x.body === 'string' && x.body; }).slice(0, 10) : [];
    if (!rows.length) return false;
    var sec = el(doc, 'section', 'card biz-posts'); sec.setAttribute('data-card', 'posts'); sec.appendChild(el(doc, 'h2', null, 'About and learn'));
    rows.forEach(function (x) {
      var art = el(doc, 'article', 'biz-post'); art.appendChild(el(doc, 'h3', 'biz-h', x.title.slice(0, 120)));
      x.body.slice(0, 2000).split(/\n{2,}/).forEach(function (para) { if (para.trim()) art.appendChild(el(doc, 'p', null, para.trim())); });
      (Array.isArray(x.images) ? x.images : []).slice(0, 4).forEach(function (pa) { var u = FLYER_RE.test(String(pa)) ? mediaUrl(base, String(pa).replace('/flyer/', '/gallery/')).replace('/gallery/', '/flyer/') : ''; if (!u) return; var im = el(doc, 'img', 'biz-post-pic'); im.src = u; im.alt = ''; im.loading = 'lazy'; art.appendChild(im); });
      sec.appendChild(art);
    });
    box.appendChild(sec); return true;
  }
  function mount(doc, box, listing) {
    var win = root;
    var lic = listing && listing.license;
    if (!licenseShape(lic)) return;
    var base = win.FMW_CONFIG && win.FMW_CONFIG.authProject && win.FMW_CONFIG.authProject.url;
    var key = String(lic).toUpperCase();
    track(win, key, 'view');
    if (box && box.addEventListener) box.addEventListener('click', function (e) {
      var t = e.target, c = t && t.className ? String(t.className) : '';
      var kind = c.indexOf('call') >= 0 ? 'phone' : c.indexOf('website') >= 0 ? 'website' : c.indexOf('directions') >= 0 ? 'directions' : '';
      if (kind) track(win, key, kind);
    });
    rpc(win, 'fmw_listing_overlay', { p_license: key }).then(function (data) {
      if (data && typeof data === 'object') draw(doc, box, data, base, { win: win, license: key, listingName: listing && listing.name, listing: listing });
      var cfg = win.FMW_CONFIG || {}, caps = data && data.caps;
      if (caps && caps.consumer_menu !== true && (caps.wholesale === true || caps.brand === true || caps.lab === true)) {   // non-retail only; the flags ship false until the SQL is applied
        if (cfg.partners === true) rpc(win, 'fmw_listing_partners', { p_license: key }).then(function (r) { drawPartners(doc, box, r); });
        if (cfg.posts === true) rpc(win, 'fmw_listing_posts', { p_license: key }).then(function (r) { drawPosts(doc, box, r, base); });
      }
    });
  }
  function mountMissing(doc, box, id, showMissing, listing) {
    if (!licenseShape(id)) { showMissing(); return; }
    var win = root, base = win.FMW_CONFIG && win.FMW_CONFIG.authProject && win.FMW_CONFIG.authProject.url;
    rpc(win, 'fmw_listing_overlay', { p_license: String(id).toUpperCase() }).then(function (data) {
      if (!data || !data.profile) { showMissing(); return; }
      draw(doc, box, data, base, { win: win, license: String(id).toUpperCase(), listingName: listing && listing.name });
    }, showMissing);
  }
  var api = { drawPartners: drawPartners, drawPosts: drawPosts, licenseShape: licenseShape, httpsUrl: httpsUrl, mediaUrl: mediaUrl, draw: draw, mount: mount, mountMissing: mountMissing };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FMW_LISTING = api;
})(typeof window !== 'undefined' ? window : globalThis);
