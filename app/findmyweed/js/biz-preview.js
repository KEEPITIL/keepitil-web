// Dashboard "Preview" tab: a private look at the business's listing the way customers will see it. It is built from the account's own profile (ctx.biz), so it works before the
// listing is published; nobody else can open it. When the listing IS public the tab also links to the real page. textContent only; the only request is the static
// data/listings-index.json (the same file the header's Customer view reads). Registers in window.FMW_DASHBOARD_TABS for every role.
(function (root) {
  var COPY = {
    tab: 'Preview', title: 'Customer preview', note: 'Only you and your team can see this. It shows your listing the way customers will see it.',
    unpublished: 'Your listing is not public yet. This is what it will look like when it is.', published: 'Your listing is public.', openPublic: 'Open your public page',
    nothing: 'Add a public name, a short description and your contact details on the Profile tab and they appear here.', about: 'About', contact: 'Contact', address: 'Address', pay: 'Ways to pay', amen: 'Amenities',
    payNames: { cash: 'Cash', debit: 'Debit', atm: 'ATM on site' }, amenNames: { ada: 'Wheelchair accessible', parking: 'Parking', pickup: 'In-store pickup', curbside: 'Curbside', medical: 'Medical patients welcome' }
  };
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function s(v, n) { return typeof v === 'string' ? v.trim().slice(0, n || 200) : ''; }
  function names(map, set) { return Object.keys(map).filter(function (k) { return set && set[k] === true; }).map(function (k) { return map[k]; }); }
  function publicId(win, biz) {
    var f = win.fetch, want = s(biz && biz.license && biz.license.number, 40).toUpperCase();
    if (typeof f !== 'function' || !want) return Promise.resolve('');
    return Promise.resolve().then(function () { return f.call(win, 'data/listings-index.json', { cache: 'no-store' }); })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (j) {
        var row = (j && Array.isArray(j.listings) ? j.listings : []).filter(function (l) { return l && s(l.license, 40).toUpperCase() === want && l.published !== false; })[0];
        return row && typeof row.id === 'string' && /^[a-z0-9-]{1,80}$/i.test(row.id) ? row.id : '';
      }).catch(function () { return ''; });
  }
  function line(doc, parent, label, text) { if (!text) return false; var p = el(doc, 'p'); p.appendChild(el(doc, 'strong', null, label + ': ')); p.appendChild(doc.createTextNode(text)); parent.appendChild(p); return true; }
  function mount(doc, panel, ctx) {
    var biz = ctx.biz || {}, p = biz.profile || {}, L = biz.license || {};
    panel.appendChild(el(doc, 'h2', null, COPY.title)); panel.appendChild(el(doc, 'p', 'muted', COPY.note));
    var status = el(doc, 'p', 'muted'); status.setAttribute('role', 'status'); status.setAttribute('data-act', 'preview-status'); panel.appendChild(status);
    var card = el(doc, 'section', 'dash-item'); card.setAttribute('data-act', 'preview-card'); panel.appendChild(card);
    var name = s(p.display_name, 120) || s(L.legal_name, 120);
    var any = false;
    if (name) { card.appendChild(el(doc, 'h3', null, name)); any = true; }
    var tag = s(p.tagline, 140); if (tag) { card.appendChild(el(doc, 'p', null, tag)); any = true; }
    var about = s(p.about, 1200); if (about) { any = line(doc, card, COPY.about, about) || any; }
    var addr = [s(p.address_line1, 120), s(p.address_city, 80), s(p.address_zip, 12)].filter(Boolean).join(', ');
    any = line(doc, card, COPY.address, addr) || any;
    var contact = [s(p.public_email, 120), s(p.phone, 30), s(p.website, 200)].filter(Boolean).join(' · ');
    any = line(doc, card, COPY.contact, contact) || any;
    any = line(doc, card, COPY.pay, names(COPY.payNames, p.payments).join(', ')) || any;
    any = line(doc, card, COPY.amen, names(COPY.amenNames, p.amenities).join(', ')) || any;
    if (!any) card.appendChild(el(doc, 'p', 'muted', COPY.nothing));
    publicId(ctx.win, biz).then(function (id) {
      if (!id) { status.textContent = COPY.unpublished; return; }
      status.textContent = COPY.published + ' ';
      var a = el(doc, 'a', 'btn ghost', COPY.openPublic); a.href = 'listing.html?id=' + encodeURIComponent(id); status.appendChild(a);
    });
  }
  var list = root.FMW_DASHBOARD_TABS = root.FMW_DASHBOARD_TABS || [];
  list.push({ key: 'preview', label: COPY.tab, roles: ['owner', 'manager', 'editor'], mount: mount });
  var api = { mount: mount, publicId: publicId, COPY: COPY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_PREVIEW = api;
})(typeof window !== 'undefined' ? window : globalThis);
