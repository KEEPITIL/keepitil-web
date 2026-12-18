/* KEEPITIL admin Signups page (Joe 2026-12-18; KEEPITIL-SIGNUP-AUTOFILL-SPEC-2026-12-17). Lists new KEEPITIL accounts and the furthest step each reached:
   signed_up -> confirmed -> profile -> event -> in_review -> published -> paid. Read from the admin-only RPC kil_admin_signups (DRAFT SQL 20261218100000).
   UNTIL THAT SQL IS APPLIED the RPC does not exist: the page says so and shows nothing. Admins only (is_admin true). No email is sent from here.
   Everything from the server is set with textContent; nothing is parsed as HTML. */
(function (root) {
  'use strict';
  var STAGES = [
    ['signed_up', 'Signed up', 'Email not confirmed yet'],
    ['confirmed', 'Confirmed', 'Email confirmed, no profile yet'],
    ['profile', 'Profile', 'Has a profile, no event yet'],
    ['event', 'Event', 'Has an event, none published'],
    ['in_review', 'In review', 'A published event waits for KEEPITIL review'],
    ['published', 'Published', 'A published event is listed'],
    ['paid', 'Paid', 'Paid plan or plan changed']
  ];
  var STAGE_NAME = {}; STAGES.forEach(function (s) { STAGE_NAME[s[0]] = s[1]; });
  var SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,200}$/;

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
  function stageLabel(s) { return STAGE_NAME[s] || String(s || ''); }
  /* one line per account: who, how far, and the dates that matter. Missing facts are omitted, never invented. */
  function summary(x) {
    var bits = [];
    bits.push('Signed up ' + when(x.signed_up_at));
    if (x.email_confirmed_at) bits.push('confirmed ' + when(x.email_confirmed_at)); else bits.push('email not confirmed');
    if (x.last_sign_in_at) bits.push('last in ' + when(x.last_sign_in_at));
    return bits.join(' · ');
  }
  function detail(x) {
    var bits = [];
    if (x.signup_source) bits.push('via ' + x.signup_source);
    if (x.profile_slug) bits.push('profile ' + x.profile_slug + (x.account_type ? ' (' + String(x.account_type).replace(/_/g, ' ') + ')' : ''));
    var n = Number(x.events_total) || 0;
    if (n) bits.push(n + (n === 1 ? ' event' : ' events') + ', ' + (Number(x.events_published) || 0) + ' published' + (Number(x.events_in_review) ? ', ' + Number(x.events_in_review) + ' in review' : ''));
    if (x.first_event_at) bits.push('first event added ' + when(x.first_event_at));
    var plan = 'plan ' + (x.plan_tier || 'free');
    if (x.plan_paid_until) plan += ' until ' + when(x.plan_paid_until);
    if (x.plan_changed_at) plan += ' (changed ' + when(x.plan_changed_at) + (x.plan_item ? ', ' + x.plan_item : '') + ')';
    bits.push(plan);
    return bits.join(' · ');
  }
  function row(doc, x) {
    var r = el(doc, 'div', 'su-row');
    var top = el(doc, 'div', 'su-top');
    var who = el(doc, 'div', 'su-who');
    who.appendChild(el(doc, 'strong', 'su-email', x.email || '(no email)'));
    var name = [x.display_name, x.handle ? '@' + x.handle : ''].filter(Boolean).join(' ');
    if (name) who.appendChild(el(doc, 'span', 'su-name', name));
    top.appendChild(who);
    top.appendChild(el(doc, 'span', 'su-stage su-' + String(x.stage || '').replace(/[^a-z_]/g, ''), stageLabel(x.stage)));
    r.appendChild(top);
    r.appendChild(el(doc, 'div', 'su-meta', summary(x)));
    r.appendChild(el(doc, 'div', 'su-meta', detail(x)));
    if (x.profile_slug && SLUG_RE.test(String(x.profile_slug))) {
      var a = el(doc, 'a', 'su-link', 'Open profile'); a.href = '/profile?u=' + encodeURIComponent(x.profile_slug); a.target = '_blank'; a.rel = 'noopener noreferrer'; r.appendChild(a);
    }
    return r;
  }
  /* mounts the page into box. state = { days, stage }. Never rejects; resolves to a short status string for tests. */
  function mount(box, sb, doc, state) {
    doc = doc || (typeof document !== 'undefined' ? document : null);
    state = state || {};
    var days = [7, 30, 90, 365].indexOf(Number(state.days)) >= 0 ? Number(state.days) : 30;
    var stage = state.stage && STAGE_NAME[state.stage] ? state.stage : null;
    function paint(nodes) { while (box.firstChild) box.removeChild(box.firstChild); nodes.forEach(function (n) { box.appendChild(n); }); }
    function again(s) { return mount(box, sb, doc, s); }
    return call(sb, 'is_admin', {}).then(function (a) {
      if (a.error || a.data !== true) { paint([el(doc, 'p', 'su-empty', 'KEEPITIL team only. Log in with a team account.')]); return 'not_admin'; }
      return call(sb, 'kil_admin_signups', { p_days: days, p_stage: stage, p_limit: 200 }).then(function (q) {
        var d = q && q.data;
        if (q.error || !d || d.error) {
          var missing = q.error && /kil_admin_signups|PGRST202|does not exist|Could not find/i.test(String(q.error.message || q.error.code || ''));
          paint([el(doc, 'p', 'su-empty', missing ? 'The Signups list is not switched on yet (its database function has not been applied).' : ((d && d.message) || 'Could not load signups. Please refresh.'))]);
          return missing ? 'not_applied' : 'error';
        }
        var counts = d.counts || {}, total = 0;
        STAGES.forEach(function (s) { total += Number(counts[s[0]]) || 0; });
        var bar = el(doc, 'div', 'su-tabs');
        var range = el(doc, 'div', 'su-tabs su-range');
        [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, 'Year']].forEach(function (p) {
          var b = el(doc, 'button', 'su-tab' + (p[0] === days ? ' on' : ''), p[1]); b.type = 'button';
          b.addEventListener('click', function () { again({ days: p[0], stage: stage }); }); range.appendChild(b);
        });
        var all = el(doc, 'button', 'su-tab' + (stage ? '' : ' on'), 'All ' + total); all.type = 'button';
        all.addEventListener('click', function () { again({ days: days, stage: null }); }); bar.appendChild(all);
        STAGES.forEach(function (s) {
          var b = el(doc, 'button', 'su-tab' + (stage === s[0] ? ' on' : ''), s[1] + ' ' + (Number(counts[s[0]]) || 0)); b.type = 'button'; b.title = s[2];
          b.addEventListener('click', function () { again({ days: days, stage: s[0] }); }); bar.appendChild(b);
        });
        var rows = Array.isArray(d.rows) ? d.rows : [];
        var list = rows.map(function (x) { return row(doc, x || {}); });
        paint([range, bar].concat(list.length ? list : [el(doc, 'p', 'su-empty', 'No signups in this range.')]));
        return list.length;
      });
    });
  }

  var api = { STAGES: STAGES, stageLabel: stageLabel, summary: summary, detail: detail, row: row, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilAdminSignups = api;
})(typeof window !== 'undefined' ? window : globalThis);
