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
  var K = (typeof module !== 'undefined' && module.exports) ? require('./kil-profile-kind.js') : root.KilProfileKind;
  var PAGE = 50, SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;

  function call(sb, name, args) {
    return new Promise(function (resolve) {
      try { Promise.resolve(sb.rpc(name, args)).then(function (r) { resolve(r || { error: { message: 'no answer' } }); }, function (e) { resolve({ error: e || { message: 'failed' } }); }); }
      catch (e) { resolve({ error: e }); }
    });
  }
  /* SAME-FIELD CAS: send the ORIGINAL values (as loaded by admin_get_*) of the fields being changed. FAIL CLOSED: if the checked call cannot be made (no such function / argument, schema cache), nothing is saved unchecked. */
  function expectedOf(full, changed) { var e = {}; Object.keys(changed).forEach(function (k) { e[k] = full[k] === undefined ? null : full[k]; }); return e; }
  function callCas(sb, name, args) {
    return call(sb, name, args).then(function (r) {
      if (r && r.error && /PGRST202|Could not find the function/i.test(String(r.error.message || r.error.code || ''))) return { error: { message: "Couldn't save safely, reload and try again" } };
      return r;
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
      var have = r.entity_category == null ? '' : String(r.entity_category);
      if (CATS.indexOf(have) < 0) { var odd = el(doc, 'option', '', have + ' (not on the list)'); odd.value = have; cat.appendChild(odd); }   /* an off-list stored value is kept unless changed on purpose */
      cat.value = have; l.appendChild(cat); f.appendChild(l);
      f.appendChild(el(doc, 'p', 'ac-hint', 'Artist shows publicly once they have an article.'));   /* the public Artist tab lists artist ARTICLES (free-article model), not bare profiles */
    }
    var s = el(doc, 'button', 'ac-btn', 'Save'); s.type = 'submit'; var c = el(doc, 'button', 'ac-btn', 'Cancel'); c.type = 'button';
    c.addEventListener('click', cancel); f.appendChild(s); f.appendChild(c);
    f.addEventListener('submit', function (ev) {
      ev.preventDefault(); var w = f.parentNode;
      if (f.getAttribute('aria-busy') === 'true' || (w && w.getAttribute && w.getAttribute('aria-busy') === 'true')) return;   /* a save, or a row action, is already running on this row */
      var changed = {};
      fields.forEach(function (x) { var cur = r[x[0]] == null ? '' : String(r[x[0]]); if (inputs[x[0]].value !== cur) changed[x[0]] = inputs[x[0]].value; });
      if (cat && cat.value !== (r.entity_category || '')) changed.entity_category = cat.value || null;
      if (!Object.keys(changed).length) { cancel(); return; }
      /* while the form saves, the row's own actions (cancel, publish, hide, reopen, status) are off: they can never race the pending edit; the row click guard ignores them too */
      var bar = w && w.querySelector ? w.querySelector('.ac-acts') : null;
      function lock(on) {
        [f, w].forEach(function (n) { if (n) { if (on) n.setAttribute('aria-busy', 'true'); else n.removeAttribute('aria-busy'); } });
        [].concat([].slice.call(f.querySelectorAll('button')), bar ? [].slice.call(bar.querySelectorAll('button')) : []).forEach(function (n) { n.disabled = on; });
      }
      lock(true);
      Promise.resolve(save(changed)).then(function () { lock(false); });
    });
    return f;
  }
  function row(doc, kind, r, act, saveEdit, loadFull) {
    var w = el(doc, 'div', 'ac-row'), top = el(doc, 'div', 'ac-top');
    top.appendChild(el(doc, 'strong', 'ac-title', (kind === 'venues' ? r.name : r.display_name) || r.slug));
    var cat = kind === 'venues' ? 'venue page' : (K.kind(r.account_type, r.entity_category) || 'no category');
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
        if (w.getAttribute('aria-busy') === 'true') return;                          /* one action per row at a time */
        var p;
        if (x[0] === 'edit') {
          if (w.querySelector('.ac-edit')) return;
          /* the list only carries short previews: load the FULL row, so the form shows (and compares against) the real text */
          p = loadFull(r).then(function (full) {
            if (!full) return;
            w.appendChild(editForm(doc, kind, full, function (ch) { return saveEdit(full, ch); }, function () { var e = w.querySelector('.ac-edit'); if (e) w.removeChild(e); }));
          });
        } else p = act(r, x[0], x[2]);
        if (!p || !p.then) return;
        w.setAttribute('aria-busy', 'true'); [].forEach.call(w.querySelectorAll('.ac-acts button, .ac-edit button'), function (n) { n.disabled = true; });   /* the row's form is off too while an action runs */
        p.then(function () { w.removeAttribute('aria-busy'); [].forEach.call(w.querySelectorAll('.ac-acts button, .ac-edit button'), function (n) { n.disabled = false; }); });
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
    var cursors = Array.isArray(state.cursors) && state.cursors.length ? state.cursors : [null], page = Math.min(Math.max(Number(state.page) || 0, 0), cursors.length - 1);
    var gen = box.__kilGen = (box.__kilGen || 0) + 1;                                /* only the LATEST mount into this box may paint */
    var ask = confirmFn || function (m) { return typeof confirm === 'function' ? confirm(m) : true; };
    function paint(nodes) { while (box.firstChild) box.removeChild(box.firstChild); nodes.forEach(function (n) { box.appendChild(n); }); }
    function again(extra) { return mount(box, sb, doc, Object.assign({ kind: kind, filter: filter, q: q, cursors: cursors, page: page }, extra || {}), confirmFn); }
    function live() { return box.__kilGen === gen; }
    return call(sb, 'is_admin', {}).then(function (a) {
      if (!live()) return 'stale';
      if (a.error || a.data !== true) { paint([el(doc, 'p', 'ac-empty', 'KEEPITIL team only. Log in with a team account.')]); return 'not_admin'; }
      var cur = cursors[page], args = { p_filter: filter, p_q: q || null, p_limit: PAGE };
      if (kind === 'venues') { args.p_before_created = cur ? cur.c : null; args.p_before_slug = cur ? cur.slug : null; } else { args.p_before_updated = cur ? cur.c : null; args.p_before_slug = cur ? cur.slug : null; }
      return call(sb, kind === 'venues' ? 'admin_list_venues' : 'admin_list_profiles', args).then(function (res) {
        if (!live()) return 'stale';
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
          b.addEventListener('click', function () { again({ kind: t[0], filter: t[1], cursors: [null], page: 0 }); }); bar.appendChild(b);
        });
        var form = el(doc, 'form', 'ac-search'), inp = el(doc, 'input', 'ac-q'); inp.type = 'search'; inp.placeholder = 'Search name, slug or city'; inp.value = q; form.appendChild(inp);
        form.addEventListener('submit', function (ev) { ev.preventDefault(); q = inp.value; again({ q: q, cursors: [null], page: 0 }); });
        var msg = el(doc, 'p', 'ac-msg', ''); msg.setAttribute('role', 'status');
        function done(r) {
          var dd = r && r.data;
          if (dd && dd.stale) {
            /* someone else changed one of the fields since this form was opened: nothing was written. Offer Reload (a fresh list; Edit then loads the current values). */
            msg.textContent = 'Not saved: ' + (Array.isArray(dd.fields) && dd.fields.length ? dd.fields.join(', ') + ' was' : 'it was') + ' changed by someone else since you opened it. ';
            var rl = el(doc, 'button', 'ac-btn ac-reload', 'Reload'); rl.type = 'button'; rl.addEventListener('click', function () { again({ notice: '' }); }); msg.appendChild(rl);
            return 'stale_edit';
          }
          if (r.error || !dd || dd.ok === false) { msg.textContent = 'Could not change it: ' + ((r.error && r.error.message) || (dd && dd.error) || 'unknown error'); return 'failed'; }
          if (!live()) return 'stale';
          return again({}).then(function () { return 'ok'; });
        }
        function act(r, action, needsConfirm) {
          if (!SLUG_RE.test(String(r.slug || ''))) return;
          if (needsConfirm && !ask('Hide this from the public site? You can show it again later.')) return;
          var status = action === 'hide' ? (kind === 'venues' ? 'draft' : 'hidden') : 'published';
          return call(sb, kind === 'venues' ? 'admin_set_venue_status' : 'admin_set_profile_status', { p_slug: r.slug, p_status: status, p_note: null }).then(done);
        }
        function loadFull(r) {
          return call(sb, kind === 'venues' ? 'admin_get_venue' : 'admin_get_profile', { p_slug: r.slug }).then(function (g) {
            var dd = g && g.data;
            if (g.error || !dd || dd.ok === false || !dd.row) { msg.textContent = 'Could not load it for editing: ' + ((g.error && g.error.message) || (dd && dd.error) || 'unknown error'); return null; }
            return dd.row;
          });
        }
        function saveEdit(r, changed) {
          return callCas(sb, kind === 'venues' ? 'admin_edit_venue' : 'admin_edit_profile', { p_slug: r.slug, p_fields: changed, p_note: null, p_expected: expectedOf(r, changed) }).then(done);
        }
        var rows = Array.isArray(d.rows) ? d.rows : [];
        var list = rows.map(function (r) { return row(doc, kind, r || {}, act, saveEdit, loadFull); });
        var total = counts[filter], from = page * PAGE + 1, pager = el(doc, 'div', 'ac-pager');
        pager.appendChild(el(doc, 'span', 'ac-pg', rows.length ? 'Showing ' + from + '-' + (from + rows.length - 1) + (total != null ? ' of ' + Number(total) : '') + ' · page ' + (page + 1) : ''));
        var newer = el(doc, 'button', 'ac-btn', 'Newer'); newer.type = 'button'; newer.disabled = page === 0; newer.addEventListener('click', function () { again({ page: page - 1 }); });
        var older = el(doc, 'button', 'ac-btn', 'Older'); older.type = 'button'; older.disabled = !d.has_more || !rows.length;
        older.addEventListener('click', function () { var last = rows[rows.length - 1]; again({ cursors: cursors.slice(0, page + 1).concat([{ c: kind === 'venues' ? last.created_at : last.updated_at, slug: last.slug }]), page: page + 1 }); });
        pager.appendChild(newer); pager.appendChild(older);
        paint([bar, form, msg].concat(list.length ? list : [el(doc, 'p', 'ac-empty', 'Nothing here.')], [pager]));
        return list.length;
      });
    });
  }
  var api = { TABS: TABS, CATS: CATS, actionsFor: actionsFor, row: row, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilAdminConnect = api;
})(typeof window !== 'undefined' ? window : globalThis);
