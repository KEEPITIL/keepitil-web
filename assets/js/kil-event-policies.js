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
  /* the event page: ask for this slug's policies and paint them; any failure leaves el hidden */
  function load(sb, slug, el) {
    return new Promise(function (resolve) {
      try {
        Promise.resolve(sb.rpc('get_event_policies', { p_slug: slug })).then(function (r) {
          var p = r && !r.error ? parse(r.data) : null; render(el, p); resolve(p);
        }, function () { resolve(null); });
      } catch (e) { resolve(null); }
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
  var api = { AGE: AGE, REFUND: REFUND, httpsUrl: httpsUrl, parse: parse, line: line, render: render, supported: supported, load: load, fromForm: fromForm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilEventPolicies = api;
})(typeof window !== 'undefined' ? window : globalThis);
