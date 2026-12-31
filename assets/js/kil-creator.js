/* Creator controls on /dashboard: public link, UTM/promoter link, promo codes, and traffic counts.
   Strings from the database are written with textContent. Buttons use addEventListener, never inline handlers.
   RPCs: kil_list_promo_codes, kil_upsert_promo_code, kil_event_traffic (owner-only; see the promo migration). */
(function (root) {
  'use strict';
  function el(doc, tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function slugOk(s) { return /^[a-z0-9][a-z0-9-]{0,200}$/.test(String(s || '')); }
  function cleanUtm(v) { return String(v || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80); }
  function codeOk(v) { return /^[A-Z0-9_-]{2,24}$/.test(String(v || '')); }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // spreadsheet formulas: = + - @ and a leading tab or CR (a cell like =HYPERLINK(...) would run when the host opens the CSV)
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  /* "Dec 12, 2026, 9:04 PM PST" in the EVENT's zone (the viewer's own zone made a Los Angeles show's RSVPs look hours off); '' when there is no usable time. */
  function atLabel(iso, tz) {
    try {
      var d = new Date(iso); if (!iso || isNaN(d.getTime())) return '';
      return new Intl.DateTimeFormat('en-US', { timeZone: tz || 'America/Los_Angeles', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d);
    } catch (e) { return String(iso || ''); }
  }
  /* A one-tap RSVP from a visitor who was not signed in has no name and no email: say so instead of printing blanks. */
  var NO_NAME = 'Guest (RSVP, not signed in)';
  function whoName(r) { return r.name || (r.email || r.phone ? '' : NO_NAME); }
  function toCsv(rows, tz) {
    var withPhone = (rows || []).some(function (r) { return r.phone; });   /* the phone column appears only once someone left one, so lists without phones export exactly as before */
    var head = withPhone ? ['name', 'email', 'phone', 'tier', 'quantity', 'checked_in', 'at'] : ['name', 'email', 'tier', 'quantity', 'checked_in', 'at'];
    var lines = [head.join(',')];
    (rows || []).forEach(function (r) {
      lines.push((withPhone ? [whoName(r), r.email, r.phone] : [whoName(r), r.email]).concat([r.tier, r.quantity == null ? 1 : r.quantity, r.checked_in ? 'yes' : 'no', tz ? atLabel(r.at, tz) : r.at]).map(csvCell).join(','));
    });
    return lines.join('\n');
  }
  function downloadCsv(doc, filename, text) {
    try {
      var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      var u = URL.createObjectURL(blob);
      var a = el(doc, 'a'); a.href = u; a.download = filename;
      doc.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 500);
    } catch (e) {}
  }
  function attendeesBlock(doc, slug, hnd, tz) {
    var box = el(doc, 'div', 'cr-people');
    box.appendChild(el(doc, 'p', 'cr-k', 'Attendees'));
    var search = el(doc, 'input'); search.type = 'search'; search.className = 'cr-find'; search.placeholder = 'Search name, email or phone'; search.setAttribute('aria-label', 'Search attendees');
    var filter = el(doc, 'select'); filter.className = 'cr-filter'; filter.setAttribute('aria-label', 'Filter check-in');
    [['all', 'All'], ['in', 'Checked in'], ['out', 'Not checked in']].forEach(function (o) { var opt = el(doc, 'option', '', o[1]); opt.value = o[0]; filter.appendChild(opt); });
    var exp = el(doc, 'button', 'cr-btn', 'Export CSV'); exp.type = 'button';
    var table = el(doc, 'div', 'cr-att');
    var all = [];
    function draw() {
      var q = search.value.trim().toLowerCase();
      var mode = filter.value;
      var shown = all.filter(function (r) {
        var hay = (String(r.name || '') + ' ' + String(r.email || '') + ' ' + String(r.phone || '') + ' ' + String(r.tier || '')).toLowerCase();
        if (q && hay.indexOf(q) < 0) return false;
        if (mode === 'in' && !r.checked_in) return false;
        if (mode === 'out' && r.checked_in) return false;
        return true;
      });
      table.textContent = '';
      if (!shown.length) { table.appendChild(el(doc, 'p', 'cr-note', all.length ? 'No matches.' : 'No attendees yet.')); return; }
      shown.forEach(function (r) {
        table.appendChild(el(doc, 'p', 'cr-att-row', [whoName(r) || '—', r.email || '—'].concat(r.phone ? [r.phone] : [], [r.tier || '—', String(r.quantity == null ? 1 : r.quantity), r.checked_in ? 'Checked in' : 'Not checked in', (tz ? atLabel(r.at, tz) : r.at) || '']).join(' · ')));
      });
    }
    search.addEventListener('input', draw);
    filter.addEventListener('change', draw);
    exp.addEventListener('click', function () {
      var text = toCsv(all, tz);
      if (hnd && hnd.exportCsv) hnd.exportCsv(slug, text); else downloadCsv(doc, slug + '-attendees.csv', text);
    });
    box.appendChild(search); box.appendChild(filter); box.appendChild(exp); box.appendChild(table);
    if (hnd && hnd.emailAttendees) box.appendChild(emailBlock(doc, slug, hnd));
    if (hnd && hnd.loadCustomers) Promise.resolve(hnd.loadCustomers(slug)).then(function (rows) { all = Array.isArray(rows) ? rows : []; draw(); }, function () { draw(); });
    else draw();
    return box;
  }

  /* G15: email this event's attendees (paid tickets + RSVPs) through the attendee-email function. One email per person, each with
     an unsubscribe link; the server decides who, how often (3 a day per event, 10 a day per organizer) and checks ownership. */
  var EMAIL_ERR = {
    not_enabled: 'Emailing attendees is not switched on yet.', not_configured: 'Email is not set up yet.',
    not_authenticated: 'Sign in again, then send.', forbidden: 'This is not your event.', rate_limited: 'You have reached today\'s limit. Try again tomorrow.',
    no_recipients: 'Nobody to email yet: no attendee has an email address.', bad_subject: 'Write a subject of 3 to 120 characters.',
    bad_body: 'Write a message of 10 to 5,000 characters.', too_many: 'Over 2,000 attendees: email info@keepitil.com and we will send it for you.'
  };
  function emailCheck(subject, body) {
    var s = String(subject || '').replace(/[\r\n]+/g, ' ').trim(), b = String(body || '').trim();
    if (s.length < 3 || s.length > 120) return 'bad_subject';
    if (b.length < 10 || b.length > 5000) return 'bad_body';
    return '';
  }
  function emailBlock(doc, slug, hnd) {
    var box = el(doc, 'div', 'cr-mail');
    box.appendChild(el(doc, 'p', 'cr-k', 'Email attendees'));
    var count = el(doc, 'p', 'cr-note', 'Goes to people with a ticket or RSVP for this event, one email each, with an unsubscribe link.');
    var subj = el(doc, 'input'); subj.type = 'text'; subj.className = 'cr-mail-subj'; subj.maxLength = 120; subj.placeholder = 'Subject'; subj.setAttribute('aria-label', 'Email subject');
    var body = el(doc, 'textarea'); body.className = 'cr-mail-body'; body.maxLength = 5000; body.rows = 5; body.placeholder = 'Message (doors, parking, set times…)'; body.setAttribute('aria-label', 'Email message');
    var send = el(doc, 'button', 'cr-btn', 'Send to attendees'); send.type = 'button';
    var msg = el(doc, 'p', 'cr-msg', ''); msg.setAttribute('role', 'status');
    var armed = false;
    send.addEventListener('click', function () {
      var bad = emailCheck(subj.value, body.value);
      if (bad) { msg.textContent = EMAIL_ERR[bad]; armed = false; send.textContent = 'Send to attendees'; return; }
      if (!armed) { armed = true; send.textContent = 'Tap again to send'; msg.textContent = 'This emails every attendee now. Tap again to send.'; return; }
      armed = false; send.disabled = true; send.textContent = 'Sending…'; msg.textContent = '';
      Promise.resolve(hnd.emailAttendees({ slug: slug, subject: subj.value, body: body.value })).then(function (r) {
        send.disabled = false; send.textContent = 'Send to attendees';
        if (r && r.ok) { var n = parseInt(r.sent, 10) || 0; msg.textContent = 'Sent to ' + n + (n === 1 ? ' person.' : ' people.') + (r.failed ? ' ' + r.failed + ' did not go out.' : ''); subj.value = ''; body.value = ''; return; }
        msg.textContent = (r && EMAIL_ERR[r.error]) || 'Could not send. Please try again.';
      }, function () { send.disabled = false; send.textContent = 'Send to attendees'; msg.textContent = 'Could not send. Please try again.'; });
    });
    box.appendChild(count); box.appendChild(subj); box.appendChild(body); box.appendChild(send); box.appendChild(msg);
    /* hidden until the server answers the count: before the G15 migration is applied the RPC does not exist, and the form stays out of sight */
    if (hnd.countRecipients) box.hidden = true;
    if (hnd.countRecipients) Promise.resolve(hnd.countRecipients(slug)).then(function (r) {
      var n = r && r.ok ? parseInt(r.recipients, 10) || 0 : -1;
      if (n >= 0) box.hidden = false;
      if (n >= 0) count.textContent = (n === 1 ? '1 attendee' : n + ' attendees') + ' with an email address. One email each, with an unsubscribe link.';
    }, function () {});
    return box;
  }

  /* KEEPITIL 2.0 T4: how many free RSVPs an event takes; past it guests join a waitlist. Hidden until the server answers (migration 20261231120000). */
  function capBlock(doc, slug, hnd) {
    var box = el(doc, 'div', 'cr-cap'); box.hidden = true;
    box.appendChild(el(doc, 'p', 'cr-k', 'RSVP limit'));
    var f = field(doc, 'Spots (empty = no limit)', 'cr-cap-n'); f.input.inputMode = 'numeric'; f.input.maxLength = 6;
    var save = el(doc, 'button', 'cr-btn', 'Save limit'); save.type = 'button';
    var msg = el(doc, 'p', 'cr-msg', ''); msg.setAttribute('role', 'status');
    box.appendChild(f.wrap); box.appendChild(save); box.appendChild(msg);
    save.addEventListener('click', function () {
      var v = f.input.value.trim(), n = v === '' ? null : Number(v);
      if (n !== null && !(n >= 1 && n <= 100000 && Math.floor(n) === n)) { msg.textContent = 'Use a whole number from 1 to 100,000, or leave it empty.'; return; }
      save.disabled = true; msg.textContent = 'Saving…';
      Promise.resolve(hnd.saveCap(slug, n)).then(function (r) { save.disabled = false; msg.textContent = r && r.ok ? 'Saved.' : 'Could not save the limit.'; }, function () { save.disabled = false; msg.textContent = 'Could not save the limit.'; });
    });
    Promise.resolve(hnd.loadCap(slug)).then(function (r) {
      if (!r || !r.ok) return;
      f.input.value = r.cap == null ? '' : String(r.cap);
      var w = parseInt(r.waiting, 10) || 0; if (w > 0) msg.textContent = w + ' on the waitlist.';
      box.hidden = false;
    }, function () {});
    return box;
  }

  /* KEEPITIL 2.0 T6: invite rewards. The host picks a guest-list spot or a comp and how many friends earn it, then gives it by hand. Hidden until the server answers. */
  function refBlock(doc, slug, hnd) {
    var box = el(doc, 'div', 'cr-ref'); box.hidden = true;
    box.appendChild(el(doc, 'p', 'cr-k', 'Invite reward'));
    var kind = el(doc, 'select', 'cr-filter'); kind.setAttribute('aria-label', 'Reward');
    [['', 'No reward'], ['guest_list', 'Guest-list spot'], ['comp', 'Comp ticket']].forEach(function (o) { var p = el(doc, 'option', '', o[1]); p.value = o[0]; kind.appendChild(p); });
    var need = field(doc, 'Friends needed', 'cr-ref-n'); need.input.inputMode = 'numeric'; need.input.maxLength = 2;
    var save = el(doc, 'button', 'cr-btn', 'Save reward'); save.type = 'button';
    var msg = el(doc, 'p', 'cr-msg', ''); msg.setAttribute('role', 'status');
    var list = el(doc, 'ul', 'cr-codes');
    box.appendChild(kind); box.appendChild(need.wrap); box.appendChild(save); box.appendChild(msg); box.appendChild(list);
    function paint(d) {
      kind.value = d.reward ? d.reward.kind : ''; need.input.value = d.reward ? String(d.reward.need) : '';
      list.textContent = '';
      (d.guests || []).forEach(function (g) {
        list.appendChild(el(doc, 'li', '', [g.name || g.email || g.phone || 'Guest (no contact)', g.email, g.phone, g.count + ' brought'].filter(Boolean).join(' · ') + (d.reward && g.count >= d.reward.need ? ' · earned' : '')));
      });
    }
    save.addEventListener('click', function () {
      var n = kind.value ? Number(need.input.value) : null;
      if (kind.value && !(n >= 1 && n <= 50 && Math.floor(n) === n)) { msg.textContent = 'Friends needed: a whole number from 1 to 50.'; return; }
      msg.textContent = 'Saving…';
      Promise.resolve(hnd.referrals(slug, { p_save: true, p_kind: kind.value || null, p_need: n })).then(function (d) { if (d && d.ok) { paint(d); msg.textContent = 'Saved.'; } else msg.textContent = 'Could not save the reward.'; }, function () { msg.textContent = 'Could not save the reward.'; });
    });
    Promise.resolve(hnd.referrals(slug, {})).then(function (d) { if (d && d.ok) { paint(d); box.hidden = false; } }, function () {});
    return box;
  }

  function publicUrl(slug) { return 'https://keepitil.com/event?e=' + encodeURIComponent(slug); }
  function trackingUrl(slug, utm) {
    var u = new URL(publicUrl(slug));
    [['utm_source', utm.source], ['utm_medium', utm.medium], ['utm_campaign', utm.campaign], ['utm_content', utm.promoter]].forEach(function (pair) {
      var v = cleanUtm(pair[1]); if (v) u.searchParams.set(pair[0], v);
    });
    return u.toString();
  }

  function copyText(text, btn) {
    var done = function () { if (btn) { var old = btn.textContent; btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = old; }, 1200); } };
    if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
      root.navigator.clipboard.writeText(text).then(done, function () {});
      return;
    }
    done();
  }

  function field(doc, label, cls) {
    var wrap = el(doc, 'label', 'cr-field');
    wrap.appendChild(el(doc, 'span', '', label));
    var input = el(doc, 'input'); input.type = 'text'; input.className = cls; input.maxLength = 80; input.autocomplete = 'off';
    wrap.appendChild(input);
    return { wrap: wrap, input: input };
  }

  /* events: [{ event_id|id, slug, title }] -> section. Pure aside from the copy/save callbacks. */
  function render(doc, events, handlers) {
    var hnd = handlers || {};
    var wrap = el(doc, 'section', 'cr-tools'); wrap.setAttribute('aria-label', 'Promote your events');
    wrap.appendChild(el(doc, 'div', 'head2', 'Promote'));
    wrap.appendChild(connectBar(doc, (hnd && hnd.connect) || 'not_connected', hnd && hnd.connectPayouts));
    if (hnd && hnd.loadPayouts && hnd.connect && hnd.connect !== 'not_connected') wrap.appendChild(payoutsBlock(doc, hnd.loadPayouts));
    var list = Array.isArray(events) ? events : [];
    if (!list.length) { wrap.appendChild(el(doc, 'p', 'cr-empty', 'Create an event to get a share link, a promoter link, and a promo code.')); return wrap; }
    list.forEach(function (ev) {
      var slug = String(ev.slug || '');
      var id = ev.event_id != null ? ev.event_id : ev.id;
      var card = el(doc, 'article', 'cr-card'); card.setAttribute('data-event', String(id == null ? '' : id));
      card.appendChild(el(doc, 'h3', 'cr-title', ev.title || 'Untitled'));
      if (!slugOk(slug)) { card.appendChild(el(doc, 'p', 'cr-note', 'This event has no public link yet.')); wrap.appendChild(card); return; }
      /* fixture walk defect 12: only a live event has a public page. Older answers without a status keep the old behaviour. */
      var st = ev.status == null ? 'published' : String(ev.status).toLowerCase();
      if (st !== 'published' && st !== 'sold_out') { card.appendChild(el(doc, 'p', 'cr-note', st === 'draft' ? 'Publish this draft to get its public link, a promoter link and promo codes.' : 'This event is not public, so it has no link to share.')); wrap.appendChild(card); return; }
      var url = publicUrl(slug);
      card.appendChild(el(doc, 'p', 'cr-k', 'Public link'));
      var link = el(doc, 'a', 'cr-link', url); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      card.appendChild(link);
      var copyPublic = el(doc, 'button', 'cr-btn', 'Copy link'); copyPublic.type = 'button';
      copyPublic.addEventListener('click', function () { copyText(url, copyPublic); });
      card.appendChild(copyPublic);

      card.appendChild(el(doc, 'p', 'cr-k', 'Promoter link'));
      var row = el(doc, 'div', 'cr-row');
      var src = field(doc, 'Source', 'cr-src'); var med = field(doc, 'Medium', 'cr-med');
      var camp = field(doc, 'Campaign', 'cr-camp'); var pro = field(doc, 'Promoter', 'cr-pro');
      [src, med, camp, pro].forEach(function (f) { row.appendChild(f.wrap); });
      card.appendChild(row);
      var built = el(doc, 'p', 'cr-built', url);
      var copyTrack = el(doc, 'button', 'cr-btn', 'Copy promoter link'); copyTrack.type = 'button';
      function refresh() {
        var next = trackingUrl(slug, { source: src.input.value, medium: med.input.value, campaign: camp.input.value, promoter: pro.input.value });
        built.textContent = next;
      }
      [src, med, camp, pro].forEach(function (f) { f.input.addEventListener('input', refresh); });
      copyTrack.addEventListener('click', function () { refresh(); copyText(built.textContent, copyTrack); });
      card.appendChild(copyTrack); card.appendChild(built);

      card.appendChild(el(doc, 'p', 'cr-k', 'Promo code'));
      var prow = el(doc, 'div', 'cr-row');
      var code = field(doc, 'Code', 'cr-code'); code.input.maxLength = 24;
      var pct = field(doc, 'Percent off', 'cr-pct'); pct.input.inputMode = 'numeric'; pct.input.maxLength = 3;
      var activeLab = el(doc, 'label', 'cr-field'); activeLab.appendChild(el(doc, 'span', '', 'Active'));
      var active = el(doc, 'input'); active.type = 'checkbox'; active.className = 'cr-on'; active.checked = true;
      activeLab.appendChild(active);
      prow.appendChild(code.wrap); prow.appendChild(pct.wrap); prow.appendChild(activeLab);
      card.appendChild(prow);
      var save = el(doc, 'button', 'cr-btn', 'Save code'); save.type = 'button';
      var msg = el(doc, 'p', 'cr-msg', '');
      var codes = el(doc, 'ul', 'cr-codes');
      save.addEventListener('click', function () {
        var c = String(code.input.value || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        var n = parseInt(pct.input.value, 10);
        code.input.value = c;
        if (!codeOk(c) || !(n >= 1 && n <= 100)) { msg.textContent = 'Use 2–24 letters or numbers, and a percent from 1 to 100.'; return; }
        msg.textContent = 'Saving…';
        Promise.resolve(hnd.saveCode && hnd.saveCode({ eventId: id, code: c, percent: n, active: !!active.checked })).then(function (res) {
          var err = res && (res.error || (res.data && res.data.error));
          msg.textContent = err ? 'Could not save that code.' : 'Saved.';
          if (!err && hnd.loadCodes) paintCodes(codes, null);
          if (!err && hnd.loadCodes) Promise.resolve(hnd.loadCodes(id)).then(function (rows) { paintCodes(codes, rows); });
        }, function () { msg.textContent = 'Could not save that code.'; });
      });
      card.appendChild(save); card.appendChild(msg); card.appendChild(codes);
      if (hnd.loadCodes) Promise.resolve(hnd.loadCodes(id)).then(function (rows) { paintCodes(codes, rows); }, function () { paintCodes(codes, null); });

      var stats = el(doc, 'p', 'cr-stats', 'Traffic: loading…');
      card.appendChild(stats);
      if (hnd.loadTraffic) Promise.resolve(hnd.loadTraffic(slug)).then(function (t) { paintTraffic(stats, t); }, function () { stats.textContent = 'Traffic: unavailable.'; });
      /* Sales (kil-sales.js, DRAFT SQL 20261205180000): gross / net, a per-day graph, views -> saves -> orders, the orders list. Hidden until the RPC answers. */
      if (hnd.mountSales) { var sales = el(doc, 'div', 'cr-sales'); sales.hidden = true; card.appendChild(sales); hnd.mountSales(sales, slug); }
      if (hnd.loadCap) card.appendChild(capBlock(doc, slug, hnd));
      if (hnd.referrals) card.appendChild(refBlock(doc, slug, hnd));
      card.appendChild(attendeesBlock(doc, slug, hnd, ev.tz || 'America/Los_Angeles'));
      wrap.appendChild(card);
    });
    return wrap;
  }

  function paintCodes(list, rows) {
    var doc = list.ownerDocument;
    list.textContent = '';
    if (!Array.isArray(rows) || !rows.length) { list.appendChild(el(doc, 'li', '', 'No codes yet.')); return; }
    rows.forEach(function (r) {
      var pct = Math.max(0, parseInt(r.percent_off, 10) || 0);
      list.appendChild(el(doc, 'li', '', String(r.code || '') + ' · ' + pct + '% off · ' + (r.active ? 'on' : 'off')));
    });
  }
  /* G14: read-only payouts view. Balance + last 5 payouts of the organizer's OWN Stripe account, read on the server by connect-status
     (action 'summary'). Hidden until a summary arrives: an older connect-status without the action, or any failure, shows nothing. */
  function payoutsDate(sec) {
    if (typeof sec !== 'number' || !isFinite(sec)) return '';
    try { return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(sec * 1000)); } catch (e) { return ''; }
  }
  function moneyList(P, list) {
    var parts = (Array.isArray(list) ? list : []).map(function (m) { return P.fmtMoney(m.amount, m.currency); });
    return parts.length ? parts.join(' + ') : P.fmtMoney(0, 'usd');
  }
  function paintPayouts(box, P, sum) {
    var doc = box.ownerDocument;
    box.textContent = '';
    box.appendChild(el(doc, 'p', 'cr-k', 'Payouts'));
    box.appendChild(el(doc, 'p', 'cr-pay-bal', 'Available: ' + moneyList(P, sum.available) + ' · Not yet available: ' + moneyList(P, sum.pending)));
    if (!sum.payouts.length) { box.appendChild(el(doc, 'p', 'cr-note', 'No payouts yet. Ticket money goes to your bank on Stripe\'s payout schedule.')); return; }
    var ul = el(doc, 'ul', 'cr-pay-list');
    sum.payouts.forEach(function (p) {
      ul.appendChild(el(doc, 'li', '', [payoutsDate(p.arrival) || '—', P.fmtMoney(p.amount, p.currency), P.PAYOUT_WORDS[p.status] || 'Pending'].join(' · ')));
    });
    box.appendChild(ul);
  }
  function payoutsBlock(doc, load) {
    var box = el(doc, 'div', 'cr-payouts'); box.hidden = true;
    var P = root.KilPayouts;
    if (!P || !P.fmtMoney) return box;
    Promise.resolve().then(load).then(function (sum) {
      if (!sum || !Array.isArray(sum.payouts)) return;
      paintPayouts(box, P, sum); box.hidden = false;
    }, function () {});
    return box;
  }
  function connectBar(doc, status, onConnect) {
    var known = status === 'connected' || status === 'needs_action' ? status : 'not_connected';
    var label = known === 'connected' ? 'Payouts connected' : known === 'needs_action' ? 'Payouts need action' : 'Payouts not connected';
    var bar = el(doc, 'div', 'cr-connect'); bar.setAttribute('data-connect', known);
    bar.appendChild(el(doc, 'span', 'cr-badge', label));
    if (known !== 'connected') {
      var b = el(doc, 'button', 'cr-btn', 'Connect Payouts'); b.type = 'button';
      b.addEventListener('click', function () { if (onConnect) onConnect(b); });
      bar.appendChild(b);
    }
    return bar;
  }
  function paintTraffic(node, t) {
    t = t || {};
    var n = function (v) { var x = parseInt(v, 10); return x > 0 ? x : 0; };
    node.textContent = 'Views ' + n(t.views) + ' · Clicks ' + n(t.clicks) + ' · Conversions ' + n(t.conversions);
  }

  function rowsOf(res) {
    var d = res && res.data;
    if (Array.isArray(d)) return d;
    if (d && Array.isArray(d.codes)) return d.codes;
    if (d && Array.isArray(d.rows)) return d.rows;
    return [];
  }

  var ONBOARD = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/functions/v1/connect-onboard';
  /* Stripe's answer through connect-status (kil-payouts.js) when it is loaded and answers; otherwise the stored flag, as before.
     The stored flag only knows connected / not_connected; 'needs_action' can only come from Stripe. */
  var lastSummary = null;
  function payoutState(supa, session) {
    var uid = session && session.user && session.user.id;
    if (!uid || !supa.from) return Promise.resolve('not_connected');
    var stored = function () {
      return Promise.resolve(supa.from('app_users').select('payouts_enabled').eq('id', uid).maybeSingle()).then(function (q) {
        return q && q.data && q.data.payouts_enabled ? 'connected' : 'not_connected';
      }, function () { return 'not_connected'; });
    };
    var P = root.KilPayouts;
    if (!P || !P.status) return stored();
    /* one call: the state AND (G14) the read-only payouts summary, kept for the panel so the dashboard asks connect-status once */
    return Promise.resolve().then(function () { return P.status({ sb: supa, action: 'summary' }); }).then(function (st) {
      lastSummary = (st && st.summary) || null;
      return st && (st.state === 'connected' || st.state === 'needs_action' || st.state === 'not_connected') ? st.state : stored();
    }, stored);
  }
  var ATTENDEE_EMAIL = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/functions/v1/attendee-email';
  /* -> the function's JSON ({ ok, sent, failed } or { error, message }); a network failure or a non-JSON answer -> { error: 'server' } */
  function sendAttendeeEmail(fetchFn, token, p) {
    if (!token || !fetchFn) return Promise.resolve({ error: 'not_authenticated' });
    return Promise.resolve(fetchFn(ATTENDEE_EMAIL, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ slug: p.slug, subject: p.subject, body: p.body }) }))
      .then(function (res) { return res.json(); })
      .then(function (d) { return d && typeof d === 'object' ? d : { error: 'server' }; }, function () { return { error: 'server' }; });
  }
  function mount(host, supa) {
    if (!host || !supa || !supa.auth || !supa.rpc) return Promise.resolve(false);
    var doc = host.ownerDocument;
    return Promise.resolve(supa.auth.getSession()).then(function (s) {
      var session = s && s.data && s.data.session;
      if (!session) return false;
      return Promise.all([Promise.resolve(supa.rpc('organizer_dashboard')), payoutState(supa, session)]).then(function (both) {
        var r = both[0];
        var evs = r && !r.error && Array.isArray(r.data) ? r.data : null;
        if (!evs) return false;
        var handlers = {
          connect: both[1],
          loadPayouts: function () { return lastSummary; },
          connectPayouts: function (btn) {
            btn.disabled = true; btn.textContent = 'Opening Stripe…';
            var token = session.access_token;
            var done = function (label) { btn.disabled = false; btn.textContent = label || 'Connect Payouts'; };
            if (!token || !root.fetch) { done(); return; }
            root.fetch(ONBOARD, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } })
              .then(function (res) { return res.json(); })
              .then(function (d) {
                if (d && d.url && root.location) root.location.href = d.url;
                else done(d && d.error === 'stripe_not_configured' ? 'Payouts not configured yet' : 'Connect Payouts');
              }, function () { done(); });
          },
          saveCode: function (p) { return supa.rpc('kil_upsert_promo_code', { p_event_id: p.eventId, p_code: p.code, p_percent: p.percent, p_active: p.active }); },
          loadCodes: function (id) { return Promise.resolve(supa.rpc('kil_list_promo_codes', { p_event_id: id })).then(rowsOf); },
          loadTraffic: function (slug) { return Promise.resolve(supa.rpc('kil_event_traffic', { p_slug: slug })).then(function (res) { return (res && res.data) || {}; }); },
          mountSales: function (slot, slug) { return root.KilSales && root.KilSales.mount ? root.KilSales.mount(slot, supa, slug) : Promise.resolve(false); },
          loadCustomers: function (slug) { return Promise.resolve(supa.rpc('kil_event_customers', { p_slug: slug })).then(function (res) { var d = res && res.data; return Array.isArray(d) ? d : []; }); },
          loadCap: function (slug) { if (!(root.KIL_FLAGS && root.KIL_FLAGS.rsvpWaitlist === true)) return Promise.resolve(null); return Promise.resolve(supa.rpc('kil_get_rsvp_cap', { p_slug: slug })).then(function (res) { return res && !res.error ? res.data : null; }); },
          saveCap: function (slug, cap) { return Promise.resolve(supa.rpc('kil_set_rsvp_cap', { p_slug: slug, p_cap: cap })).then(function (res) { return res && !res.error ? res.data : null; }); },
          countRecipients: function (slug) { return Promise.resolve(supa.rpc('kil_attendee_email_count', { p_slug: slug })).then(function (res) { return (res && res.data) || {}; }); },
          emailAttendees: function (p) { return sendAttendeeEmail(root.fetch, session.access_token, p); }
        };
        if (root.KIL_FLAGS && root.KIL_FLAGS.referrals === true) handlers.referrals = function (slug, args) { return Promise.resolve(supa.rpc('kil_ref_host', Object.assign({ p_slug: slug }, args))).then(function (res) { return res && !res.error ? res.data : null; }); };
        host.textContent = '';
        host.appendChild(render(doc, evs, handlers));
        return true;
      });
    }).catch(function () { return false; });
  }

  var api = { render: render, mount: mount, publicUrl: publicUrl, trackingUrl: trackingUrl, codeOk: codeOk, cleanUtm: cleanUtm, toCsv: toCsv, atLabel: atLabel, csvCell: csvCell, payoutState: payoutState, payoutsDate: payoutsDate, emailCheck: emailCheck, sendAttendeeEmail: sendAttendeeEmail };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilCreator = api;
})(typeof window !== 'undefined' ? window : globalThis);
