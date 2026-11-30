// The customer-facing RETAIL page (site.json "retailPage", default false): the public listing of a claimed storefront / delivery / retail-microbusiness license (caps.consumer_menu), drawn as one store page on phone
// and desktop: a hero (banner or photos, "See all N photos", a round logo, the business NAME, the Save heart), chips (Storefront / Delivery / Order ahead / the owner's amenities), a status line (open now from the hours,
// ordering, delivery area), action buttons (Call, Directions, Email, Website, Share: each only when its field exists), the deals carousel, the menu (search, filter, category chips, "N Products", rows grouped by
// category with a round + Add where orders are open), a sticky "View cart (n)" bar, and the store details. It reuses what exists and adds no new server call: the overlay's data (js/listing-overlay.js), fmw_listing_menu,
// fmw_listing_deals, fmw_public_reviews, the hours helpers (js/fmw.js), favorites and order-ahead (window.FMW_ORDER, which does not exist in the store app: so there is no Add and no cart bar there).
// EVERY section hides when it has no data (no empty heading, no "coming soon"); the name is the display name, else the legal name, else the listing's name, never a license id; a customer never pays here (the
// existing no-payment, 21+ and pickup / delivery rules live in js/order-ahead.js and stay exactly as they are). textContent only, no markup, no storage, no tracker. BOGO deals are never drawn (counsel).
// Layout only: the structure follows the common store-page pattern; no art or wording is copied from any other site.
(function (root) {
  var COPY = {
    save: 'Save', photos: function (n) { return 'See all ' + n + ' photos'; }, galleryTitle: 'Photos', close: 'Close', logoAlt: function (n) { return n + ' logo'; }, bannerAlt: function (n) { return n + ' storefront photo'; },
    storefront: 'Storefront', delivery: 'Delivery', orderAhead: 'Order ahead', open: function (t) { return 'Open now \u00b7 Closes at ' + t; }, openNow: 'Open now', closed: 'Closed', closedOpens: function (d, t) { return 'Closed \u00b7 Opens ' + d + ' at ' + t; },
    orderNote: 'Order ahead, pay when you pick up or on delivery. No online payment. You must be 21+ with a valid government ID at pickup or delivery.',
    deliversTo: function (z) { return 'Delivers to ' + z; }, deliveryMin: function (a) { return 'Delivery minimum ' + a; },
    call: 'Call', directions: 'Directions', email: 'Email', website: 'Website', share: 'Share', copied: 'Link copied.', shareFail: 'Could not share. Copy the address from your browser.',
    rating: function (avg, n) { return avg + ' (' + n + (n === 1 ? ' review' : ' reviews') + ')'; },
    dealsTitle: 'Deals', allDeals: 'All deals', featured: 'Featured', until: function (d) { return 'Until ' + d; },
    menuTitle: 'Menu', search: 'Search this menu', searchLabel: 'Search products', filter: 'Filter', inStock: 'In stock only', az: 'Sort A to Z', all: 'All', products: function (n) { return n + (n === 1 ? ' Product' : ' Products'); },
    other: 'Other', out: 'Out of stock', add: function (t) { return 'Add to cart: ' + t; }, inCart: function (n) { return n + ' in cart'; }, noMatch: 'No products match.',
    viewCart: function (n) { return 'View cart (' + n + ')'; },
    detailsTitle: 'Store details', address: 'Address', hours: 'Hours', hoursNote: 'Hours note', about: 'About',
    delivArea: 'Delivery', amenities: 'Amenities', payments: 'Payments accepted'
  };
  var AMEN = { ada: 'Wheelchair accessible', parking: 'Parking', pickup: 'Pickup', curbside: 'Curbside', age21: '21+ only' }, PAY = { cash: 'Cash', debit: 'Debit', atm: 'ATM on site' };
  var PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(logo|hero|gallery|inventory)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webp|png)$/;
  var ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, MAX_ITEMS = 400;
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function mediaUrl(base, path) { var b = String(base || '').replace(/\/$/, ''), p = String(path || ''); return /^https:\/\/[a-z0-9]+\.supabase\.co$/i.test(b) && PATH_RE.test(p) ? b + '/storage/v1/object/public/fmw-business-media/' + p : ''; }
  function httpsUrl(raw) { var s = String(raw || '').trim(); if (!s || s.length > 300 || !/^https:\/\//i.test(s)) return ''; try { var u = new URL(s); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; } catch (e) { return ''; } }
  function telUrl(raw) { var d = String(raw || '').replace(/[^\d+]/g, ''); return /^\+?\d{7,15}$/.test(d) ? 'tel:' + d : ''; }
  function mailUrl(raw) { var s = String(raw || '').trim(); return /^[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[A-Za-z]{2,}$/.test(s) && s.length <= 254 ? 'mailto:' + s : ''; }
  // Grok 2026-11-28: NO license number anywhere on the customer-facing retail page: license-shaped tokens are removed from every piece of text it draws (also from owner-written text)
  var LICTOK = /\b(?:[A-Z]{1,4}\d{0,2}-\d{7}-LIC|CCL\d{2}-\d{7}|DCC-\d{8})\b/gi;
  function clean(s, n) { return typeof s === 'string' ? s.replace(LICTOK, '').replace(/\s{2,}/g, ' ').trim().slice(0, n) : ''; }
  function pct(v) { var t = clean(String(v == null ? '' : v), 40); /* a potency is cut at 40 characters (the server keeps at most 20): show it whole ("10mg per piece" was cut to "10mg per pie") */ return t ? (/^[0-9.]+$/.test(t) ? t + '%' : t) : ''; }
  // ---- pure helpers (exported for the tests)
  // the one shared rule (js/free-offer.js), resolved when it is USED, not when this file loads; if it is missing the old plain word check still applies (fail CLOSED: a free-word deal is dropped, never shown)
  function freeDeal(d) { var F = root.FMW_FREE; if (!F && typeof require === 'function') { try { F = require('./free-offer.js'); } catch (e) { F = null; } }
    return F && typeof F.dealIsFree === 'function' ? F.dealIsFree(d) : /(^|[^\w-])free\b/i.test(String((d && d.title) || '') + ' ' + String((d && d.detail) || '')); }
  function dealsList(r) {   // the deals the carousel draws: featured first, never a BOGO (counsel), at most 12
    var rows = r && Array.isArray(r.deals) ? r.deals : [];
    return rows.filter(function (d) { return d && d.published !== false && d.hidden !== true && typeof d.title === 'string' && d.title && String(d.kind || '') !== 'bogo' && !/\b(bogo|buy one,? get one)\b/i.test(d.title + ' ' + (d.detail || '')) && !freeDeal(d); })
      .map(function (d, i) { return { d: d, i: i }; }).sort(function (a, b) { return ((b.d.featured === true ? 1 : 0) - (a.d.featured === true ? 1 : 0)) || a.i - b.i; }).map(function (x) { return x.d; }).slice(0, 12);   // sort FIRST (featured first, otherwise the server's order), THEN cap: a featured deal past row 12 is never dropped
  }
  // "Until Jan 1" in Pacific time; the year only when it is not the current year; nothing for no end date, a past end, or an end more than a year away (a placeholder far-future date is never shown)
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function ptParts(d) { try { var f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d), g = function (k) { return Number((f.filter(function (x) { return x.type === k; })[0] || {}).value); }; return { y: g('year'), m: g('month'), d: g('day') }; } catch (e) { return null; } }
  function untilText(iso, now) {
    if (typeof iso !== 'string' || !iso || !(now instanceof Date)) return ''; var n = now, end, y, m, d, dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (dm) { y = Number(dm[1]); m = Number(dm[2]); d = Number(dm[3]); end = new Date(Date.UTC(y, m - 1, d, 20)); } else { end = new Date(iso); if (isNaN(end.getTime())) return ''; var q = ptParts(end); if (!q) return ''; y = q.y; m = q.m; d = q.d; }
    if (end.getTime() < n.getTime() - 864e5 || end.getTime() - n.getTime() > 366 * 864e5 || m < 1 || m > 12) return '';
    var cur = ptParts(n); return 'Until ' + MON[m - 1] + ' ' + d + (cur && y !== cur.y ? ', ' + y : '');
  }
  function menuItems(list) {
    return (Array.isArray(list) ? list : []).filter(function (it) { return it && typeof it.title === 'string' && it.title && it.published !== false; }).slice(0, MAX_ITEMS).map(function (it) {
      return { id: typeof it.id === 'string' && ID_RE.test(it.id) ? it.id : '', title: clean(it.title, 120), brand: clean(it.brand, 80), category: clean(it.category, 40) || COPY.other, thc: pct(it.thc), cbd: pct(it.cbd),
        size: clean(it.size, 40), price: clean(it.price, 40), inStock: it.in_stock !== false, image: typeof it.image === 'string' ? it.image : '', desc: clean(it.description, 300) };
    });
  }
  function categories(items) { var seen = {}, out = []; items.forEach(function (it) { if (!seen[it.category]) { seen[it.category] = 1; out.push(it.category); } }); return out; }
  function filterItems(items, o) {
    var q = clean(o && o.q, 60).toLowerCase(), cat = o && o.cat, stock = !!(o && o.inStock), out = items.filter(function (it) {
      return (!cat || it.category === cat) && (!stock || it.inStock) && (!q || (it.title + ' ' + it.brand + ' ' + it.category).toLowerCase().indexOf(q) >= 0);
    });
    if (o && o.az) out = out.slice().sort(function (a, b) { return a.title.toLowerCase() < b.title.toLowerCase() ? -1 : 1; });
    return out;
  }
  function group(items) { var by = {}, order = []; items.forEach(function (it) { if (!by[it.category]) { by[it.category] = []; order.push(it.category); } by[it.category].push(it); }); return order.map(function (c) { return { category: c, items: by[c] }; }); }
  function nameOf(data, ctx, fallback) {
    var p = (data && data.profile) || {}, c = [p.display_name, p.dba, p.legal_name, ctx && ctx.listingName, fallback], CP = root.FMW_COPY || (typeof require === 'function' ? require('./copy.js') : null);
    for (var i = 0; i < c.length; i++) { var t = clean(c[i], 120); if (t && !(CP && CP.licenseShape && CP.licenseShape(t))) return t; }
    return '';
  }
  // NON-PUBLIC PREVIEW (Grok review before the flag flips): adding ?retailPreview=1 to a listing address turns the store page on for THAT page load only. Nothing links to it, nothing is stored, the page asks search
  // engines not to index it and not to be cached; without the parameter (or with the site flag on) nothing changes.
  function previewOn(win) { var q = String((win && win.location && win.location.search) || ''); return /[?&]retailPreview=1(?:&|$)/.test(q); }
  function previewGuard(win) {
    var d = win && win.document; if (!d || !d.head || !d.createElement) return false;
    var set = function (attrs) { var m = d.createElement('meta'); Object.keys(attrs).forEach(function (k) { m.setAttribute(k, attrs[k]); }); d.head.appendChild(m); };
    if (d.querySelectorAll) Array.prototype.slice.call(d.querySelectorAll('meta[name="robots"]')).forEach(function (m) { if (m.parentNode) m.parentNode.removeChild(m); });
    set({ name: 'robots', content: 'noindex,nofollow,noarchive' }); set({ 'http-equiv': 'Cache-Control', content: 'no-store, no-cache' }); set({ 'http-equiv': 'Pragma', content: 'no-cache' }); return true;
  }
  function enabled(win) { var cfg = (win && win.FMW_CONFIG) || {}; if (cfg.retailPage === true) return true; if (previewOn(win)) { previewGuard(win); return true; } return false; }
  // MINIMUM-CONTENT GATE (Grok): the store page is drawn only for a listing that has a display name, opening hours and at least one menu item; anything thinner shows the normal listing page.
  function ready(data, ctx) {
    var win = (ctx && ctx.win) || root, p = (data && data.profile) || {}, F = win.FMW || root.FMW || null, HU = win.FMW_HOURS_UTIL || root.FMW_HOURS_UTIL, listing = ctx && ctx.listing || null;
    var CP = win.FMW_COPY || root.FMW_COPY || (typeof require === 'function' ? require('./copy.js') : null), nm = clean(p.display_name, 120);
    if (!nm || (CP && CP.licenseShape && CP.licenseShape(nm))) return false;
    var hours = false; try { hours = !!(HU && data && data.hours && HU.usable(data.hours).hours) || !!(F && listing && F.hoursKnown(listing)); } catch (e) { hours = false; }
    return hours && typeof data.menu_total === 'number' && data.menu_total >= 1;
  }
  // ---- the page
  function draw(doc, box, data, base, ctx) {
    var win = (ctx && ctx.win) || root, cfg = win.FMW_CONFIG || {}, caps = (data && data.caps) || {}, p = (data && data.profile) || {}, F = win.FMW || root.FMW || null, C = win.FMW_COPY || root.FMW_COPY || null;
    var listing = ctx && ctx.listing || null, lic = ctx && ctx.license || '', ORD = win.FMW_ORDER && typeof win.FMW_ORDER.add === 'function' ? win.FMW_ORDER : null;
    var name = nameOf(data, ctx, ''); if (ctx) ctx.business = name;
    var page = el(doc, 'section', 'retail-page'); page.setAttribute('data-card', 'retail');
    if (name) { try { doc.title = name + ' \u00b7 Find My Weed'; } catch (e) { /* no title to set */ } }   // "<display name> · Find My Weed"
    // ---- media: banner (hero), logo, gallery
    var media = Array.isArray(data && data.media) ? data.media.filter(function (m) { return m && typeof m.path === 'string' && mediaUrl(base, m.path); }) : [];
    var hero = media.filter(function (m) { return m.category === 'hero'; })[0], logo = media.filter(function (m) { return m.category === 'logo'; })[0];
    var photos = media.filter(function (m) { return m.category === 'hero' || m.category === 'gallery'; });
    var top = el(doc, 'div', 'rp-hero'), ban = hero || photos[0], plain = false;
    if (ban) { var im = el(doc, 'img', 'rp-banner'); im.src = mediaUrl(base, ban.path); im.alt = name ? COPY.bannerAlt(name) : ''; im.loading = 'eager'; im.setAttribute('fetchpriority', 'high'); im.decoding = 'async'; top.appendChild(im); } else { top.className += ' rp-hero-plain'; plain = true; }
    var tools = el(doc, 'div', 'rp-hero-tools'); top.appendChild(tools);
    if (photos.length > 1) {
      var allp = el(doc, 'button', 'btn ghost small rp-photos', COPY.photos(photos.length)); allp.type = 'button'; allp.setAttribute('data-act', 'retail-photos'); allp.addEventListener('click', function () { gallery(); }); tools.appendChild(allp);
    }
    var heart = el(doc, 'span', 'rp-heart'); tools.appendChild(heart);
    if (win.FMW_FAVORITES && win.FMW_FAVORITES.mountSaveLink && listing && listing.id) { var sv = win.FMW_FAVORITES.mountSaveLink(doc, listing.id, heart, { win: win }); if (!sv && heart.parentNode) heart.parentNode.removeChild(heart); } else if (heart.parentNode) heart.parentNode.removeChild(heart);
    // no banner photo: the hero is a flat brand-colour banner (never an empty box) with a large logo or the business initial, and the NAME (the page's h1) set in it
    var nameInHero = false;
    if (plain) {
      var fb = el(doc, 'div', 'rp-hero-fallback'); fb.setAttribute('data-act', 'retail-hero-fallback');
      if (logo) { var bl = el(doc, 'img', 'rp-hero-logo'); bl.src = mediaUrl(base, logo.path); bl.alt = name ? COPY.logoAlt(name) : ''; bl.width = 96; bl.height = 96; fb.appendChild(bl); }
      else { var ini = el(doc, 'span', 'rp-hero-initial', (name || '?').replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase() || '?'); ini.setAttribute('aria-hidden', 'true'); fb.appendChild(ini); }
      if (name) { fb.appendChild(el(doc, 'h1', 'rp-name rp-name-hero', name)); nameInHero = true; }
      top.appendChild(fb);
    } else if (logo) { var lg = el(doc, 'img', 'rp-logo'); lg.src = mediaUrl(base, logo.path); lg.alt = name ? COPY.logoAlt(name) : ''; lg.width = 72; lg.height = 72; top.appendChild(lg); }
    page.appendChild(top);
    var gal = null, opener = null, onDocKey = null;
    function closeGallery() { if (onDocKey && doc.removeEventListener) { doc.removeEventListener('keydown', onDocKey); onDocKey = null; }   // the Escape listener lives only while the dialog is open (it used to be added again on every draw)
      if (gal && gal.parentNode) gal.parentNode.removeChild(gal); if (opener && opener.focus) { try { opener.focus(); } catch (e) { /* nothing to focus */ } } }
    function gallery() {
      if (gal && gal.parentNode) return; opener = (doc.activeElement && doc.activeElement.tagName !== 'BODY') ? doc.activeElement : allp || null; gal = el(doc, 'div', 'rp-gallery'); gal.setAttribute('role', 'dialog'); gal.setAttribute('aria-modal', 'true'); gal.setAttribute('aria-label', COPY.galleryTitle); gal.setAttribute('data-act', 'retail-gallery');
      var x = el(doc, 'button', 'btn', COPY.close); x.type = 'button'; x.setAttribute('data-act', 'retail-gallery-close'); x.addEventListener('click', closeGallery); gal.appendChild(x);
      // focus trap (like the site's other dialogs): Tab and Shift+Tab stay inside the dialog, Esc closes, and focus goes back to the button that opened it
      gal.addEventListener('keydown', function (e) {
        if (!e) return; if (e.key === 'Escape') { if (e.preventDefault) e.preventDefault(); closeGallery(); return; }
        if (e.key !== 'Tab') return; var f = gal.querySelectorAll ? Array.prototype.slice.call(gal.querySelectorAll('button, a[href], [tabindex="0"]')) : [x]; if (!f.length) f = [x];
        var first = f[0], last = f[f.length - 1], cur = doc.activeElement;
        if (e.shiftKey && (cur === first || !gal.contains || !gal.contains(cur))) { if (e.preventDefault) e.preventDefault(); last.focus(); } else if (!e.shiftKey && (cur === last || !gal.contains || !gal.contains(cur))) { if (e.preventDefault) e.preventDefault(); first.focus(); }
      });
      photos.forEach(function (m, i) { var g = el(doc, 'img', 'rp-gal-img'); g.src = mediaUrl(base, m.path); g.alt = (name || 'Store') + ' photo ' + (i + 1); g.loading = 'lazy'; g.setAttribute('fetchpriority', 'low'); gal.appendChild(g); });
      doc.body.appendChild(gal); if (x.focus) x.focus();
      if (doc.addEventListener) { onDocKey = function (e) { if (e && e.key === 'Escape' && gal && gal.parentNode) closeGallery(); }; doc.addEventListener('keydown', onDocKey); }
    }
    // ---- name, rating, chips, status
    var head = el(doc, 'div', 'rp-head'); if (name && !nameInHero) head.appendChild(el(doc, 'h1', 'rp-name', name));
    var rate = el(doc, 'p', 'rp-rating muted'); rate.hidden = true; head.appendChild(rate);
    var chips = el(doc, 'p', 'rp-chips');
    function chip(t, cls) { chips.appendChild(el(doc, 'span', 'rp-chip' + (cls ? ' ' + cls : ''), t)); }
    if (caps.storefront === true) chip(COPY.storefront); if (caps.delivery === true) chip(COPY.delivery);
    var orderChip = null;
    if (caps.amenities === true || p.amenities) Object.keys(AMEN).forEach(function (k) { if (p.amenities && p.amenities[k] === true) chip(AMEN[k]); });
    if (p.payments) Object.keys(PAY).forEach(function (k) { if (p.payments[k] === true) chip(PAY[k]); });
    head.appendChild(chips); page.appendChild(head);
    var status = el(doc, 'p', 'rp-status'); status.hidden = true; head.appendChild(status);
    var lh = null, hoursU = null;
    try {
      var HU = win.FMW_HOURS_UTIL || root.FMW_HOURS_UTIL, owner = HU && data && data.hours ? HU.usable(data.hours) : { hours: null, note: '' }; hoursU = owner;
      if (F && listing && F.hoursKnown(listing)) lh = listing; else if (F && owner && owner.hours) { lh = {}; for (var k in (listing || {})) if (Object.prototype.hasOwnProperty.call(listing, k)) lh[k] = listing[k]; lh.hours = owner.hours; if (!lh.tz) lh.tz = 'America/Los_Angeles'; if (!F.hoursKnown(lh)) lh = null; }
    } catch (e) { lh = null; }
    var ordersOpen = false;
    // the clock is injectable (ctx.now: a Date or a function returning one) so the status line is testable at any time of day
    function nowD() { var c = ctx && ctx.now; var d = typeof c === 'function' ? c() : c; return d instanceof Date && !isNaN(d.getTime()) ? d : new Date(); }
    var DAYN = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' }, ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    function nextOpen() {   // the next opening from the hours: { day, start } or null
      var t = F.localTime(nowD(), lh.tz), idx = ORDER.indexOf(t.day); if (idx < 0) return null;
      for (var i = 0; i <= 7; i++) { var d = ORDER[(idx + i) % 7], rs = (lh.hours && lh.hours[d]) || []; for (var k = 0; k < rs.length; k++) { var m = /^(\d{2}):(\d{2})$/.exec(rs[k][0]); if (!m) continue; if (i === 0 && Number(m[1]) * 60 + Number(m[2]) <= t.min) continue; return { day: i === 0 ? 'today' : DAYN[d], start: rs[k][0] }; } }
      return null;
    }
    var note = el(doc, 'p', 'muted rp-note'); note.hidden = true;   // lives at the top of the Menu section (it is only known once the menu arrives; above the buttons it pushed everything down)
    function paintStatus() {
      var bits = [], isOpen = null;
      if (lh && F) { try { var st = F.openState(lh, nowD()); if (st && st.known !== false) { isOpen = st.open === true; if (st.open) bits.push(st.until ? COPY.open(F.fmtTime(st.until)) : COPY.openNow); else { var no = nextOpen(); bits.push(no ? COPY.closedOpens(no.day, F.fmtTime(no.start)) : COPY.closed); } } } catch (e) { /* no hours line */ } }
      if (caps.delivery === true && clean(p.zones, 200)) bits.push(COPY.deliversTo(clean(p.zones, 200)));
      if (caps.delivery === true && minText()) bits.push(COPY.deliveryMin(minText()));
      status.textContent = bits.join(' \u00b7 '); status.hidden = !bits.length; status.className = 'rp-status' + (isOpen === true ? ' open' : isOpen === false ? ' closed' : '');
      note.textContent = ordersOpen ? COPY.orderNote : ''; note.hidden = !ordersOpen;
    }
    function minText() { var v = p.delivery_minimum; if (v == null || v === '') return ''; var t = clean(String(v), 20); return /^[0-9.]+$/.test(t) ? '\u0024' + t : t; }
    paintStatus();
    // ---- actions
    var acts = el(doc, 'div', 'rp-actions');
    function act(label, href, cls, ext) { var a = el(doc, 'a', 'btn ghost rp-act ' + cls, label); a.href = href; a.setAttribute('data-act', 'retail-' + cls); a.setAttribute('aria-label', label + (name ? ': ' + name : '')); if (ext) { a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; } acts.appendChild(a); return a; }
    var tel = telUrl(p.phone || (listing && listing.phone)); if (tel) act(COPY.call, tel, 'call');
    var dir = '';
    try { var apple = /iPhone|iPad|iPod/.test(String(win.navigator && win.navigator.userAgent || '')); dir = listing && F && F.directionsUrl ? F.directionsUrl(listing, apple) : ''; } catch (e) { dir = ''; }
    if (!dir && caps.storefront === true && clean(p.address_line1, 120)) dir = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([p.address_line1, p.address_city, p.address_zip, 'CA'].filter(Boolean).join(', '));
    if (dir) act(COPY.directions, dir, 'directions', true);
    var mail = mailUrl(p.public_email); if (mail) act(COPY.email, mail, 'email');
    var web = httpsUrl(p.website || (listing && listing.website)); if (web) act(COPY.website, web, 'website', true);
    var nav = win.navigator || {};
    var canShare = typeof nav.share === 'function' || (nav.clipboard && typeof nav.clipboard.writeText === 'function');
    var say = el(doc, 'p', 'muted rp-say'); say.setAttribute('role', 'status');
    if (canShare) {
      var sh = el(doc, 'button', 'btn ghost rp-act share', COPY.share); sh.type = 'button'; sh.setAttribute('data-act', 'retail-share'); sh.setAttribute('aria-label', COPY.share + (name ? ': ' + name : ''));
      sh.addEventListener('click', function () {
        var url = String((win.location && win.location.href) || '').split('#')[0];
        if (typeof nav.share === 'function') { Promise.resolve(nav.share({ title: name || 'Find My Weed', url: url })).then(function () {}, function () {}); return; }
        Promise.resolve(nav.clipboard.writeText(url)).then(function () { say.textContent = COPY.copied; }, function () { say.textContent = COPY.shareFail; });
      });
      acts.appendChild(sh);
    }
    if (acts.children.length) { page.appendChild(acts); page.appendChild(say); }
    // ---- deals carousel
    var dealsBox = el(doc, 'section', 'rp-sec rp-deals'); dealsBox.setAttribute('data-card', 'retail-deals'); dealsBox.hidden = true; page.appendChild(dealsBox);
    // ---- menu
    var menuBox = el(doc, 'section', 'rp-sec rp-menu'); menuBox.setAttribute('data-card', 'retail-menu'); menuBox.hidden = true; page.appendChild(menuBox);
    // ---- details
    var det = el(doc, 'section', 'rp-sec rp-details'); det.setAttribute('data-card', 'retail-details'); var dh = el(doc, 'h2', null, COPY.detailsTitle), nDet = 0; det.appendChild(dh);
    function detail(title, nodeOrText) { var d = el(doc, 'div', 'rp-detail'); d.appendChild(el(doc, 'h3', 'biz-h', title)); if (typeof nodeOrText === 'string') d.appendChild(el(doc, 'p', null, nodeOrText)); else d.appendChild(nodeOrText); det.appendChild(d); nDet++; return d; }
    var addr = caps.storefront === true && clean(p.address_line1, 120) ? [clean(p.address_line1, 120), [clean(p.address_city, 60), clean(p.address_zip, 12)].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '';
    if (!addr && listing && F && F.addressLines) { try { var AL = F.addressLines(listing); if (AL && AL.lines && AL.lines.length && !AL.note) addr = AL.lines.join(', '); } catch (e) { addr = ''; } }
    if (addr) detail(COPY.address, addr);
    if (caps.delivery === true && clean(p.zones, 200)) detail(COPY.delivArea, clean(p.zones, 200));
    if (lh && F) {
      try { var tb = el(doc, 'table', 'hours'), today = F.localTime(nowD(), lh.tz).day; tb.appendChild(el(doc, 'caption', 'sr', COPY.hours));
        F.weekHours(lh).forEach(function (h) { var tr = el(doc, 'tr', h.key === today ? 'today' : null), th = el(doc, 'th', null, h.day); th.scope = 'row'; if (h.key === today) tr.setAttribute('aria-current', 'date'); tr.appendChild(th); tr.appendChild(el(doc, 'td', null, h.text)); tb.appendChild(tr); });
        var hd = detail(COPY.hours, tb); if (hoursU && hoursU.note) hd.appendChild(el(doc, 'p', 'muted', clean(hoursU.note, 200)));
      } catch (e) { /* no hours table */ }
    }
    if (clean(p.about, 1000)) detail(COPY.about, clean(p.about, 1000)); else if (clean(p.tagline, 140)) detail(COPY.about, clean(p.tagline, 140));
    if (nDet) page.appendChild(det);
    box.appendChild(page); if (box.className != null) box.className = String(box.className).replace(/\bretail-on\b/, '').trim() + ' retail-on';
    // ---- async parts (each hides itself without data)
    var rpc = ctx && typeof ctx.rpc === 'function' ? ctx.rpc : null;
    if (rpc && lic) {
      rpc(win, 'fmw_public_reviews', { p_license: lic, p_limit: 1, p_offset: 0 }).then(function (r) { var n = Number(r && r.count), avg = r && r.average != null ? Number(r.average) : NaN; if (n >= 1 && isFinite(avg)) { rate.textContent = COPY.rating((Math.round(avg * 10) / 10).toString(), n); rate.hidden = false; } });
      // the Store details stay hidden until the deals and the menu have decided (or 2.5 s pass): drawing them first and then pushing them down with the menu was a layout shift (CLS 0.06-0.23 in Lighthouse)
      var settled = 0, revealed = false; function reveal() { if (revealed) return; revealed = true; det.hidden = false; }
      if (nDet) { det.hidden = true; try { win.setTimeout(reveal, 2500); } catch (e) { reveal(); } }
      function one() { settled++; if (settled >= 2) reveal(); }
      rpc(win, 'fmw_listing_deals', { p_license: lic }).then(function (r) { drawDeals(dealsList(r)); }).then(one, one);
      loadMenu().then(one, one);
    }
    function drawDeals(list) {
      if (!list.length) return; dealsBox.hidden = false; dealsBox.textContent = '';
      var hd2 = el(doc, 'div', 'rp-sec-head'); hd2.appendChild(el(doc, 'h2', null, COPY.dealsTitle));
      var all = el(doc, 'a', 'rp-more', COPY.allDeals); all.href = '#retail-deals-all'; all.setAttribute('aria-label', COPY.allDeals); all.setAttribute('data-act', 'retail-deals-all'); hd2.appendChild(all); dealsBox.appendChild(hd2);
      var car = el(doc, 'div', 'rp-carousel'); car.setAttribute('role', 'list'); car.setAttribute('tabindex', '0'); car.setAttribute('aria-label', COPY.dealsTitle);
      var full = el(doc, 'div', 'rp-deals-all'); full.id = 'retail-deals-all'; full.hidden = true;
      list.forEach(function (d) {
        var c = el(doc, 'article', 'rp-deal' + (d.featured === true ? ' featured' : '')); c.setAttribute('role', 'listitem');
        var img = typeof d.image === 'string' ? mediaUrlDeal(base, d.image) : ''; if (img) { var di = el(doc, 'img', 'rp-deal-img'); di.src = img; di.alt = ''; di.loading = 'lazy'; di.setAttribute('fetchpriority', 'low'); c.appendChild(di); }
        if (d.featured === true) c.appendChild(el(doc, 'span', 'rp-chip', COPY.featured)); c.appendChild(el(doc, 'h3', 'biz-h', clean(d.title, 120))); if (clean(d.detail, 200)) c.appendChild(el(doc, 'p', 'muted', clean(d.detail, 200)));
        var un = untilText(d.ends_at, nowD()); if (un) c.appendChild(el(doc, 'p', 'muted', un)); car.appendChild(c);
        var row = c.cloneNode ? c.cloneNode(true) : null; if (row) full.appendChild(row);
      });
      dealsBox.appendChild(car); dealsBox.appendChild(full);
      all.addEventListener('click', function (e) { if (e && e.preventDefault) e.preventDefault(); full.hidden = !full.hidden; car.hidden = !full.hidden; });
    }
    function mediaUrlDeal(b, pth) { return /^[0-9a-f-]{36}\/deal\/[0-9a-f-]{36}\.(jpg|webp|png)$/.test(pth) && /^https:\/\/[a-z0-9]+\.supabase\.co\/?$/i.test(String(b || '')) ? String(b).replace(/\/$/, '') + '/storage/v1/object/public/fmw-business-media/' + pth : ''; }
    // ---- the menu: load every page (up to MAX_ITEMS), then search / filter / group on the page
    var items = [], state = { q: '', cat: '', inStock: false, az: false };
    function loadMenu() {
      var got = [], total = 0;
      function next(offset) {
        return rpc(win, 'fmw_listing_menu', { p_license: lic, p_limit: 100, p_offset: offset }).then(function (r) {
          if (!r || !Array.isArray(r.items)) { if (!offset) return fail(); return; }
          if (!offset) { ordersOpen = r.orders_open === true && !!ORD; total = typeof r.total === 'number' ? r.total : r.items.length; }
          got = got.concat(r.items);
          if (r.items.length === 100 && got.length < Math.min(total, MAX_ITEMS)) return next(offset + 100);
        });
      }
      function fail() { menuBox.hidden = true; menuBox.textContent = ''; }   // no menu data: the section is hidden, with no text
      return next(0).then(function () { items = menuItems(got); if (ordersOpen && !orderChip) { orderChip = true; chip(COPY.orderAhead, 'rp-chip-order'); } paintStatus(); if (items.length) drawMenu(); }, function () { fail(); });
    }
    var listEl = null, countEl = null, catRow = null;
    function drawMenu() {
      menuBox.hidden = false; menuBox.textContent = ''; menuBox.appendChild(el(doc, 'h2', null, COPY.menuTitle)); menuBox.appendChild(note);
      var bar = el(doc, 'div', 'rp-menu-bar'), lab = el(doc, 'label', 'rp-search'), inp = el(doc, 'input'); inp.type = 'search'; inp.name = 'menu-q'; inp.setAttribute('placeholder', COPY.search); inp.setAttribute('maxlength', '60'); inp.setAttribute('autocomplete', 'off');
      lab.appendChild(el(doc, 'span', 'sr', COPY.searchLabel)); lab.appendChild(inp); bar.appendChild(lab);
      var fb = el(doc, 'button', 'btn ghost rp-filter', COPY.filter); fb.type = 'button'; fb.setAttribute('aria-expanded', 'false'); fb.setAttribute('data-act', 'retail-filter'); bar.appendChild(fb); menuBox.appendChild(bar);
      var panel = el(doc, 'div', 'rp-filter-panel'); panel.hidden = true;
      var l1 = el(doc, 'label', 'check'), c1 = el(doc, 'input'); c1.type = 'checkbox'; c1.name = 'instock'; l1.appendChild(c1); l1.appendChild(el(doc, 'span', null, ' ' + COPY.inStock));
      var l2 = el(doc, 'label', 'check'), c2 = el(doc, 'input'); c2.type = 'checkbox'; c2.name = 'az'; l2.appendChild(c2); l2.appendChild(el(doc, 'span', null, ' ' + COPY.az)); panel.appendChild(l1); panel.appendChild(l2); menuBox.appendChild(panel);
      catRow = el(doc, 'p', 'rp-cats'); catRow.setAttribute('role', 'group'); catRow.setAttribute('aria-label', 'Categories'); menuBox.appendChild(catRow);
      countEl = el(doc, 'p', 'rp-count muted'); countEl.setAttribute('role', 'status'); countEl.setAttribute('aria-live', 'polite'); menuBox.appendChild(countEl);
      listEl = el(doc, 'div', 'rp-list'); menuBox.appendChild(listEl);
      var cats = categories(items);
      function catBtn(label, value) { var b = el(doc, 'button', 'rp-cat', label); b.type = 'button'; b.setAttribute('data-cat', value); b.setAttribute('aria-pressed', state.cat === value ? 'true' : 'false'); b.addEventListener('click', function () { state.cat = value; paintCats(); paintList(); }); catRow.appendChild(b); return b; }
      function paintCats() { catRow.textContent = ''; catBtn(COPY.all, ''); cats.forEach(function (c) { catBtn(c, c); }); }
      paintCats();
      inp.addEventListener('input', function () { state.q = inp.value; paintList(); });
      fb.addEventListener('click', function () { panel.hidden = !panel.hidden; fb.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true'); });
      c1.addEventListener('change', function () { state.inStock = c1.checked === true; paintList(); }); c2.addEventListener('change', function () { state.az = c2.checked === true; paintList(); });
      paintList();
    }
    var cartAdd = {};
    function paintList() {
      var shown = filterItems(items, state); listEl.textContent = ''; countEl.textContent = COPY.products(shown.length);
      if (!shown.length) { listEl.appendChild(el(doc, 'p', 'muted', COPY.noMatch)); return; }
      group(shown).forEach(function (g) {
        var sec = el(doc, 'div', 'rp-group'); sec.appendChild(el(doc, 'h3', 'rp-group-h', g.category));
        g.items.forEach(function (it) { sec.appendChild(row(it)); }); listEl.appendChild(sec);
      });
    }
    function itemImage(it) {
      var cfgp = cfg.authProject, own = cfgp && it.image ? mediaUrl(cfgp.url, it.image) : '', src = own, stock = false, M = win.FMW_MENU || root.FMW_MENU;
      if (!src && M && M.imageFor) { try { var f = M.imageFor({ title: it.title, category: it.category }, ''); src = f.src; stock = f.stock; } catch (e) { src = ''; } }
      if (!src) return null; var im = el(doc, 'img', 'rp-item-pic' + (stock ? ' stock' : '')); im.src = src; im.alt = ''; im.loading = 'lazy'; im.setAttribute('fetchpriority', 'low'); im.width = 72; im.height = 72; return im;
    }
    function row(it) {
      var r = el(doc, 'div', 'rp-row'), t = el(doc, 'div', 'rp-row-txt');
      if (it.brand) t.appendChild(el(doc, 'p', 'rp-brand', it.brand)); t.appendChild(el(doc, 'p', 'rp-title', it.title));
      var pot = [it.thc ? 'THC ' + it.thc : '', it.cbd ? 'CBD ' + it.cbd : ''].filter(Boolean).join(' · '); if (pot) t.appendChild(el(doc, 'p', 'muted rp-pot', pot));
      var ps = [it.price, it.size].filter(Boolean).join(' · '); if (ps) t.appendChild(el(doc, 'p', 'rp-price', ps)); if (!it.inStock) t.appendChild(el(doc, 'p', 'muted', COPY.out));
      r.appendChild(t); var pic = itemImage(it); if (pic) r.appendChild(pic);
      if (ordersOpen && it.id && it.inStock && ORD) {
        var b = el(doc, 'button', 'rp-add', '+'); b.type = 'button'; b.setAttribute('data-act', 'add-to-cart'); b.setAttribute('aria-label', COPY.add(it.title));
        var q0 = typeof ORD.qtyOf === 'function' ? ORD.qtyOf(it.id) : 0; if (q0 > 0) b.textContent = String(q0);
        b.addEventListener('click', function () { var q = ORD.add({ license: lic, business: name, delivery: caps.delivery === true, id: it.id, title: it.title, size: it.size, price: it.price }); if (q) b.textContent = String(q); });
        r.appendChild(b);
      }
      return r;
    }
    // ---- the cart bar: only when order-ahead exists (never in the store app) and the cart holds an item; ABOVE the phone bottom bar (--mnav-h, js/mnav.js) so nothing sits behind it
    if (ORD && typeof ORD.count === 'function') {
      var bar2 = el(doc, 'div', 'rp-cartbar'); bar2.hidden = true; bar2.setAttribute('data-act', 'retail-cartbar');
      var vb = el(doc, 'button', 'btn', COPY.viewCart(0)); vb.type = 'button'; vb.setAttribute('data-act', 'retail-view-cart'); bar2.appendChild(vb);
      vb.addEventListener('click', function () {
        var phone = win.matchMedia ? win.matchMedia('(max-width:767px)').matches : false, b = doc.getElementById ? doc.getElementById(phone ? 'alerts-btn' : 'cart-btn') : null; if (!b && doc.getElementById) b = doc.getElementById('cart-btn') || doc.getElementById('alerts-btn'); if (b && b.click) b.click();
      });
      var paintBar = function () { var n = Number(ORD.count()) || 0; vb.textContent = COPY.viewCart(n); bar2.hidden = !(n > 0); if (page.classList) { if (n > 0) page.classList.add('has-cartbar'); else page.classList.remove('has-cartbar'); } else page.className = String(page.className).replace(/\bhas-cartbar\b/, '').trim() + (n > 0 ? ' has-cartbar' : ''); };
      page.appendChild(bar2); paintBar(); if (typeof ORD.subscribe === 'function') ORD.subscribe(paintBar);
    }
    return true;
  }
  var api = { draw: draw, ready: ready, enabled: enabled, previewOn: previewOn, untilText: untilText, COPY: COPY, dealsList: dealsList, menuItems: menuItems, categories: categories, filterItems: filterItems, group: group, nameOf: nameOf, mediaUrl: mediaUrl, telUrl: telUrl, mailUrl: mailUrl, httpsUrl: httpsUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_RETAIL = api;
})(typeof window !== 'undefined' ? window : globalThis);
