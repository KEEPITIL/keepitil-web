/* KEEPITIL admin Connect panel (Joe 2026-12-22: "Admins control all aspects of the website"). Connect profiles (artists, brands, organizers, venue profiles) and venue pages:
   find, edit a short set of text fields, set the category, hide / show. Admins only (is_admin true). NO delete: hide keeps the row.
   Talks only to the admin RPCs of docs/proposed/ADMIN_CONNECT_profiles.DRAFT.sql. UNTIL THAT SQL IS APPLIED the RPCs do not exist: the panel says so and shows nothing.
   Everything from the server is set with textContent / input.value; nothing is parsed as HTML. */
(function (root) {
  'use strict';
  var TABS = [['profiles', 'all', 'All profiles'], ['profiles', 'artists', 'Artists'], ['profiles', 'brands', 'Brands'], ['profiles', 'organizers', 'Organizers'], ['profiles', 'venues', 'Venue profiles'],
    ['profiles', 'hidden', 'Hidden'], ['profiles', 'review', 'In review'], ['venues', 'all', 'Venue pages']];
  var CATS = ['', 'artist', 'brand', 'organizer', 'venue', 'services'];
  var PFIELDS = [['display_name', 'Name'], ['location', 'Location'], ['tagline', 'Tagline'], ['bio', 'Bio'], ['about', 'About']];
  var VFIELDS = [['name', 'Name'], ['city', 'City'], ['address', 'Address'], ['tagline', 'Tagline'], ['about', 'About'], ['booking_note', 'Booking note']];
  var SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;

  function call(sb, name, args) {
    return new Promise(function (resolve) {
      try { Promise.resolve(sb.rpc(name, args)).then(function (r) { resolve(r || { error: { message: 'no answer' } }); }, function (e) { resolve({ error: e || { message: 'failed' } }); }); }
      catch (e) { resolve({ error: e }); }
    });
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function isHidden(kind, r) { return kind === 'venues' ? r.status === 'draft' : r.status === 'hidden'; }
  /* buttons per row as [action, label, needsConfirm]; never a delete */
  function actionsFor(kind, r) {
    var a = [['edit', 'Edit', false]];
    if (isHidden(kind, r)) a.push(['show', 'Show', false]);
    else a.push(['hide', 'Hide', true]);
    if (kind === 'profiles' && r.status === 'review') a.push(['show', 'Publish', false]);
    return a;
  }
  function editForm(doc, kind, r, save, cancel) {
    var f = el(doc, 'form', 'ac-edit'), fields = kind === 'venues' ? VFIELDS : PFIELDS, inputs = {};
    fields.forEach(function (x) {
      var l = el(doc, 'label', 'ac-fl', x[1] + ' '), i = el(doc, /^(bio|about|booking_note)$/.test(x[0]) ? 'textarea' : 'input', 'ac-in'); i.value = r[x[0]] == null ? '' : String(r[x[0]]); inputs[x[0]] = i; l.appendChild(i); f.appendChild(l);
    });
    var cat = null;
    if (kind === 'profiles') {
      var l = el(doc, 'label', 'ac-fl', 'Category '); cat = el(doc, 'select', 'ac-in');
      CATS.forEach(function (c) { var o = el(doc, 'option', '', c || '(none)'); o.value = c; cat.appendChild(o); });
      cat.value = CATS.indexOf(r.entity_category || '') >= 0 ? (r.entity_category || '') : ''; l.appendChild(cat); f.appendChild(l);
    }
    var s = el(doc, 'button', 'ac-btn', 'Save'); s.type = 'submit'; var c = el(doc, 'button', 'ac-btn', 'Cancel'); c.type = 'button';
    c.addEventListener('click', cancel); f.appendChild(s); f.appendChild(c);
    f.addEventListener('submit', function (ev) {
      ev.preventDefault(); var changed = {};
      fields.forEach(function (x) { var cur = r[x[0]] == null ? '' : String(r[x[0]]); if (inputs[x[0]].value !== cur) changed[x[0]] = inputs[x[0]].value; });
      if (cat && cat.value !== (r.entity_category || '')) changed.entity_category = cat.value || null;
      if (!Object.keys(changed).length) { cancel(); return; }
      save(changed);
    });
    return f;
  }
  function row(doc, kind, r, act, saveEdit) {
    var w = el(doc, 'div', 'ac-row'), top = el(doc, 'div', 'ac-top');
    top.appendChild(el(doc, 'strong', 'ac-title', (kind === 'venues' ? r.name : r.display_name) || r.slug));
    var cat = kind === 'venues' ? 'venue page' : (r.entity_category || String(r.account_type || '').replace(/^editorial_/, '') || 'no category');
    top.appendChild(el(doc, 'span', 'ac-kind', cat.replace(/_/g, ' ')));
    top.appendChild(el(doc, 'span', 'ac-state ' + (isHidden(kind, r) ? 'ac-hidden' : 'ac-live'), isHidden(kind, r) ? 'Hidden' : (r.status || '')));
    w.appendChild(top);
    var bits = [r.slug]; if (kind === 'venues' ? r.city : r.location) bits.push(kind === 'venues' ? r.city : r.location); if (r.tagline) bits.push(r.tagline);
    w.appendChild(el(doc, 'div', 'ac-meta', bits.join(' · ')));
    var bar = el(doc, 'div', 'ac-acts');
    if (SLUG_RE.test(String(r.slug || ''))) { var l = el(doc, 'a', 'ac-link', 'Open'); l.href = (kind === 'venues' ? '/venue?slug=' : '/profile?slug=') + encodeURIComponent(r.slug); l.target = '_blank'; l.rel = 'noopener noreferrer'; bar.appendChild(l); }
    actionsFor(kind, r).forEach(function (x) {
      var b = el(doc, 'button', 'ac-btn', x[1]); b.type = 'button';
      b.addEventListener('click', function () {
        if (x[0] === 'edit') { if (!w.querySelector('.ac-edit')) w.appendChild(editForm(doc, kind, r, function (ch) { saveEdit(r, ch); }, function () { var e = w.querySelector('.ac-edit'); if (e) w.removeChild(e); })); return; }
        act(r, x[0], x[2]);
      });
      bar.appendChild(b);
    });
    w.appendChild(bar);
    return w;
  }
  /* state = { kind: 'profiles'|'venues', filter, q }. Never rejects; resolves to a short status string for tests. */
  function mount(box, sb, doc, state, confirmFn) {
    doc = doc || (typeof document !== 'undefined' ? document : null); state = state || {};
    var kind = state.kind === 'venues' ? 'venues' : 'profiles';
    var tab = TABS.filter(function (t) { return t[0] === kind && t[1] === state.filter; })[0] || TABS.filter(function (t) { return t[0] === kind; })[0];
    var filter = tab[1], q = state.q ? String(state.q).slice(0, 80) : '';
    var ask = confirmFn || function (m) { return typeof confirm === 'function' ? confirm(m) : true; };
    function paint(nodes) { while (box.firstChild) box.removeChild(box.firstChild); nodes.forEach(function (n) { box.appendChild(n); }); }
    function again(extra) { return mount(box, sb, doc, Object.assign({ kind: kind, filter: filter, q: q }, extra || {}), confirmFn); }
    return call(sb, 'is_admin', {}).then(function (a) {
      if (a.error || a.data !== true) { paint([el(doc, 'p', 'ac-empty', 'KEEPITIL team only. Log in with a team account.')]); return 'not_admin'; }
      return call(sb, kind === 'venues' ? 'admin_list_venues' : 'admin_list_profiles', { p_filter: filter, p_q: q || null, p_limit: 50, p_offset: 0 }).then(function (res) {
        var d = res && res.data;
        if (res.error || !d || d.ok === false) {
          var missing = res.error && /admin_list_|PGRST202|does not exist|Could not find/i.test(String(res.error.message || res.error.code || ''));
          paint([el(doc, 'p', 'ac-empty', missing ? 'The Connect admin is not switched on yet (its database functions have not been applied).' : ((d && d.error) || 'Could not load. Please refresh.'))]);
          return missing ? 'not_applied' : 'error';
        }
        var counts = d.counts || {}, bar = el(doc, 'div', 'ac-tabs');
        TABS.forEach(function (t) {
          var n = t[0] === kind ? counts[t[1]] : null;
          var b = el(doc, 'button', 'ac-tab' + (t[0] === kind && t[1] === filter ? ' on' : ''), t[2] + (n != null ? ' ' + Number(n) : '')); b.type = 'button';
          b.addEventListener('click', function () { again({ kind: t[0], filter: t[1] }); }); bar.appendChild(b);
        });
        var form = el(doc, 'form', 'ac-search'), inp = el(doc, 'input', 'ac-q'); inp.type = 'search'; inp.placeholder = 'Search name, slug or city'; inp.value = q; form.appendChild(inp);
        form.addEventListener('submit', function (ev) { ev.preventDefault(); q = inp.value; again({ q: q }); });
        var msg = el(doc, 'p', 'ac-msg', ''); msg.setAttribute('role', 'status');
        function done(r) {
          var dd = r && r.data;
          if (r.error || !dd || dd.ok === false) { msg.textContent = 'Could not change it: ' + ((r.error && r.error.message) || (dd && dd.error) || 'unknown error'); return 'failed'; }
          return again({}).then(function () { return 'ok'; });
        }
        function act(r, action, needsConfirm) {
          if (!SLUG_RE.test(String(r.slug || ''))) return;
          if (needsConfirm && !ask('Hide this from the public site? You can show it again later.')) return;
          var status = action === 'hide' ? (kind === 'venues' ? 'draft' : 'hidden') : 'published';
          return call(sb, kind === 'venues' ? 'admin_set_venue_status' : 'admin_set_profile_status', { p_slug: r.slug, p_status: status, p_note: null }).then(done);
        }
        function saveEdit(r, changed) {
          return call(sb, kind === 'venues' ? 'admin_edit_venue' : 'admin_edit_profile', { p_slug: r.slug, p_fields: changed, p_note: null }).then(done);
        }
        var rows = Array.isArray(d.rows) ? d.rows : [];
        var list = rows.map(function (r) { return row(doc, kind, r || {}, act, saveEdit); });
        paint([bar, form, msg].concat(list.length ? list : [el(doc, 'p', 'ac-empty', 'Nothing here.')]));
        return list.length;
      });
    });
  }
  var api = { TABS: TABS, CATS: CATS, actionsFor: actionsFor, row: row, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilAdminConnect = api;
})(typeof window !== 'undefined' ? window : globalThis);
