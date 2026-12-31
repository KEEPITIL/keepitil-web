/* KEEPITIL event policies: age policy, refund policy and an online link, set by the organizer in /create-event and shown on the event page above Buy.
   Joe's KEEPITIL Website Finish Plan (2026-12-05): the wizard asks for "venue or online link ... age policy, refund policy", and the buyer sees the refund policy
   before checkout. Stored by the DRAFT SQL 20261205140000_event_policies (columns + events_apply_extras + get_event_policies).
   UNTIL THAT SQL IS APPLIED: supported() answers false (the RPC does not exist), so the wizard keeps the fields hidden and the event page shows nothing.
   Fixed lists only; anything else is ignored. The online link must be https. Text is set with textContent; the link is built with createElement. */
(function (root) {
  'use strict';
  var AGE = { all_ages: 'All ages', '18_plus': '18+', '21_plus': '21+' };
  var REFUND = { none: 'No refunds', '7_days': 'Refunds up to 7 days before the event', '24_hours': 'Refunds up to 24 hours before the event' };

  function httpsUrl(v) {
    if (typeof v !== 'string') return null;
    var s = v.trim();
    if (!s || s.length > 500 || /\s/.test(s)) return null;
    var u; try { u = new URL(s); } catch (e) { return null; }
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  }
  /* RPC answer -> { age, refund, online } (each null when unset or unknown), or null when there is nothing to show */
  function parse(d) {
    if (!d || typeof d !== 'object') return null;
    var p = {
      age: Object.prototype.hasOwnProperty.call(AGE, d.age_policy) ? d.age_policy : null,
      refund: Object.prototype.hasOwnProperty.call(REFUND, d.refund_policy) ? d.refund_policy : null,
      online: httpsUrl(d.online_url)
    };
    return (p.age || p.refund || p.online) ? p : null;
  }
  /* the one line shown above Buy, e.g. "21+ · Refunds up to 7 days before the event" ('' when neither is set) */
  function line(p) {
    if (!p) return '';
    return [p.age ? AGE[p.age] : '', p.refund ? REFUND[p.refund] : ''].filter(Boolean).join(' · ');
  }
  /* paints into el (hidden when there is nothing); doc defaults to the page document */
  function render(el, p, doc) {
    if (!el) return;
    doc = doc || (typeof document !== 'undefined' ? document : null);
    while (el.firstChild) el.removeChild(el.firstChild);
    var t = line(p);
    if (t) { var s = doc.createElement('span'); s.className = 'pol-line'; s.textContent = t; el.appendChild(s); }
    if (p && p.online) {
      var a = doc.createElement('a'); a.className = 'pol-online'; a.href = p.online; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Join online';
      el.appendChild(a);
    }
    el.hidden = !el.firstChild;
  }
  /* true only when the server has get_event_policies (the DRAFT SQL is applied). Never rejects. */
  function supported(sb) {
    return new Promise(function (resolve) {
      try {
        Promise.resolve(sb.rpc('get_event_policies', { p_slug: '-' })).then(function (r) { resolve(!!r && !r.error); }, function () { resolve(false); });
      } catch (e) { resolve(false); }
    });
  }
  /* The server's delivery answer for this event, for the in-app ticket rule (assets/js/kil-app.js, App Review 3.1.3(e): in-person events only):
     html[data-kil-event-delivery] = "online" | "in_person" | "unknown", plus a "kil:event-delivery" event. Never a guess from the page text.
     Echo 12-31: a missing online link does not prove a physical event, so "in_person" needs a POSITIVE answer from the server, all three of:
       1. get_event_policies answered with its own object: the three keys it always sends, and no error key;
       2. in that answer online_url is exactly null (the organizer set no online link);
       3. the event's own record from the server names a venue. row is the get_event_view row the event page hands over, never anything read
          from the URL or the page.
     "online" = that same valid answer carries an online link. Everything else ({}, [], {error:...}, online_url:0, no row, no answer, a failed
     call, no venue) is "unknown", and kil-app.js keeps Buy and outside ticket links held for it. */
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function answered(d) { return !!d && typeof d === 'object' && !Array.isArray(d) && own(d, 'online_url') && own(d, 'age_policy') && own(d, 'refund_policy') && !own(d, 'error'); }
  function hasVenue(row) { return !!row && typeof row === 'object' && !Array.isArray(row) && own(row, 'venue') && typeof row.venue === 'string' && row.venue.trim() !== ''; }
  function delivery(slug, r, row) {
    var v = 'unknown', d = r && typeof r === 'object' && !r.error ? r.data : null;
    if (answered(d)) {
      if (typeof d.online_url === 'string' && d.online_url.trim()) v = 'online';
      else if (d.online_url === null && hasVenue(row)) v = 'in_person';
    }
    try {
      var doc = typeof document !== 'undefined' ? document : null;
      if (doc && doc.documentElement) {
        doc.documentElement.setAttribute('data-kil-event-delivery', v);
        var Ev = doc.defaultView && doc.defaultView.CustomEvent;
        if (Ev) doc.dispatchEvent(new Ev('kil:event-delivery', { detail: { slug: slug, delivery: v } }));
      }
    } catch (e) { /* the page still works */ }
    return v;
  }
  /* the event page: ask for this slug's policies and paint them; any failure leaves el hidden. row = the server's event record (see delivery) */
  function load(sb, slug, el, row) {
    return new Promise(function (resolve) {
      try {
        Promise.resolve(sb.rpc('get_event_policies', { p_slug: slug })).then(function (r) {
          delivery(slug, r, row);
          var p = r && !r.error ? parse(r.data) : null; render(el, p); resolve(p);
        }, function () { delivery(slug, null, row); resolve(null); });
      } catch (e) { delivery(slug, null, row); resolve(null); }
    });
  }
  /* imported events (no policy line drawn): the delivery answer only */
  function check(sb, slug, row) {
    return new Promise(function (resolve) {
      try { Promise.resolve(sb.rpc('get_event_policies', { p_slug: slug })).then(function (r) { resolve(delivery(slug, r, row)); }, function () { resolve(delivery(slug, null, row)); }); }
      catch (e) { resolve(delivery(slug, null, row)); }
    });
  }
  /* the wizard: payload keys from the three controls ({} when the block is not in use) */
  function fromForm(ageEl, refundEl, onlineEl) {
    return {
      age_policy: ageEl && AGE[ageEl.value] ? ageEl.value : null,
      refund_policy: refundEl && REFUND[refundEl.value] ? refundEl.value : null,
      online_url: onlineEl ? httpsUrl(onlineEl.value) : null
    };
  }
  var api = { AGE: AGE, REFUND: REFUND, httpsUrl: httpsUrl, parse: parse, line: line, render: render, supported: supported, load: load, check: check, delivery: delivery, fromForm: fromForm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilEventPolicies = api;
})(typeof window !== 'undefined' ? window : globalThis);
