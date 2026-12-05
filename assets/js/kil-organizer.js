/* KEEPITIL organizer view (dashboard > Events). ONE read-only view of the signed-in organizer's own events: the event (title, date, status, and the review reason while it is held),
   the RSVP count (people) and paid tickets, the Stripe Connect status as a plain link to the EXISTING flow (no money moves here), and an edit link.
   WHO SEES WHAT: every signed-in creator can edit their own hosted events at /create-event. Community calendar listings still edit at /submit-event. The Stripe payout line stays on admin accounts until Connect self-serve is mounted for everyone.
   DATA: one RPC, public.get_my_organizer_events() (draft SQL in keepitil.github.io, owner-only via auth.uid()). Until that RPC exists on prod the call fails and this view renders NOTHING,
   so the dashboard keeps showing exactly what it shows today. Every string from the database is written with textContent. */
(function (root) {
  'use strict';
  var CONNECT = {
    connected: { label: 'Connected', note: 'Your payouts are set up.', link: null },
    needs_action: { label: 'Needs action', note: 'Stripe needs a little more information before payouts can start.', link: { text: 'Finish payout setup', href: '/create-event' } },
    not_connected: { label: 'Not connected', note: 'Connect Stripe to sell tickets and get paid. Free events do not need it.', link: { text: 'Set up payouts', href: '/create-event' } }
  };
  /* CREATE & EARN status (Muse 04:49 via Kode 5:25): three plain facts from existing records, no fee or upsell words. "Pool-eligible" has no rule or record anywhere yet,
     so it is NOT computed: the line below is a fixed placeholder (TODO(Muse): rule + wording). */
  var CE = {
    feature: { not_submitted: 'Feature: not submitted', in_review: 'Feature: submitted, in review', live: 'Feature: live' },
    featureLink: { text: 'Submit your feature', href: '/connect' },
    eventLive: 'Event: live', eventNotLive: 'Event: not live yet', eventNone: 'Event: no events yet',
    pool: 'Community pool: details soon'   /* TODO(Muse) */
  };
  var STATUS = { published: 'Live', review: 'In review', draft: 'Draft', rejected: 'Not approved', archived: 'Archived', cancelled: 'Cancelled', past: 'Past' };

  function el(doc, tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function slugOk(s) { return /^[a-z0-9][a-z0-9-]{0,200}$/.test(String(s || '')); }

  function editHref(e) {
    if (String(e.source || '') === 'community' && e.id != null) return '/submit-event?edit=' + encodeURIComponent(String(e.id));
    return slugOk(e.slug) ? '/create-event?e=' + encodeURIComponent(e.slug) : null;
  }
  function when(iso) {
    try { return iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Date TBD'; } catch (x) { return ''; }
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  var TABS = [['live', 'Live'], ['drafts', 'Drafts'], ['past', 'Past']];
  /* which tab an event belongs to: drafts by status; finished by status or by a start more than 12 hours ago; everything else (live, in review, sold out) is Live */
  function bucket(e, now) {
    var st = String(e.status || '').toLowerCase();
    if (st === 'draft') return 'drafts';
    if (st === 'past' || st === 'archived' || st === 'cancelled' || st === 'rejected') return 'past';
    var t = e.ends_at ? Date.parse(e.ends_at) : (e.starts_at ? Date.parse(e.starts_at) + 12 * 3600 * 1000 : NaN);
    return (!isNaN(t) && t < (now == null ? Date.now() : now)) ? 'past' : 'live';
  }
  /* SHARE: one public link per live event + a few tracked variants (utm_* is already counted by kil_record_event_hit) + a QR. */
  var PRESETS = [['', 'Direct link'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['email', 'Email'], ['text', 'Text / DM'], ['poster', 'Poster QR']];
  function shareUrl(slug, preset) {
    var u = 'https://keepitil.com/event?e=' + encodeURIComponent(slug);
    if (preset) u += '&utm_source=' + encodeURIComponent(preset) + '&utm_medium=' + (preset === 'poster' ? 'qr' : preset === 'email' ? 'email' : 'social') + '&utm_campaign=share';
    return u;
  }
  function sharePanel(doc, e) {
    var box = el(doc, 'div', 'org-sharebox'); box.hidden = true;
    var sel = el(doc, 'select', 'org-share-sel'); sel.setAttribute('aria-label', 'Where will you share it?');
    PRESETS.forEach(function (p) { var o = el(doc, 'option', '', p[1]); o.value = p[0]; sel.appendChild(o); });
    var inp = el(doc, 'input', 'org-share-url'); inp.type = 'text'; inp.readOnly = true; inp.setAttribute('aria-label', 'Event link');
    var cp = el(doc, 'button', 'org-share-copy', 'Copy link'); cp.type = 'button';
    var qr = el(doc, 'div', 'org-share-qr'); qr.setAttribute('aria-label', 'QR code for the event link');
    function refresh() {
      var url = shareUrl(e.slug, sel.value); inp.value = url; qr.textContent = '';
      var g = doc.defaultView && doc.defaultView.qrcode;
      if (typeof g === 'function') { try { var q = g(0, 'M'); q.addData(url); q.make(); var im = doc.createElement('img'); im.src = q.createDataURL(4, 8); im.width = 160; im.height = 160; im.alt = 'QR code for ' + url; qr.appendChild(im); } catch (x) { qr.textContent = ''; } }
    }
    sel.addEventListener('change', refresh);
    cp.addEventListener('click', function () {
      var done = function () { cp.textContent = 'Copied'; setTimeout(function () { cp.textContent = 'Copy link'; }, 1500); };
      try { var nav = doc.defaultView.navigator; if (nav.clipboard && nav.clipboard.writeText) { nav.clipboard.writeText(inp.value).then(done, function () { inp.select(); }); } else { inp.select(); } } catch (x) { inp.select(); }
    });
    box.appendChild(sel); box.appendChild(inp); box.appendChild(cp); box.appendChild(qr); box.refresh = refresh;
    return box;
  }
  function money(cents) { var n = Math.max(0, parseInt(cents, 10) || 0) / 100; return '$' + (n % 1 ? n.toFixed(2) : String(n)); }
  function num(v) { return Math.max(0, parseInt(v, 10) || 0); }
  function metrics(e) {
    var paid = num(e.paid_tickets), cap = e.capacity == null ? null : num(e.capacity), parts = [];
    if (cap != null && cap > 0) parts.push(paid + ' of ' + cap + ' sold'); else if (paid > 0) parts.push(plural(paid, 'ticket sold', 'tickets sold'));
    if (paid > 0) parts.push(num(e.checked_in) + ' checked in');
    if (num(e.sales_cents) > 0) parts.push(money(e.sales_cents) + ' in sales');
    return parts.join(' · ');
  }

  /* data = { connect, events:[...] }  ->  a DOM node (pure: no network, no globals) */
  function render(doc, data, opts) {
    var admin = !!(opts && opts.admin === true);
    var wrap = el(doc, 'section', 'org-view'); wrap.setAttribute('aria-label', 'Your events');
    var events = Array.isArray(data && data.events) ? data.events : [];
    var h = el(doc, 'div', 'head2', 'Your events'); if (events.length) h.appendChild(el(doc, 'span', 'ct', String(events.length)));
    wrap.appendChild(h);

    /* PAYOUT STATUS: read-only, the signed-in user's OWN status (the RPC keys it to auth.uid()), with a link to the EXISTING onboarding. Shown only when the RPC really sent a status:
       an older RPC without it renders nothing rather than guessing. The fee/rules link stays with team accounts. */
    if (admin || (data && CONNECT[data.connect])) {   /* team accounts keep the old fallback (unknown = not connected) */
      var c = CONNECT[data && data.connect] || CONNECT.not_connected;
      var cn = el(doc, 'div', 'org-connect'); cn.setAttribute('data-connect', CONNECT[data && data.connect] ? data.connect : 'not_connected');
      cn.appendChild(el(doc, 'strong', '', 'Payouts (Stripe): ')); cn.appendChild(el(doc, 'span', 'org-connect-state', c.label)); cn.appendChild(el(doc, 'span', 'org-connect-note', ' ' + c.note));
      if (c.link) { var a = el(doc, 'a', 'org-connect-link', c.link.text); a.href = c.link.href; cn.appendChild(doc.createTextNode(' ')); cn.appendChild(a); }
      wrap.appendChild(cn);
    }
    if (admin) {
      var fp = el(doc, 'p', 'org-fees', ''); var fl = el(doc, 'a', 'org-fees-link', 'Fees, payouts and rules'); fl.href = '/organizer-fees'; fp.appendChild(fl); wrap.appendChild(fp);
    }

    var ce = data && data.create_earn;
    if (ce && CE.feature[ce.feature]) {
      var box = el(doc, 'ul', 'org-ce'); box.setAttribute('aria-label', 'Create and Earn status');
      var li1 = el(doc, 'li', 'org-ce-feature', CE.feature[ce.feature]); li1.setAttribute('data-feature', ce.feature);
      if (ce.feature === 'not_submitted') { var fa = el(doc, 'a', 'org-ce-link', CE.featureLink.text); fa.href = CE.featureLink.href; li1.appendChild(doc.createTextNode(' ')); li1.appendChild(fa); }
      box.appendChild(li1);
      var evText = ce.event_live === true ? CE.eventLive : events.length ? CE.eventNotLive : CE.eventNone;
      box.appendChild(el(doc, 'li', 'org-ce-event', evText));
      box.appendChild(el(doc, 'li', 'org-ce-pool', CE.pool));
      wrap.appendChild(box);
    }
    if (!events.length) {
      var em = el(doc, 'p', 'org-empty', 'No events yet. '); var add = el(doc, 'a', '', 'Create an event'); add.href = '/create-event'; em.appendChild(add); wrap.appendChild(em);
      return wrap;
    }
    var now = opts && opts.now, counts3 = { live: 0, drafts: 0, past: 0 };
    events.forEach(function (e) { counts3[bucket(e, now)]++; });
    var active = counts3.live ? 'live' : counts3.drafts ? 'drafts' : 'past';
    var tabs = el(doc, 'div', 'org-tabs'); tabs.setAttribute('role', 'tablist');
    TABS.forEach(function (t) {
      var b = el(doc, 'button', 'org-tab' + (t[0] === active ? ' on' : ''), t[1] + ' (' + counts3[t[0]] + ')'); b.type = 'button'; b.setAttribute('data-tab', t[0]); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', t[0] === active ? 'true' : 'false');
      b.addEventListener('click', function () {
        [].forEach.call(tabs.children, function (x) { var on = x === b; x.className = 'org-tab' + (on ? ' on' : ''); x.setAttribute('aria-selected', on ? 'true' : 'false'); });
        [].forEach.call(wrap.querySelectorAll('.org-ev'), function (r) { r.hidden = r.getAttribute('data-bucket') !== t[0]; });
      });
      tabs.appendChild(b);
    });
    wrap.appendChild(tabs);
    events.forEach(function (e) {
      var st = String(e.status || 'review').toLowerCase();
      var row = el(doc, 'div', 'ev org-ev'); row.setAttribute('data-event', String(e.id)); var bk = bucket(e, now); row.setAttribute('data-bucket', bk); row.hidden = bk !== active;
      var main = el(doc, 'div', 'ev-main');
      var top = el(doc, 'div', 'ev-top');
      var title = el(doc, 'span', 'ev-title', e.title || 'Untitled');
      if (st === 'published' && slugOk(e.slug)) { title = el(doc, 'a', 'ev-title', e.title || 'Untitled'); title.href = '/event?e=' + encodeURIComponent(e.slug); }
      /* fixture walk defect 11: a published event that already ended reads "Past", not "Live" (the server keeps status = published) */
      var shown = (bk === 'past' && (st === 'published' || st === 'sold_out')) ? 'past' : st;
      top.appendChild(title); top.appendChild(el(doc, 'span', 'ev-badge ' + shown.replace(/[^a-z]/g, ''), STATUS[shown] || shown));
      main.appendChild(top);
      main.appendChild(el(doc, 'div', 'ev-meta', when(e.starts_at) + (e.venue ? ' · ' + e.venue : '') + (e.city ? ' · ' + e.city : '')));
      if (st === 'review' && e.review_reason) main.appendChild(el(doc, 'div', 'org-reason', 'Held for review: ' + e.review_reason));
      var counts = el(doc, 'div', 'org-counts');
      counts.appendChild(el(doc, 'span', 'org-rsvp', plural(Math.max(0, parseInt(e.rsvp_count, 10) || 0), 'person going', 'people going')));
      var paid = Math.max(0, parseInt(e.paid_tickets, 10) || 0);
      if (paid > 0) counts.appendChild(el(doc, 'span', 'org-paid', plural(paid, 'ticket sold', 'tickets sold')));
      main.appendChild(counts);
      var mt = metrics(e); if (mt) main.appendChild(el(doc, 'div', 'org-metrics', mt));
      var acts = el(doc, 'div', 'ev-acts'), eh = editHref(e), own = String(e.source || '') !== 'community' && slugOk(e.slug);
      if (eh) { var ed = el(doc, 'a', 'org-edit', 'Edit'); ed.href = eh; acts.appendChild(ed); }
      if (own && st === 'draft' && opts && opts.onPublish) { var pb = el(doc, 'button', 'org-publish', 'Publish'); pb.type = 'button'; pb.addEventListener('click', function () { opts.onPublish(e, pb); }); acts.appendChild(pb); }
      if (own && st === 'published') {
        var gl = el(doc, 'a', 'org-guests', 'Guests'); gl.href = '/guests.html?e=' + encodeURIComponent(e.slug); acts.appendChild(gl);
        var dr = el(doc, 'a', 'org-door', 'Door'); dr.href = '/door.html'; acts.appendChild(dr);
        if (bk !== 'past') { var sb = el(doc, 'button', 'org-share', 'Share'); sb.type = 'button'; sb.setAttribute('aria-expanded', 'false'); var sp = sharePanel(doc, e);
        sb.addEventListener('click', function () { sp.hidden = !sp.hidden; sb.setAttribute('aria-expanded', sp.hidden ? 'false' : 'true'); if (!sp.hidden) sp.refresh(); });
        acts.appendChild(sb); main.appendChild(sp); }
      }
      if (own && opts && opts.onDuplicate) { var du = el(doc, 'button', 'org-dup', 'Duplicate'); du.type = 'button'; du.addEventListener('click', function () { opts.onDuplicate(e, du); }); acts.appendChild(du); }
      main.appendChild(acts); row.appendChild(main); wrap.appendChild(row);
    });
    return wrap;
  }

  /* mount(host, supa): renders only when the user is signed in AND the RPC answers with an events array; anything else leaves the page exactly as it was */
  function mount(host, supa) {
    if (!host || !supa || !supa.auth || !supa.rpc) return Promise.resolve(false);
    var doc = host.ownerDocument;
    return Promise.resolve(supa.auth.getSession()).then(function (s) {
      if (!(s && s.data && s.data.session)) return false;
      /* is_admin: true only for a real true; an error, a throw or anything else = not an admin (the safe side: no /create-event links) */
      var adminP = Promise.resolve().then(function () { return supa.rpc('is_admin'); }).then(function (r) { return !!(r && !r.error && r.data === true); }, function () { return false; });
      return Promise.all([Promise.resolve(supa.rpc('get_my_organizer_events')), adminP]).then(function (both) {
        var r = both[0], admin = both[1], d = r && r.data;
        if (!r || r.error || !d || d.error || !Array.isArray(d.events)) return false;
        /* fixture walk defect 10: the stats cards and Promote list on the same page listen for this and reload, so the two lists never disagree */
        function changed() { try { var w = doc.defaultView; if (w && typeof w.CustomEvent === 'function') w.dispatchEvent(new w.CustomEvent('kil:events-changed', { detail: { from: 'my-events' } })); } catch (x) { /* nothing to tell */ } }
        function again() { changed(); return mount(host, supa); }
        function note(btn, msg) { btn.disabled = false; btn.textContent = msg; }
        /* fixture walk defect 5: a refused Publish used to turn the button itself into the server's sentence.
           The button stays "Publish"; the reason shows beside it, with a link to where it is fixed. */
        function refused(e, btn, v) {
          btn.disabled = false; btn.textContent = 'Publish';
          var acts = btn.parentNode; if (!acts) return;
          var box = acts.parentNode && acts.parentNode.querySelector('.org-publish-msg');
          if (!box) { box = doc.createElement('p'); box.className = 'org-publish-msg'; box.setAttribute('role', 'alert'); acts.parentNode.insertBefore(box, acts.nextSibling); }
          box.textContent = '';
          var code = v && typeof v.error === 'string' ? v.error : '';
          box.appendChild(doc.createTextNode(((v && typeof v.message === 'string' && v.message) || 'Could not publish. Check your connection and try again.') + ' '));
          var fix = code === 'payouts_required' ? { text: 'Set up payouts', href: '/create-event' }
            : (/^(bad_price|bad_quantity|too_many_tiers)$/.test(code) && editHref(e)) ? { text: 'Edit tickets', href: editHref(e) } : null;
          if (fix) { var a = doc.createElement('a'); a.className = 'org-publish-fix'; a.textContent = fix.text; a.href = fix.href; box.appendChild(a); }
        }
        var cb = {
          admin: admin,
          onPublish: function (e, btn) {
            if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Publishing…';
            Promise.resolve(supa.rpc('kil_publish_draft', { p_slug: e.slug })).then(function (x) {
              var v = x && x.data; if (!x || x.error || !v || v.error) { refused(e, btn, v); return; } again();
            }, function () { refused(e, btn, null); });
          },
          onDuplicate: function (e, btn) {
            if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Copying…';
            Promise.resolve(supa.rpc('duplicate_event', { p_event_id: e.id })).then(function (x) {
              var v = x && x.data; if (!x || x.error || !v || v.error) { note(btn, 'Could not copy'); return; } again();
            }, function () { note(btn, 'Could not copy'); });
          }
        };
        host.textContent = ''; host.appendChild(render(doc, d, cb));
        var panel = host.parentNode; if (panel && panel.classList) panel.classList.add('org-on');   /* the older "Your calendar listings" box is the same list: hidden by CSS only */
        return true;
      });
    }).catch(function () { return false; });
  }

  var api = { render: render, mount: mount, editHref: editHref, bucket: bucket, metrics: metrics, shareUrl: shareUrl, CONNECT: CONNECT, CE: CE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilOrganizer = api;
})(typeof window !== 'undefined' ? window : globalThis);
