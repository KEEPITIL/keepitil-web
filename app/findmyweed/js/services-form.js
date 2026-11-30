// The Services form fields (site.json "services"): ONE builder used by the sign-up path and by the owner's card on the account page. Builds the fields only (no <form>, no network, no storage);
// the caller owns the submit, reads the answers with read() and shows a refusal with mark(). Text goes in with textContent only. No price, menu, license or payment field exists here.
(function (root) {
  var K = root.FMW_SERVICES_COPY || (typeof require === 'function' ? require('./services-copy.js') : null);
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // o: { types: [{ slug, label }], idp: 'svc', publicEmail: 'default value', copy: K.signup }
  function build(doc, o) {
    o = o || {}; var W = o.copy || K.signup, idp = o.idp || 'svc', f = {}, wrap = el(doc, 'div', 'svc-fields');
    function field(key, label, hint, ctl) {
      var l = el(doc, 'label', 'field'); l.appendChild(el(doc, 'span', null, label)); l.appendChild(ctl);
      if (hint) l.appendChild(el(doc, 'span', 'hint', hint));
      f[key] = ctl; wrap.appendChild(l); return l;
    }
    function text(name, max, auto) { var i = el(doc, 'input'); i.type = 'text'; i.name = name; i.id = idp + '-' + name; i.maxLength = max; if (auto) i.setAttribute('autocomplete', auto); return i; }
    function sect(title, body) { var fs = el(doc, 'fieldset', 'biz-sec'); fs.appendChild(el(doc, 'legend', null, title)); body(fs); wrap.appendChild(fs); }
    function inField(parent, key, label, hint, ctl) { var l = el(doc, 'label', 'field'); l.appendChild(el(doc, 'span', null, label)); l.appendChild(ctl); if (hint) l.appendChild(el(doc, 'span', 'hint', hint)); f[key] = ctl; parent.appendChild(l); }

    sect(W.secService, function (fs) {
      inField(fs, 'name', W.name, W.nameHint, text('name', 120, 'organization'));
      var about = el(doc, 'textarea'); about.name = 'about'; about.id = idp + '-about'; about.rows = 5; about.maxLength = 1000;
      inField(fs, 'about', W.about, W.aboutHint, about);
      var tp = el(doc, 'fieldset', 'svc-types'); tp.appendChild(el(doc, 'legend', null, W.type)); tp.appendChild(el(doc, 'p', 'hint', W.typeHint));
      f.typeBoxes = [];
      (o.types || K.types).forEach(function (t) {
        var cb = el(doc, 'input'); cb.type = 'checkbox'; cb.name = 'type'; cb.value = t.slug;
        var l = el(doc, 'label', 'check'); l.appendChild(cb); l.appendChild(el(doc, 'span', null, t.label)); tp.appendChild(l); f.typeBoxes.push(cb);
        cb.addEventListener('change', function () { if (cb.checked && f.typeBoxes.filter(function (b) { return b.checked; }).length > 5) cb.checked = false; });   // at most five
      });
      f.types = tp; fs.appendChild(tp);
    });
    sect(W.secArea, function (fs) {
      var sw = el(doc, 'input'); sw.type = 'checkbox'; sw.name = 'statewide'; var sl = el(doc, 'label', 'check'); sl.appendChild(sw); sl.appendChild(el(doc, 'span', null, W.statewide)); fs.appendChild(sl); f.statewide = sw;
      var cs = el(doc, 'fieldset', 'svc-counties'); cs.appendChild(el(doc, 'legend', null, W.countiesLegend)); cs.appendChild(el(doc, 'p', 'hint', W.countiesHint));
      var grid = el(doc, 'div', 'svc-county-grid'); f.countyBoxes = [];
      K.counties.forEach(function (c) { var cb = el(doc, 'input'); cb.type = 'checkbox'; cb.name = 'county'; cb.value = c; var l = el(doc, 'label', 'check'); l.appendChild(cb); l.appendChild(el(doc, 'span', null, c)); grid.appendChild(l); f.countyBoxes.push(cb); });
      cs.appendChild(grid); fs.appendChild(cs); f.counties = cs;
      var sync = function () { cs.hidden = sw.checked === true; if (sw.checked) f.countyBoxes.forEach(function (b) { b.checked = false; }); };
      sw.addEventListener('change', sync); f.syncArea = sync;
    });
    sect(W.secContact, function (fs) {
      var web = text('website', 300, 'url'); web.setAttribute('inputmode', 'url'); inField(fs, 'website', W.website, W.websiteHint, web);
      fs.appendChild(el(doc, 'p', 'hint', W.socialHint));
      f.social = {};
      K.networks.forEach(function (n) { var i = text('social-' + n[0], 300); i.setAttribute('inputmode', 'url'); inField(fs, 'social_' + n[0], n[1], null, i); f.social[n[0]] = i; });
      inField(fs, 'contactName', W.contactName, W.contactNameHint, text('contact_name', 80, 'name'));
      var em = el(doc, 'input'); em.type = 'email'; em.name = 'public_email'; em.id = idp + '-public_email'; em.maxLength = 254; em.setAttribute('autocomplete', 'email'); if (o.publicEmail) em.value = o.publicEmail;
      inField(fs, 'publicEmail', W.publicEmail, W.publicEmailHint, em);
    });
    wrap.appendChild(el(doc, 'p', 'muted svc-not-allowed', W.notAllowed));

    var api = {
      node: wrap,
      read: function () {
        var soc = {}; K.networks.forEach(function (n) { soc[n[0]] = f.social[n[0]].value; });
        return { name: f.name.value, about: f.about.value, types: f.typeBoxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; }), statewide: f.statewide.checked === true,
                 counties: f.countyBoxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; }), website: f.website.value, social: soc, contactName: f.contactName.value, publicEmail: f.publicEmail.value };
      },
      // an owner's saved listing (public.fmw_my_service) into the fields
      fill: function (m) {
        m = m || {};
        f.name.value = m.name || ''; f.about.value = m.about || ''; f.website.value = m.website || ''; f.contactName.value = m.contact_name || ''; f.publicEmail.value = m.public_email || '';
        var ts = Array.isArray(m.service_types) ? m.service_types : [], cs = Array.isArray(m.counties) ? m.counties : [];
        f.typeBoxes.forEach(function (b) { b.checked = ts.indexOf(b.value) >= 0; });
        f.statewide.checked = m.statewide === true; f.countyBoxes.forEach(function (b) { b.checked = cs.indexOf(b.value) >= 0; }); f.syncArea();
        K.networks.forEach(function (n) { f.social[n[0]].value = (m.social && m.social[n[0]]) || ''; });
      },
      // the control a refusal points at (answers of services.js check(): website, social, ...): the field is focused so a screen reader lands on it
      mark: function (field) {
        var c = field === 'social' ? f.social.instagram : field === 'types' ? f.typeBoxes[0] : field === 'area' ? f.statewide : f[field];
        if (c && c.setAttribute) c.setAttribute('aria-invalid', 'true'); if (c && c.focus) c.focus();
      },
      clearMarks: function () { [f.name, f.about, f.website, f.contactName, f.publicEmail, f.statewide].concat(f.typeBoxes).forEach(function (c) { if (c && c.removeAttribute) c.removeAttribute('aria-invalid'); }); }
    };
    return api;
  }
  var api = { build: build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_SERVICES_FORM = api;
})(typeof window !== 'undefined' ? window : globalThis);
