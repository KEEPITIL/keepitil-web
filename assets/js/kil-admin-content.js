/* KEEPITIL admin Events + Articles panels (Joe 2026-12-22: "Admins control all aspects of the website"). Events: find, edit a short set of fields, cancel / reopen. Articles: find, edit, publish / unpublish / archive.
   Admins only (is_admin true). NO delete anywhere. Talks only to the admin RPCs of docs/proposed/ADMIN_EVENTS_ARTICLES.DRAFT.sql. UNTIL THAT SQL IS APPLIED the RPCs do not exist: the panel says so and shows nothing.
   Everything from the server is set with textContent / input.value; nothing is parsed as HTML. A database refusal (e.g. "cannot be published without a cover image or video") is shown as text and nothing reloads. */
(function (root) {
  'use strict';
  var PAGE = 50, SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/, SAFE_LINK = /^(https:\/\/[^\s]+|\/[^\/\s][^\s]*)$/;
  var AGE = ['', 'all_ages', '18_plus', '21_plus'], CATS = ['', 'Music', 'Culture', 'Production', 'Tips', 'Events'];
  var KINDS = {
    events: {
      label: 'Events', list: 'admin_list_events', get: 'admin_get_event', edit: 'admin_edit_event', set: 'admin_set_event_status', cursorArgs: ['p_before_at', 'p_before_id'], search: 'Search title, venue, city or slug',
      tabs: [['all', 'All'], ['upcoming', 'Upcoming'], ['past', 'Past'], ['review', 'In review'], ['cancelled', 'Cancelled']],
      fields: [['title', 'Title'], ['tagline', 'Tagline'], ['description', 'Description', 'area'], ['venue', 'Venue'], ['city', 'City'], ['starts_at', 'Starts (e.g. 2026-12-31T20:00:00-08:00)'], ['ends_at', 'Ends (same format)'],
        ['cover_url', 'Cover image link'], ['genres', 'Genres'], ['online_url', 'Online link (https)'], ['age_policy', 'Age policy', 'select', AGE], ['show_on_explore', 'Show on Explore', 'check'], ['featured', 'Featured', 'check']]
    },
    articles: {
      label: 'Articles', list: 'admin_list_articles', get: 'admin_get_article', edit: 'admin_edit_article', set: 'admin_set_article_status', cursorArgs: ['p_before_at', 'p_before_id'], search: 'Search title, artist or slug',
      tabs: [['all', 'All'], ['published', 'Published'], ['draft', 'Drafts'], ['archived', 'Archived'], ['featured', 'Featured']],
      fields: [['title', 'Title'], ['artist_name', 'Artist'], ['category', 'Category', 'select', CATS], ['excerpt', 'Excerpt', 'area'], ['meta_desc', 'Short description'], ['image_url', 'Image link'], ['url', 'Link'],
        ['author', 'Author'], ['tags', 'Tags (one per line)', 'tags'], ['seo_title', 'SEO title'], ['seo_description', 'SEO description'], ['featured', 'Featured', 'check']]
    }
  };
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
  /* buttons per row as [action, label, confirm text or '']; never a delete */
  function actionsFor(kind, r) {
    var a = [['edit', 'Edit', '']];
    if (kind === 'events') {
      if (r.status === 'cancelled') a.push(['reopen', 'Reopen', '']);
      else if (/^(draft|review|published|sold_out)$/.test(r.status)) a.push(['cancel', 'Cancel event', 'Cancel this event? It leaves the public site. Tickets are NOT refunded automatically. You can reopen it later.']);
    } else {
      if (r.status !== 'published') a.push(['published', 'Publish', '']);
      if (r.status === 'published') a.push(['draft', 'Unpublish', 'Take this article off the public site? You can publish it again later.']);
      if (r.status !== 'archived') a.push(['archived', 'Archive', 'Archive this article? It leaves the public site. You can publish it again later.']);
    }
    return a;
  }
  function cur(v) { return v == null ? '' : (Array.isArray(v) ? v.join('\n') : String(v)); }
  function editForm(doc, kind, r, save, cancel) {
    var f = el(doc, 'form', 'ac-edit'), fields = KINDS[kind].fields, inputs = {};
    fields.forEach(function (x) {
      var l = el(doc, 'label', 'ac-fl', x[1] + ' '), i;
      if (x[2] === 'select') {
        i = el(doc, 'select', 'ac-in'); var have = r[x[0]] == null ? '' : String(r[x[0]]);
        x[3].forEach(function (c) { var o = el(doc, 'option', '', c || '(none)'); o.value = c; i.appendChild(o); });
        /* a stored value that is not on the list stays selected (and is kept) unless the admin picks something else: blank is only a clear when chosen */
        if (x[3].indexOf(have) < 0) { var odd = el(doc, 'option', '', have + ' (not on the list)'); odd.value = have; i.appendChild(odd); }
        i.value = have;
      }
      else if (x[2] === 'check') { i = el(doc, 'input', 'ac-in'); i.type = 'checkbox'; i.checked = r[x[0]] === true; }
      else { i = el(doc, x[2] === 'area' || x[2] === 'tags' ? 'textarea' : 'input', 'ac-in'); i.value = cur(r[x[0]]); }
      inputs[x[0]] = i; l.appendChild(i); f.appendChild(l);
    });
    var s = el(doc, 'button', 'ac-btn', 'Save'); s.type = 'submit'; var c = el(doc, 'button', 'ac-btn', 'Cancel'); c.type = 'button';
    c.addEventListener('click', cancel); f.appendChild(s); f.appendChild(c);
    f.addEventListener('submit', function (ev) {
      ev.preventDefault(); var w = f.parentNode;
      if (f.getAttribute('aria-busy') === 'true' || (w && w.getAttribute && w.getAttribute('aria-busy') === 'true')) return;   /* a save, or a row action, is already running on this row */
      var changed = {};
      fields.forEach(function (x) {
        var i = inputs[x[0]];
        if (x[2] === 'check') { if (i.checked !== (r[x[0]] === true)) changed[x[0]] = i.checked; }
        else if (x[2] === 'tags') {
          /* compare the RAW text to what was rendered BEFORE parsing: an untouched box never re-sends (so a tag holding a comma or odd spacing is not rewritten) */
          if (i.value !== cur(r.tags)) changed.tags = i.value.split('\n').map(function (t) { return t.trim(); }).filter(Boolean);
        } else if (i.value !== cur(r[x[0]])) changed[x[0]] = x[2] === 'select' || /(_url|^url|starts_at|ends_at|online_url)$/.test(x[0]) ? (i.value === '' ? null : i.value) : i.value;
      });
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
  function when(v) { var t = v ? new Date(v) : null; return t && !isNaN(t) ? t.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : ''; }
  function row(doc, kind, r, act, saveEdit, loadFull) {
    var w = el(doc, 'div', 'ac-row'), top = el(doc, 'div', 'ac-top');
    top.appendChild(el(doc, 'strong', 'ac-title', r.title || r.slug));
    top.appendChild(el(doc, 'span', 'ac-kind', kind === 'events' ? (r.source || 'event') : (r.category || 'article')));
    var off = kind === 'events' ? r.status === 'cancelled' : r.status !== 'published';
    top.appendChild(el(doc, 'span', 'ac-state ' + (off ? 'ac-hidden' : 'ac-live'), String(r.status || '').replace(/_/g, ' ')));
    w.appendChild(top);
    var bits = [r.slug];
    if (kind === 'events') { if (r.starts_at) bits.push(when(r.starts_at)); if (r.venue) bits.push(r.venue); if (r.city) bits.push(r.city); if (r.review_reason) bits.push('review: ' + r.review_reason); }
    else { if (r.artist_name) bits.push(r.artist_name); if (r.featured) bits.push('featured'); }
    w.appendChild(el(doc, 'div', 'ac-meta', bits.join(' · ')));
    var bar = el(doc, 'div', 'ac-acts');
    var href = kind === 'events' ? (SLUG_RE.test(String(r.slug || '')) ? '/v31/event.html?e=' + encodeURIComponent(r.slug) : null) : (r.url && SAFE_LINK.test(String(r.url)) ? String(r.url) : null);
    if (href) { var l = el(doc, 'a', 'ac-link', 'Open'); l.href = href; l.target = '_blank'; l.rel = 'noopener noreferrer'; bar.appendChild(l); }
    actionsFor(kind, r).forEach(function (x) {
      var b = el(doc, 'button', 'ac-btn', x[1]); b.type = 'button';
      b.addEventListener('click', function () {
        if (w.getAttribute('aria-busy') === 'true') return;                          /* one action per row at a time */
        var p;
        if (x[0] === 'edit') {
          if (w.querySelector('.ac-edit')) return;
          /* the list only carries a summary: load the FULL row, so the form shows (and compares against) the real text */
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
  /* state = { kind: 'events'|'articles', filter, q, cursors, page, notice }. Never rejects; resolves to a short status string for tests. */
  function mount(box, sb, doc, state, confirmFn) {
    doc = doc || (typeof document !== 'undefined' ? document : null); state = state || {};
    var kind = state.kind === 'articles' ? 'articles' : 'events', K = KINDS[kind];
    var filter = K.tabs.some(function (t) { return t[0] === state.filter; }) ? state.filter : K.tabs[0][0], q = state.q ? String(state.q).slice(0, 80) : '';
    var cursors = Array.isArray(state.cursors) && state.cursors.length ? state.cursors : [null], page = Math.min(Math.max(Number(state.page) || 0, 0), cursors.length - 1);
    var gen = box.__kilGen = (box.__kilGen || 0) + 1;                                /* only the LATEST mount into this box may paint */
    var ask = confirmFn || function (m) { return typeof confirm === 'function' ? confirm(m) : true; };
    function paint(nodes) { while (box.firstChild) box.removeChild(box.firstChild); nodes.forEach(function (n) { box.appendChild(n); }); }
    function again(extra) { return mount(box, sb, doc, Object.assign({ kind: kind, filter: filter, q: q, cursors: cursors, page: page }, extra || {}), confirmFn); }
    function live() { return box.__kilGen === gen; }
    return call(sb, 'is_admin', {}).then(function (a) {
      if (!live()) return 'stale';
      if (a.error || a.data !== true) { paint([el(doc, 'p', 'ac-empty', 'KEEPITIL team only. Log in with a team account.')]); return 'not_admin'; }
      var c = cursors[page], args = { p_filter: filter, p_q: q || null, p_limit: PAGE };
      args[K.cursorArgs[0]] = c ? c.at : null; args[K.cursorArgs[1]] = c ? c.id : null;
      return call(sb, K.list, args).then(function (res) {
        if (!live()) return 'stale';
        var d = res && res.data;
        if (res.error || !d || d.ok === false) {
          var missing = res.error && /admin_list_|PGRST202|does not exist|Could not find/i.test(String(res.error.message || res.error.code || ''));
          paint([el(doc, 'p', 'ac-empty', missing ? 'The ' + K.label + ' admin is not switched on yet (its database functions have not been applied).' : ((d && d.error) || 'Could not load. Please refresh.'))]);
          return missing ? 'not_applied' : 'error';
        }
        var counts = d.counts || {}, bar = el(doc, 'div', 'ac-tabs');
        K.tabs.forEach(function (t) {
          var n = counts[t[0]];
          var b = el(doc, 'button', 'ac-tab' + (t[0] === filter ? ' on' : ''), t[1] + (n != null ? ' ' + Number(n) : '')); b.type = 'button';
          b.addEventListener('click', function () { again({ filter: t[0], cursors: [null], page: 0, notice: '' }); }); bar.appendChild(b);
        });
        var form = el(doc, 'form', 'ac-search'), inp = el(doc, 'input', 'ac-q'); inp.type = 'search'; inp.placeholder = K.search; inp.value = q; form.appendChild(inp);
        form.addEventListener('submit', function (ev) { ev.preventDefault(); q = inp.value; again({ q: q, cursors: [null], page: 0, notice: '' }); });
        var msg = el(doc, 'p', 'ac-msg', state.notice || ''); msg.setAttribute('role', 'status');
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
          /* the database may have moved an event to review (date in the past, no venue, ...): say so, with its reason */
          var note = dd.demoted ? 'Saved, but it is now "' + String(dd.status || 'review') + '"' + (dd.review_reason ? ': ' + dd.review_reason : '') + '.' : 'Saved.';
          return again({ notice: note }).then(function () { return 'ok'; });
        }
        function act(r, action, confirmText) {
          if (!SLUG_RE.test(String(r.slug || ''))) return;
          if (confirmText && !ask(confirmText)) return;
          var args = kind === 'events' ? { p_slug: r.slug, p_action: action, p_to: null, p_note: null } : { p_slug: r.slug, p_status: action, p_note: null };
          return call(sb, K.set, args).then(done);
        }
        function loadFull(r) {
          return call(sb, K.get, { p_slug: r.slug }).then(function (g) {
            var dd = g && g.data;
            if (g.error || !dd || dd.ok === false || !dd.row) { msg.textContent = 'Could not load it for editing: ' + ((g.error && g.error.message) || (dd && dd.error) || 'unknown error'); return null; }
            return dd.row;
          });
        }
        function saveEdit(r, changed) { return callCas(sb, K.edit, { p_slug: r.slug, p_fields: changed, p_note: null, p_expected: expectedOf(r, changed) }).then(done); }
        var rows = Array.isArray(d.rows) ? d.rows : [];
        var list = rows.map(function (r) { return row(doc, kind, r || {}, act, saveEdit, loadFull); });
        var total = counts[filter], from = page * PAGE + 1, pager = el(doc, 'div', 'ac-pager');
        pager.appendChild(el(doc, 'span', 'ac-pg', rows.length ? 'Showing ' + from + '-' + (from + rows.length - 1) + (total != null ? ' of ' + Number(total) : '') + ' · page ' + (page + 1) : ''));
        var newer = el(doc, 'button', 'ac-btn', 'Newer'); newer.type = 'button'; newer.disabled = page === 0; newer.addEventListener('click', function () { again({ page: page - 1, notice: '' }); });
        var older = el(doc, 'button', 'ac-btn', 'Older'); older.type = 'button'; older.disabled = !d.has_more || !rows.length;
        older.addEventListener('click', function () { var last = rows[rows.length - 1]; again({ cursors: cursors.slice(0, page + 1).concat([{ at: last.sort_at, id: last.id }]), page: page + 1, notice: '' }); });
        pager.appendChild(newer); pager.appendChild(older);
        paint([bar, form, msg].concat(list.length ? list : [el(doc, 'p', 'ac-empty', 'Nothing here.')], [pager]));
        return list.length;
      });
    });
  }
  var api = { KINDS: KINDS, actionsFor: actionsFor, row: row, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilAdminContent = api;
})(typeof window !== 'undefined' ? window : globalThis);
