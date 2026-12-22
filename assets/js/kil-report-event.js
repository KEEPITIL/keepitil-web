/* REPORT AN EVENT (Joe's KEEPITIL Website Finish Plan 2026-12-05, attendee side: "report-event button").
   EVENT PAGE: a "Report this event" button under Share opens a short form (reason + details). A signed-in member's report goes to
   public.kil_report_event (DRAFT SQL 20261205200000_event_reports). UNTIL THAT SQL IS APPLIED, or when the visitor is signed out, the form ends in an
   email to info@keepitil.com with the event, the reason and the details filled in, so reporting works from day one and nothing is lost.
   TEAM PAGE (/event-reports): KEEPITIL admins read open reports and mark them actioned or dismissed.
   Everything from the server or the visitor is set with textContent. */
(function (root) {
  'use strict';
  var INBOX = 'info@keepitil.com';
  var REASONS = [
    ['fake_or_scam', 'Fake event or scam'],
    ['wrong_details', 'Wrong date, place or price'],
    ['offensive', 'Hateful, violent or offensive'],
    ['prohibited', 'Illegal or prohibited'],
    ['other', 'Something else']
  ];
  var MAX = 1000;

  function el(doc, tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function label(k) { for (var i = 0; i < REASONS.length; i++) if (REASONS[i][0] === k) return REASONS[i][1]; return k || ''; }
  function eventUrl(ev) { return 'https://keepitil.com/event?e=' + encodeURIComponent((ev && ev.slug) || ''); }
  /* the email fallback: subject and body carry everything the team needs */
  function mailto(ev, reason, detail) {
    var subj = 'Report event: ' + ((ev && ev.title) || (ev && ev.slug) || 'event');
    var body = 'Event: ' + ((ev && ev.title) || '') + '\n' + eventUrl(ev) + '\n\nReason: ' + label(reason) + '\n\n' + (detail || '');
    return 'mailto:' + INBOX + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body);
  }
  /* send(): 'sent' | {error, message} (the server refused, show its sentence) | 'fallback' (signed out, SQL not applied, or the network failed) */
  function send(sb, slug, reason, detail) {
    return new Promise(function (resolve) {
      try {
        if (!sb || !sb.auth || !sb.rpc) return resolve('fallback');
        Promise.resolve(sb.auth.getSession()).then(function (r) {
          var s = r && r.data ? r.data.session : null;
          if (!s) return resolve('fallback');
          Promise.resolve(sb.rpc('kil_report_event', { p_slug: slug, p_reason: reason, p_detail: detail || null })).then(function (x) {
            if (!x || x.error) return resolve('fallback');               // PGRST202 before the SQL, or any transport error
            var d = x.data;
            if (d && d.ok === true) return resolve('sent');
            if (d && d.error && d.error !== 'not_authenticated') return resolve({ error: String(d.error), message: String(d.message || 'Could not send the report.') });
            resolve('fallback');
          }, function () { resolve('fallback'); });
        }, function () { resolve('fallback'); });
      } catch (e) { resolve('fallback'); }
    });
  }

  /* mount(host, {ev, sb}): appends the button + form to host (the event page's Share section). Returns the wrapper. */
  function mount(host, opts) {
    opts = opts || {};
    var ev = opts.ev || {}, sb = opts.sb, doc = host && host.ownerDocument;
    if (!host || !doc || !ev.slug || host.querySelector('.ev-report')) return null;
    var wrap = el(doc, 'div', 'ev-report');
    var btn = el(doc, 'button', 'ev-report-btn', '⚑ Report this event'); btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    var form = el(doc, 'form', 'ev-report-form'); form.hidden = true; form.noValidate = true;
    var fid = 'evr-' + String(ev.slug).replace(/[^a-z0-9-]/g, '');
    form.id = fid; btn.setAttribute('aria-controls', fid);
    var fs = el(doc, 'fieldset', ''); fs.appendChild(el(doc, 'legend', '', 'What is wrong with this event?'));
    REASONS.forEach(function (r, i) {
      var l = el(doc, 'label', 'ev-report-reason'); var inp = doc.createElement('input');
      inp.type = 'radio'; inp.name = fid + '-reason'; inp.value = r[0]; if (i === 0) inp.required = true;
      l.appendChild(inp); l.appendChild(doc.createTextNode(' ' + r[1])); fs.appendChild(l);
    });
    form.appendChild(fs);
    var dl = el(doc, 'label', 'ev-report-dl', 'Details (optional, required for "Something else")');
    var ta = doc.createElement('textarea'); ta.maxLength = MAX; ta.rows = 3; ta.className = 'ev-report-detail';
    dl.appendChild(ta); form.appendChild(dl);
    var acts = el(doc, 'div', 'ev-report-acts');
    var go = el(doc, 'button', 'ev-report-send', 'Send report'); go.type = 'submit';
    var no = el(doc, 'button', 'ev-report-cancel', 'Cancel'); no.type = 'button';
    acts.appendChild(go); acts.appendChild(no); form.appendChild(acts);
    var msg = el(doc, 'p', 'ev-report-msg'); msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');
    form.appendChild(msg);

    function open(on) { form.hidden = !on; btn.setAttribute('aria-expanded', on ? 'true' : 'false'); if (!on) msg.textContent = ''; }
    btn.addEventListener('click', function () { open(form.hidden); });
    no.addEventListener('click', function () { open(false); btn.focus(); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var pick = form.querySelector('input[type=radio]:checked'), reason = pick ? pick.value : '', detail = (ta.value || '').trim();
      while (msg.firstChild) msg.removeChild(msg.firstChild);
      if (!reason) { msg.textContent = 'Choose a reason.'; return; }
      if (reason === 'other' && !detail) { msg.textContent = 'Tell us what is wrong.'; ta.focus(); return; }
      go.disabled = true; msg.textContent = 'Sending…';
      return send(sb, ev.slug, reason, detail).then(function (r) {
        go.disabled = false;
        while (msg.firstChild) msg.removeChild(msg.firstChild);
        if (r === 'sent') { msg.textContent = 'Thanks. KEEPITIL will review this event.'; fs.disabled = true; ta.disabled = true; go.hidden = true; no.textContent = 'Close'; return r; }
        if (r && r.error) { msg.textContent = r.message; return r; }
        msg.appendChild(doc.createTextNode('Send it to the KEEPITIL team by email: '));
        var a = el(doc, 'a', 'ev-report-mail', 'Email ' + INBOX); a.href = mailto(ev, reason, detail);
        msg.appendChild(a); msg.appendChild(doc.createTextNode('. Your report is filled in.'));
        return r;
      });
    });
    wrap.appendChild(btn); wrap.appendChild(form);
    host.appendChild(wrap);
    return wrap;
  }

  /* TEAM PAGE: open / actioned / dismissed reports, admins only */
  function call(sb, fn, args) {
    try { return Promise.resolve(sb.rpc(fn, args)).then(function (r) { return r || { error: { message: 'no answer' } }; }, function (e) { return { error: e || {} }; }); }
    catch (e) { return Promise.resolve({ error: e }); }
  }
  function mountQueue(box, sb, doc, status) {
    doc = doc || (typeof document !== 'undefined' ? document : null);
    status = status || 'open';
    function paint(nodes) { while (box.firstChild) box.removeChild(box.firstChild); nodes.forEach(function (n) { box.appendChild(n); }); }
    return call(sb, 'is_admin', {}).then(function (a) {
      if (a.error || a.data !== true) { paint([el(doc, 'p', 'er-empty', 'KEEPITIL team only. Log in with a team account.')]); return 'not_admin'; }
      return call(sb, 'kil_admin_event_reports', { p_status: status }).then(function (q) {
        var tabs = el(doc, 'div', 'er-tabs');
        [['open', 'Open'], ['actioned', 'Actioned'], ['dismissed', 'Dismissed']].forEach(function (t) {
          var b = el(doc, 'button', 'er-tab' + (t[0] === status ? ' on' : ''), t[1]); b.type = 'button'; b.setAttribute('aria-pressed', t[0] === status ? 'true' : 'false');
          b.addEventListener('click', function () { mountQueue(box, sb, doc, t[0]); });
          tabs.appendChild(b);
        });
        var live = el(doc, 'p', 'er-msg'); live.setAttribute('role', 'status');
        if (q.error) { paint([tabs, live, el(doc, 'p', 'er-empty', 'Event reports are not switched on yet (DRAFT SQL 20261205200000 is not applied). Reports arrive at ' + INBOX + ' until then.')]); return 'not_ready'; }
        var d = q.data;
        if (!Array.isArray(d)) { paint([tabs, live, el(doc, 'p', 'er-empty', (d && d.message) || 'Could not load reports.')]); return 'error'; }
        var reload = function () { mountQueue(box, sb, doc, status); };
        var rows = d.map(function (x) {
          x = x || {};
          var r = el(doc, 'div', 'er-row');
          var top = el(doc, 'div', 'er-top');
          var t = el(doc, 'a', 'er-title', x.title || x.slug || 'Event'); t.href = '/event?e=' + encodeURIComponent(x.slug || ''); t.target = '_blank'; t.rel = 'noopener noreferrer';
          top.appendChild(t); top.appendChild(el(doc, 'span', 'er-count', (x.reports_for_event || 0) + ' open for this event'));
          r.appendChild(top);
          r.appendChild(el(doc, 'p', 'er-meta', label(x.reason) + ' · by ' + (x.reporter ? '@' + x.reporter : 'a member') + ' · host ' + (x.host ? '@' + x.host : 'unknown') + ' · event ' + (x.event_status || '')));
          if (x.detail) r.appendChild(el(doc, 'p', 'er-detail', x.detail));
          var acts = el(doc, 'div', 'er-acts');
          (status === 'open' ? [['actioned', 'Mark actioned'], ['dismissed', 'Dismiss']] : [['open', 'Reopen']]).forEach(function (s) {
            var b = el(doc, 'button', 'er-' + s[0], s[1]); b.type = 'button';
            b.addEventListener('click', function () {
              b.disabled = true;
              call(sb, 'kil_admin_handle_event_report', { p_id: x.id, p_status: s[0] }).then(function (h) {
                if (h.error || !h.data || h.data.ok !== true) { b.disabled = false; live.textContent = (h.data && h.data.message) || 'Could not save. Try again.'; return; }
                live.textContent = 'Saved.'; reload();
              });
            });
            acts.appendChild(b);
          });
          r.appendChild(acts);
          return r;
        });
        paint([tabs, live].concat(rows.length ? rows : [el(doc, 'p', 'er-empty', status === 'open' ? 'No open reports.' : 'None.')]));
        return rows.length;
      });
    });
  }

  var api = { REASONS: REASONS, INBOX: INBOX, label: label, mailto: mailto, send: send, mount: mount, mountQueue: mountQueue };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilReportEvent = api;
})(typeof window !== 'undefined' ? window : globalThis);
