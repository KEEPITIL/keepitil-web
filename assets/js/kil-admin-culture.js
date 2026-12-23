/* KEEPITIL admin Culture panel (Joe 2026-12-22: "Admins control all aspects of the website"). Videos and Shorts: see them all, approve / unapprove, hide / unhide,
   restore from the saved pre-state, review player flags, read the audit trail. Admins only (is_admin true). NO hard delete anywhere: "hide" keeps the row.
   Reads and writes the admin-only RPCs admin_list_videos / admin_set_video_state / admin_restore_video / admin_dismiss_video_flag / admin_video_audit_list
   (DRAFT SQL docs/proposed/ADMIN_CULTURE_videos.DRAFT.sql). UNTIL THAT SQL IS APPLIED the RPCs do not exist: the panel says so and shows nothing.
   Everything from the server is set with textContent; nothing is parsed as HTML. */
(function (root) {
  'use strict';
  var FILTERS = [['all', 'All'], ['videos', 'Videos'], ['shorts', 'Shorts'], ['review', 'In review'], ['hidden', 'Hidden'], ['flagged', 'Player-flagged']];
  var PAGE = 50, ID_RE = /^[0-9a-f-]{36}$/i, YT_RE = /^[A-Za-z0-9_-]{11}$/;

  function call(sb, name, args) {
    return new Promise(function (resolve) {
      try { Promise.resolve(sb.rpc(name, args)).then(function (r) { resolve(r || { error: { message: 'no answer' } }); }, function (e) { resolve({ error: e || { message: 'failed' } }); }); }
      catch (e) { resolve({ error: e }); }
    });
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function when(iso) {
    try { return iso ? new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; }
    catch (e) { return String(iso || ''); }
  }
  function stateLabel(v) {
    if (v.embed_status === 'active') return v.review_status === 'approved' ? 'Live' : (v.review_status === 'review' ? 'In review' : 'Rejected');
    return 'Hidden (' + String(v.embed_status || '').replace(/_/g, ' ') + ')';
  }
  /* the buttons a row offers, as [action, label, needsConfirm]. Never a delete. */
  function actionsFor(v) {
    var a = [];
    if (v.embed_status === 'active') a.push(['hide', 'Hide', true]); else a.push(['unhide', 'Unhide', false]);
    if (v.review_status === 'approved') a.push(['unapprove', 'Send to review', false]); else a.push(['approve', 'Approve', false]);
    if (v.has_prestate) a.push(['restore', 'Restore saved state', true]);
    if (Number(v.flag_reports) > 0) a.push(['dismiss_flag', 'Dismiss flag', false]);
    return a;
  }
  function row(doc, v, act) {
    var r = el(doc, 'div', 'ac-row');
    var top = el(doc, 'div', 'ac-top');
    top.appendChild(el(doc, 'strong', 'ac-title', v.title || '(untitled)'));
    top.appendChild(el(doc, 'span', 'ac-kind', v.is_short ? 'Short' : 'Video'));
    top.appendChild(el(doc, 'span', 'ac-state ac-' + stateLabel(v).split(' ')[0].toLowerCase(), stateLabel(v)));
    r.appendChild(top);
    var bits = [];
    if (v.creator_name) bits.push(v.creator_name);
    if (v.published_at) bits.push('published ' + when(v.published_at));
    if (v.hidden_reason) bits.push('hidden: ' + v.hidden_reason);
    if (Number(v.flag_reports) > 0) bits.push('player flagged ' + Number(v.flag_reports) + 'x' + (v.flag_code ? ' (code ' + Number(v.flag_code) + ')' : '') + (v.last_flagged_at ? ', last ' + when(v.last_flagged_at) : ''));
    r.appendChild(el(doc, 'div', 'ac-meta', bits.join(' · ')));
    var bar = el(doc, 'div', 'ac-acts');
    if (YT_RE.test(String(v.external_id || ''))) {
      var l = el(doc, 'a', 'ac-link', 'Open on YouTube'); l.href = 'https://www.youtube.com/watch?v=' + v.external_id; l.target = '_blank'; l.rel = 'noopener noreferrer'; bar.appendChild(l);
    }
    actionsFor(v).forEach(function (x) {
      var b = el(doc, 'button', 'ac-btn', x[1]); b.type = 'button';
      b.addEventListener('click', function () {
        if (r.getAttribute('aria-busy') === 'true') return;                       /* one action per row at a time */
        var p = act(v, x[0], x[2]); if (!p || !p.then) return;
        r.setAttribute('aria-busy', 'true'); [].forEach.call(bar.querySelectorAll('button'), function (n) { n.disabled = true; });
        p.then(function () { r.removeAttribute('aria-busy'); [].forEach.call(bar.querySelectorAll('button'), function (n) { n.disabled = false; }); });
      });
      bar.appendChild(b);
    });
    r.appendChild(bar);
    return r;
  }
  function auditRow(doc, a) {
    var s = when(a.at) + ' · ' + String(a.action || '') + (a.external_id ? ' · ' + a.external_id : '') + (a.note ? ' · ' + a.note : '');
    return el(doc, 'div', 'ac-aud', s);
  }
  /* mounts the panel into box. state = { filter, q, audit }. Never rejects; resolves to a short status string for tests. confirmFn(msg) defaults to window.confirm. */
  function mount(box, sb, doc, state, confirmFn) {
    doc = doc || (typeof document !== 'undefined' ? document : null);
    state = state || {};
    var filter = FILTERS.some(function (f) { return f[0] === state.filter; }) ? state.filter : 'all';
    var q = state.q ? String(state.q).slice(0, 80) : '';
    var cursors = Array.isArray(state.cursors) && state.cursors.length ? state.cursors : [null], page = Math.min(Math.max(Number(state.page) || 0, 0), cursors.length - 1);
    var gen = box.__kilGen = (box.__kilGen || 0) + 1;                            /* only the LATEST mount into this box may paint */
    var ask = confirmFn || function (m) { return typeof confirm === 'function' ? confirm(m) : true; };
    function paint(nodes) { while (box.firstChild) box.removeChild(box.firstChild); nodes.forEach(function (n) { box.appendChild(n); }); }
    function again(extra) { return mount(box, sb, doc, Object.assign({ filter: filter, q: q, cursors: cursors, page: page }, extra || {}), confirmFn); }
    function live() { return box.__kilGen === gen; }
    return call(sb, 'is_admin', {}).then(function (a) {
      if (!live()) return 'stale';
      if (a.error || a.data !== true) { paint([el(doc, 'p', 'ac-empty', 'KEEPITIL team only. Log in with a team account.')]); return 'not_admin'; }
      var req = state.audit ? call(sb, 'admin_video_audit_list', { p_limit: 50 }) : call(sb, 'admin_list_videos', { p_filter: filter, p_q: q || null, p_limit: PAGE, p_before_created: cursors[page] ? cursors[page].c : null, p_before_id: cursors[page] ? cursors[page].id : null });
      return req.then(function (res) {
        if (!live()) return 'stale';
        var d = res && res.data;
        if (res.error || !d || d.ok === false) {
          var missing = res.error && /admin_list_videos|admin_video_audit_list|PGRST202|does not exist|Could not find/i.test(String(res.error.message || res.error.code || ''));
          paint([el(doc, 'p', 'ac-empty', missing ? 'The Culture admin is not switched on yet (its database functions have not been applied).' : ((d && d.error) || 'Could not load. Please refresh.'))]);
          return missing ? 'not_applied' : 'error';
        }
        var bar = el(doc, 'div', 'ac-tabs');
        var counts = d.counts || {};
        FILTERS.forEach(function (f) {
          var b = el(doc, 'button', 'ac-tab' + (!state.audit && f[0] === filter ? ' on' : ''), f[1] + (counts[f[0]] != null ? ' ' + Number(counts[f[0]]) : '')); b.type = 'button';
          b.addEventListener('click', function () { again({ filter: f[0], audit: false, cursors: [null], page: 0 }); }); bar.appendChild(b);
        });
        var au = el(doc, 'button', 'ac-tab' + (state.audit ? ' on' : ''), 'Audit trail'); au.type = 'button';
        au.addEventListener('click', function () { again({ audit: true, cursors: [null], page: 0 }); }); bar.appendChild(au);
        if (state.audit) {
          var arows = Array.isArray(d.rows) ? d.rows : [];
          paint([bar].concat(arows.length ? arows.map(function (a) { return auditRow(doc, a || {}); }) : [el(doc, 'p', 'ac-empty', 'No admin changes yet.')]));
          return arows.length;
        }
        var form = el(doc, 'form', 'ac-search'); var inp = el(doc, 'input', 'ac-q'); inp.type = 'search'; inp.placeholder = 'Search title or channel'; inp.value = q; form.appendChild(inp);
        form.addEventListener('submit', function (ev) { ev.preventDefault(); q = inp.value; again({ q: q, cursors: [null], page: 0 }); });
        var msg = el(doc, 'p', 'ac-msg', ''); msg.setAttribute('role', 'status');
        function act(v, action, needsConfirm) {
          if (!ID_RE.test(String(v.id || ''))) return;
          if (needsConfirm && !ask(action === 'hide' ? 'Hide this from the public Culture page? You can unhide or restore it later.' : 'Restore the saved state of this video?')) return;
          var p = action === 'restore' ? call(sb, 'admin_restore_video', { p_id: v.id, p_note: null })
            : action === 'dismiss_flag' ? call(sb, 'admin_dismiss_video_flag', { p_external_id: v.external_id, p_note: null })
            : call(sb, 'admin_set_video_state', { p_id: v.id, p_action: action, p_note: null });
          return p.then(function (r) {
            var dd = r && r.data;
            if (r.error || !dd || dd.ok === false) { msg.textContent = 'Could not change it: ' + ((r.error && r.error.message) || (dd && dd.error) || 'unknown error'); return 'failed'; }
            if (!live()) return 'stale';
            return again({}).then(function () { return 'ok'; });
          });
        }
        var rows = Array.isArray(d.rows) ? d.rows : [];
        var list = rows.map(function (v) { return row(doc, v || {}, act); });
        var total = counts[filter], from = page * PAGE + 1;
        var pager = el(doc, 'div', 'ac-pager');
        pager.appendChild(el(doc, 'span', 'ac-pg', rows.length ? 'Showing ' + from + '-' + (from + rows.length - 1) + (total != null ? ' of ' + Number(total) : '') + ' · page ' + (page + 1) : ''));
        var newer = el(doc, 'button', 'ac-btn', 'Newer'); newer.type = 'button'; newer.disabled = page === 0;
        newer.addEventListener('click', function () { again({ page: page - 1 }); });
        var older = el(doc, 'button', 'ac-btn', 'Older'); older.type = 'button'; older.disabled = !d.has_more || !rows.length;
        older.addEventListener('click', function () { var last = rows[rows.length - 1]; again({ cursors: cursors.slice(0, page + 1).concat([{ c: last.created_at, id: last.id }]), page: page + 1 }); });
        pager.appendChild(newer); pager.appendChild(older);
        paint([bar, form, msg].concat(list.length ? list : [el(doc, 'p', 'ac-empty', 'Nothing here.')], [pager]));
        return list.length;
      });
    });
  }

  var api = { FILTERS: FILTERS, stateLabel: stateLabel, actionsFor: actionsFor, row: row, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilAdminCulture = api;
})(typeof window !== 'undefined' ? window : globalThis);
