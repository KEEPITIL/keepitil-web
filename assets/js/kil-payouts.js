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
    return { state: d.state, due: due, dashboardUrl: d.state === 'connected' ? stripeUrl(d.dashboard_url) : null };
  }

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
            body: JSON.stringify(o.action === 'dashboard' ? { action: 'dashboard' } : {})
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

  var api = { status: status, parse: parse, stripeUrl: stripeUrl, view: view, returned: returned, shouldCheck: shouldCheck, withoutParam: withoutParam, STATES: STATES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilPayouts = api;
})(typeof window !== 'undefined' ? window : globalThis);
