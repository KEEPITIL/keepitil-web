// Services category core (site.json "services", default false: every entry point is inert while it is off). FREE and INFO ONLY: a name, an about, the service types, the area, a website or
// social links and a Contact button. There is no menu, cart, order, wholesale, price, Prime or license badge anywhere in this file or in what the server returns (public.fmw_public_services is
// a fixed allow-list). Text goes in with textContent only; links only when https (website, social) or a plain mailto (Contact).
// The rules at the top mirror the server's validator (fmw.svl_clean) so a visitor sees the reason before the request; the server decides.
(function (root) {
  var K = root.FMW_SERVICES_COPY || (typeof require === 'function' ? require('./services-copy.js') : null);
  var SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/, EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
  // license-shaped text (a state license number, anywhere in the text): the same shapes the server refuses
  var LICENSE_IN = /([a-z]{1,4}\d{0,2}-\d{7}|ccl\d{2}-\d{7}|dcc-\d{8})/i;
  var CLINIC = /\b(doctors?|physicians?|clinics?|telehealth|telemedicine|medical (marijuana |cannabis )?cards?|420 evaluations?|recommendation letters?)\b/i;
  var NETWORKS = ['instagram', 'facebook', 'x', 'tiktok', 'linkedin', 'youtube'];

  function on(win) { var c = win && win.FMW_CONFIG; return !!(c && c.services === true && c.authProject && c.authProject.url && c.authProject.anonKey); }
  function httpsUrl(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s || s.length > 300 || !/^https:\/\//i.test(s) || /[\s<>"']/.test(s)) return '';
    try {
      var u = new URL(s), h = u.hostname.toLowerCase();
      if (u.protocol !== 'https:' || u.username || u.password || h === 'localhost' || h.slice(-6) === '.local' || h.indexOf('.') < 0) return '';
      if (/^(127\.|10\.|192\.168\.|0\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(h)) return '';
      return s;   // the visitor's own text, unchanged (the server stores exactly what it validates)
    } catch (e) { return ''; }
  }
  function mailto(email) { var e = String(email == null ? '' : email).trim(); return e.length <= 254 && EMAIL.test(e) ? 'mailto:' + e : ''; }
  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }

  // the form's answers -> { ok: true, data } (the shape the server takes) or { ok: false, code, field }: ONE reason at a time, in the order the form reads
  function check(d) {
    d = d || {};
    var name = trim(d.name), about = trim(d.about), cn = trim(d.contactName), em = trim(d.publicEmail).toLowerCase();
    var types = [], seen = {}; (Array.isArray(d.types) ? d.types : []).forEach(function (t) { if (typeof t === 'string' && !seen[t]) { seen[t] = 1; types.push(t); } });
    var stw = d.statewide === true, cts = [], cs = {}; (Array.isArray(d.counties) ? d.counties : []).forEach(function (c) { if (typeof c === 'string' && !cs[c]) { cs[c] = 1; cts.push(c); } });
    var bad = function (code, field) { return { ok: false, code: code, field: field }; };
    if (name.length < 2 || name.length > 120) return bad('name', 'name');
    if (LICENSE_IN.test(name) || LICENSE_IN.test(about) || LICENSE_IN.test(cn)) return bad('license_shaped', 'about');
    if (CLINIC.test(name + ' ' + about)) return bad('not_allowed_clinic', 'about');
    if (types.length < 1 || types.length > 5) return bad('types', 'types');
    if (about.length < 10 || about.length > 1000) return bad('about', 'about');
    if (!stw && cts.length < 1) return bad('area', 'area');
    var web = trim(d.website), site = '';
    if (web) { site = httpsUrl(web); if (!site) return bad('url', 'website'); }
    var soc = {}, any = false;
    NETWORKS.forEach(function (n) {
      var v = trim(d.social && d.social[n]); if (!v) return;
      var u = httpsUrl(v); if (!u) { soc = null; return; }
      if (soc) { soc[n] = u; any = true; }
    });
    if (soc === null) return bad('url', 'social');
    if (!site && !any) return bad('link', 'website');
    if (cn.length < 2 || cn.length > 80) return bad('contactName', 'contactName');
    if (!EMAIL.test(em) || em.length > 254) return bad('email', 'publicEmail');
    return { ok: true, data: { name: name, about: about, contact_name: cn, public_email: em, website: site || null, social: soc, service_types: types, statewide: stw, counties: stw ? [] : cts } };
  }
  // the server's refusal text -> a copy key (K.errors[key])
  function errorCode(text) {
    var t = String(text == null ? '' : (text.message || text.error_description || text.msg || text));
    var m = /(license_shaped|not_allowed_clinic|use_business_path|already_applied|suspended)/.exec(t);
    if (m) return m[1];
    if (/https only/.test(t)) return 'url';
    if (/counties:/.test(t)) return 'area';
    if (/service_types:/.test(t)) return 'types';
    if (/public_email/.test(t)) return 'email';
    if (/website: a website/.test(t)) return 'link';
    if (/about:/.test(t)) return 'about';
    if (/name:/.test(t)) return 'name';
    if (/contact_name/.test(t)) return 'contactName';
    return 'generic';
  }
  function errText(code) { return (K.errors[code] || K.errors.generic); }

  // ---- the server (PostgREST rpc on the public wrappers). Anonymous reads use the anon key as the bearer; the owner calls use the person's own token.
  function rpc(win, name, body, token) {
    var cfg = win && win.FMW_CONFIG && win.FMW_CONFIG.authProject, f = win && win.fetch;
    if (!cfg || !cfg.url || !cfg.anonKey || typeof f !== 'function') return Promise.resolve({ ok: false, status: 0, data: null });
    return f(cfg.url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + (token || cfg.anonKey) }, body: JSON.stringify(body || {}) })
      .then(function (r) { return (r && r.json ? r.json().then(function (j) { return j; }, function () { return null; }) : Promise.resolve(null)).then(function (j) { return { ok: !!(r && r.ok), status: r ? r.status : 0, data: j }; }); },
            function () { return { ok: false, status: 0, data: null }; });
  }
  function types(win) {
    return rpc(win, 'fmw_service_types', {}).then(function (r) {
      var ok = r.ok && Array.isArray(r.data) && r.data.length && r.data.every(function (t) { return t && SLUG.test(String(t.slug)) && typeof t.label === 'string'; });
      return ok ? r.data.map(function (t) { return { slug: t.slug, label: t.label }; }) : K.types.slice();
    });
  }
  function list(win, o) {
    o = o || {};
    return rpc(win, 'fmw_public_services', { p_county: o.county || null, p_type: o.type || null, p_limit: o.limit || 100, p_offset: o.offset || 0 }).then(function (r) { return r.ok && Array.isArray(r.data) ? r.data.filter(sane) : []; });
  }
  function one(win, slug) {
    if (!SLUG.test(String(slug || ''))) return Promise.resolve(null);
    return rpc(win, 'fmw_public_service', { p_slug: slug }).then(function (r) { return r.ok && r.data && sane(r.data) ? r.data : null; });
  }
  function sane(s) { return !!s && typeof s === 'object' && SLUG.test(String(s.slug)) && typeof s.name === 'string' && s.name.length > 0; }
  function mine(win, token) { return rpc(win, 'fmw_my_service', {}, token).then(function (r) { return r.ok ? { ok: true, data: r.data && r.data.slug ? r.data : null } : { ok: false }; }); }
  function write(win, token, name, data) { return rpc(win, name, { p: data }, token).then(function (r) { return r.ok ? { ok: true, data: r.data } : { ok: false, code: errorCode(r.data && (r.data.message || r.data.hint) ? (r.data.message + ' ' + (r.data.hint || '')) : ''), status: r.status }; }); }
  function apply(win, token, data) { return write(win, token, 'fmw_service_apply', data); }
  function save(win, token, data) { return write(win, token, 'fmw_service_save', data); }
  function remove(win, token) { return rpc(win, 'fmw_service_delete', {}, token).then(function (r) { return { ok: r.ok }; }); }

  // ---- showing a listing. Every function takes a card / page object from the public readers.
  function areaText(s) {
    var a = (s && s.area) || {};
    if (a.statewide) return K.page.statewide;
    var n = Array.isArray(a.counties) ? a.counties.length : 0;
    return n === 0 ? '' : n <= 3 ? a.counties.join(', ') : K.page.counties(n);
  }
  function typeLabels(s) { return (Array.isArray(s && s.service_types) ? s.service_types : []).map(function (t) { return String(t && t.label || ''); }).filter(Boolean); }
  function href(win, slug) { var b = (win && win.FMW_CONFIG && win.FMW_CONFIG.basePath) || ''; return b + '/listing.html?svc=' + encodeURIComponent(slug); }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function card(doc, s, win) {
    var li = el(doc, 'li', 'svc-card'), a = el(doc, 'a', 'svc-card-in'); a.href = href(win, s.slug); a.setAttribute('aria-label', K.page.viewOne(s.name));
    var top = el(doc, 'div', 'svc-card-top'); top.appendChild(el(doc, 'strong', 'svc-name', s.name));
    if (typeof s.badge === 'string' && s.badge) top.appendChild(el(doc, 'span', 'svc-badge', s.badge));   // the house listing's label comes from the server row, never from this file
    a.appendChild(top);
    var t = typeLabels(s).join(' · '); if (t) a.appendChild(el(doc, 'span', 'svc-types muted', t));
    var ar = areaText(s); if (ar) a.appendChild(el(doc, 'span', 'svc-area muted', ar));
    if (s.about) a.appendChild(el(doc, 'p', 'svc-about', String(s.about)));
    li.appendChild(a); return li;
  }
  function detail(doc, s, win) {
    var box = el(doc, 'article', 'svc-detail');
    var h = el(doc, 'h1', 'name', s.name); box.appendChild(h);
    if (typeof s.badge === 'string' && s.badge) box.appendChild(el(doc, 'p', 'svc-badge', s.badge));
    var about = el(doc, 'section', 'card'); about.appendChild(el(doc, 'h2', null, K.page.about)); about.appendChild(el(doc, 'p', null, String(s.about || ''))); box.appendChild(about);
    var tl = typeLabels(s);
    if (tl.length) { var o = el(doc, 'section', 'card'); o.appendChild(el(doc, 'h2', null, K.page.offers)); var ul = el(doc, 'ul', 'svc-types-list'); tl.forEach(function (x) { ul.appendChild(el(doc, 'li', null, x)); }); o.appendChild(ul); box.appendChild(o); }
    var area = s.area && s.area.statewide ? K.page.statewide : (Array.isArray(s.area && s.area.counties) ? s.area.counties.join(', ') : '');
    if (area) { var ar = el(doc, 'section', 'card'); ar.appendChild(el(doc, 'h2', null, K.page.area)); ar.appendChild(el(doc, 'p', null, area)); box.appendChild(ar); }
    var links = el(doc, 'section', 'card svc-links'), any = false;
    var web = httpsUrl(s.website);
    if (web) { var wa = el(doc, 'a', 'btn ghost', K.page.website); wa.href = web; wa.target = '_blank'; wa.rel = 'noopener noreferrer nofollow'; links.appendChild(wa); any = true; }
    NETWORKS.forEach(function (n) {
      var u = httpsUrl(s.social && s.social[n]); if (!u) return;
      var a = el(doc, 'a', 'btn ghost', (K.networks.filter(function (x) { return x[0] === n; })[0] || [n, n])[1]); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; links.appendChild(a); any = true;
    });
    if (any) box.appendChild(links);
    var mt = mailto(s.contact && s.contact.email);
    if (mt) { var c = el(doc, 'section', 'card svc-contact'), b = el(doc, 'a', 'btn', K.page.contact); b.href = mt; b.setAttribute('data-act', 'contact'); b.setAttribute('aria-describedby', 'svc-contact-note'); var n2 = el(doc, 'p', 'muted', K.page.contactNote); n2.id = 'svc-contact-note'; c.appendChild(b); c.appendChild(n2); box.appendChild(c); }
    box.appendChild(el(doc, 'p', 'muted svc-info', K.page.info));
    return box;
  }

  var api = { on: on, check: check, errorCode: errorCode, errText: errText, rpc: rpc, types: types, list: list, one: one, mine: mine, apply: apply, save: save, remove: remove,
              areaText: areaText, typeLabels: typeLabels, href: href, card: card, detail: detail, httpsUrl: httpsUrl, mailto: mailto, SLUG: SLUG, NETWORKS: NETWORKS.slice() };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_SERVICES = api;
})(typeof window !== 'undefined' ? window : globalThis);
