/* KEEPITIL payouts state (create-event payouts panel + dashboard Promote bar). Asks the connect-status Edge Function, which asks Stripe and stores
   app_users.payouts_enabled on the server. The browser never writes that flag and never decides it.
   status() resolves to { state, due, dashboardUrl } when the function answered with a known state, or to null when there is no usable answer (the function
   is not deployed yet = 404, a network error, a 5xx, a 401, an unexpected body). null means "keep what the page already shows" (the stored flag). It never rejects.
   SENT: the signed-in user's own access token as Authorization, plus the public anon key as apikey. Signed out or an anonymous session: nothing is sent.
   The anon key is never sent as the bearer. A dashboard link is passed on only when it is an https stripe.com address. */
(function (root) {
  'use strict';
  var PROJECT = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
  var STATES = ['connected', 'needs_action', 'not_connected'];

  /* https on a stripe.com host (connect.stripe.com today); anything else -> null */
  function stripeUrl(value) {
    if (typeof value !== 'string' || !value) return null;
    var u;
    try { u = new URL(value); } catch (e) { return null; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    return /\.stripe\.com$/.test(u.hostname.toLowerCase()) ? u.href : null;
  }

  /* the function's JSON -> { state, due, dashboardUrl } or null */
  function parse(d) {
    if (!d || typeof d !== 'object' || STATES.indexOf(d.state) < 0) return null;
    var due = typeof d.due === 'number' && d.due > 0 && isFinite(d.due) ? Math.floor(d.due) : 0;
    var out = { state: d.state, due: due, dashboardUrl: d.state === 'connected' ? stripeUrl(d.dashboard_url) : null };
    var sum = d.state !== 'not_connected' ? parseSummary(d.summary) : null;
    if (sum) out.summary = sum;
    return out;
  }
  /* G14: { available, pending, payouts } from connect-status (action 'summary') -> the same shape, every field re-checked; null when unusable */
  var PAYOUT_STATES = ['paid', 'pending', 'in_transit', 'canceled', 'failed'];
  function money(list) {
    return (Array.isArray(list) ? list : []).filter(function (m) { return m && typeof m.amount === 'number' && isFinite(m.amount) && Math.floor(m.amount) === m.amount && /^[a-z]{3}$/.test(String(m.currency || '')); })
      .slice(0, 6).map(function (m) { return { amount: m.amount, currency: m.currency }; });
  }
  function parseSummary(s) {
    if (!s || typeof s !== 'object' || !Array.isArray(s.payouts)) return null;
    return {
      available: money(s.available), pending: money(s.pending),
      payouts: s.payouts.filter(function (p) { return money([p]).length === 1; }).slice(0, 5).map(function (p) {
        return { amount: p.amount, currency: p.currency, status: PAYOUT_STATES.indexOf(p.status) >= 0 ? p.status : 'pending', arrival: typeof p.arrival === 'number' && isFinite(p.arrival) ? p.arrival : null };
      })
    };
  }
  /* 1234, 'usd' -> '$12.34'; zero-decimal currencies (jpy, krw, …) are not divided */
  var ZERO_DEC = ['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf'];
  function fmtMoney(amount, currency) {
    var c = String(currency || 'usd').toLowerCase(), v = ZERO_DEC.indexOf(c) >= 0 ? amount : amount / 100;
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: c.toUpperCase() }).format(v); } catch (e) { return v.toFixed(2) + ' ' + c.toUpperCase(); }
  }
  /* payout status -> plain words */
  var PAYOUT_WORDS = { paid: 'Paid', pending: 'Pending', in_transit: 'On the way', canceled: 'Canceled', failed: 'Failed' };

  function status(opts) {
    var o = opts || {};
    return new Promise(function (resolve) {
      var none = function () { resolve(null); };
      try {
        var sb = o.sb, f = o.fetch || root.fetch;
        var base = String(o.url || PROJECT).replace(/\/+$/, '');
        var key = String(o.key || (sb && sb.supabaseKey) || '');
        if (!sb || !sb.auth || !sb.auth.getSession || !f || !key || !/^https:\/\/[^/]+$/.test(base)) { none(); return; }
        Promise.resolve(sb.auth.getSession()).then(function (r) {
          var s = r && r.data && r.data.session;
          var token = s && s.access_token;
          if (!token || typeof token !== 'string' || token === key) return null;      /* signed out; and the anon key is never a bearer */
          if (!s.user || !s.user.id || s.user.is_anonymous === true) return null;      /* an anonymous session cannot hold payouts */
          return Promise.resolve(f(base + '/functions/v1/connect-status', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token, apikey: key, 'Content-Type': 'application/json' },
            body: JSON.stringify(o.action === 'dashboard' || o.action === 'summary' ? { action: o.action } : {})
          })).then(function (res) {
            if (!res || !res.ok) return null;
            return Promise.resolve(res.json()).then(parse);
          });
        }).then(function (v) { resolve(v || null); }, none);
      } catch (e) { none(); }
    });
  }

  /* What the panel shows: Stripe's answer when there is one, else the stored flag (today's behaviour). */
  function view(stored, answer) {
    if (answer && STATES.indexOf(answer.state) >= 0) return answer.state;
    return stored === true ? 'connected' : 'not_connected';
  }
  /* '?payouts=done' | '?payouts=retry' on the way back from Stripe -> 'done' | 'retry'; anything else -> '' */
  function returned(search) {
    var v = '';
    try { v = new URLSearchParams(String(search || '')).get('payouts') || ''; } catch (e) { v = ''; }
    return v === 'done' || v === 'retry' ? v : '';
  }
  /* Ask Stripe when the organizer just came back from it, or when the stored flag does not say "connected" yet. */
  function shouldCheck(search, stored) { return returned(search) !== '' || stored !== true; }
  /* path + query + hash of href without the payouts parameter (for history.replaceState); null when there is nothing to remove */
  function withoutParam(href) {
    try {
      var u = new URL(String(href));
      if (!u.searchParams.has('payouts')) return null;
      u.searchParams.delete('payouts');
      return u.pathname + u.search + u.hash;
    } catch (e) { return null; }
  }

  var api = { status: status, parse: parse, parseSummary: parseSummary, fmtMoney: fmtMoney, PAYOUT_WORDS: PAYOUT_WORDS, stripeUrl: stripeUrl, view: view, returned: returned, shouldCheck: shouldCheck, withoutParam: withoutParam, STATES: STATES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilPayouts = api;
})(typeof window !== 'undefined' ? window : globalThis);
