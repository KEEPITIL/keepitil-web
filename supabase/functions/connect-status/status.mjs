// connect-status: asks Stripe whether the signed-in organizer's connected account can take payments and
// receive payouts, and stores the answer on app_users.payouts_enabled. NOT deployed by merging the site.
// See DEPLOY.md in this folder. Pure module: env and fetch are injected, so node:test can run every branch.
//
// Why it exists: create-checkout only sells a paid ticket when the event owner's row has a stripe_account_id
// AND payouts_enabled = true. Members cannot write that flag (trigger kil_block_payout_columns, and
// mark_payouts_enabled() is not executable by anon or authenticated). This function is the server-side writer:
// the caller can only ever refresh THEIR OWN row, and the value comes from Stripe, never from the request.
//
// Required secrets (function environment only, never the browser):
//   STRIPE_SECRET_KEY            platform secret key with Connect enabled
//   SUPABASE_URL                 injected by Supabase
//   SUPABASE_ANON_KEY            injected by Supabase (only to resolve the caller from their own token)
//   SUPABASE_SERVICE_ROLE_KEY    injected by Supabase (reads and writes the caller's own app_users row)
//
// Answers (JSON):
//   200 { state: 'not_connected' }                          no stored account: no Stripe call, no write
//   200 { state: 'not_connected', stale: true }             the stored account is not this platform's (flag forced to false)
//   200 { state: 'connected' | 'needs_action', due, disabled_reason [, dashboard_url] [, summary] }
//       body { action: 'summary' } adds summary = { available, pending, payouts[<=5] } read from Stripe for the caller's own account (G14)
//   401 { error: 'not_authenticated' }                      no session, a bad session, or an anonymous session
//   502 { error: 'stripe_unavailable' }                     Stripe 401 / 429 / 5xx / network / unreadable body: NOTHING is written
//   502 { error: 'write_failed' | 'lookup_failed' | 'auth_unavailable' }
//   503 { error: 'stripe_not_configured' | 'supabase_not_configured' }
// The Stripe key, the service key, Stripe's own error text and the account id are never put in a response.

const SITE_ORIGINS = ['https://keepitil.com', 'https://www.keepitil.com'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT_RE = /^acct_[A-Za-z0-9]{1,64}$/;
const STALE_CODES = ['account_invalid', 'resource_missing'];
const STRIPE_API = 'https://api.stripe.com';

export function corsHeaders(req) {
  const origin = String((req && req.headers && req.headers.get('origin')) || '');
  return {
    'access-control-allow-origin': SITE_ORIGINS.indexOf(origin) >= 0 ? origin : SITE_ORIGINS[0],
    'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    'vary': 'Origin',
  };
}

// https on stripe.com's own hosts only (connect.stripe.com today). Anything else is dropped, never passed on.
export function stripeUrl(value) {
  if (typeof value !== 'string' || !value) return null;
  let u;
  try { u = new URL(value); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  return /\.stripe\.com$/.test(u.hostname.toLowerCase()) ? u.href : null;
}

// Stripe says this account does not exist for the platform key: 403 or 404 with one of the two codes. Nothing else counts.
export function isStaleAccount(status, body) {
  const code = body && body.error && body.error.code;
  return (status === 403 || status === 404) && STALE_CODES.indexOf(code) >= 0;
}

const CUR_RE = /^[a-z]{3}$/;
const PAYOUT_STATES = ['paid', 'pending', 'in_transit', 'canceled', 'failed'];
const money = (list) => (Array.isArray(list) ? list : [])
  .filter((m) => m && Number.isInteger(m.amount) && CUR_RE.test(String(m.currency || '')))
  .slice(0, 6).map((m) => ({ amount: m.amount, currency: m.currency }));
// Stripe balance + payouts list -> only amounts, currencies, payout status and dates. No ids, bank details, descriptors or Stripe text.
export function payoutSummary(balance, payouts) {
  if (!balance || balance.object !== 'balance' || !payouts || payouts.object !== 'list' || !Array.isArray(payouts.data)) return null;
  return {
    available: money(balance.available),
    pending: money(balance.pending),
    payouts: payouts.data.filter((p) => p && p.object === 'payout' && Number.isInteger(p.amount) && CUR_RE.test(String(p.currency || '')))
      .slice(0, 5).map((p) => ({
        amount: p.amount, currency: p.currency,
        status: PAYOUT_STATES.indexOf(p.status) >= 0 ? p.status : 'pending',
        arrival: Number.isInteger(p.arrival_date) ? p.arrival_date : null,
      })),
  };
}

export async function handleStatus(req, env, fetchImpl) {
  const cors = corsHeaders(req);
  const json = function (body, status) {
    return new Response(JSON.stringify(body), { status: status, headers: Object.assign({ 'content-type': 'application/json', 'cache-control': 'no-store' }, cors) });
  };
  try {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    const jwt = String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!jwt) return json({ error: 'not_authenticated' }, 401);
    if (!env || !env.STRIPE_SECRET_KEY) return json({ error: 'stripe_not_configured' }, 503);
    if (!/^(sk|rk)_live_/.test(String(env.STRIPE_SECRET_KEY))) return json({ error: 'config_not_live' }, 503);   // live only: no test mode anywhere
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: 'supabase_not_configured' }, 503);
    const fetchFn = fetchImpl || fetch;

    // The only thing read from the request body is the optional action. A missing or unreadable body means "no action".
    let action = '';
    try { const b = JSON.parse((await req.text()) || '{}'); if (b && (b.action === 'dashboard' || b.action === 'summary')) action = b.action; } catch (e) { action = ''; }

    // 1. Who is calling: resolved by Supabase Auth from the caller's own token.
    let user = null;
    try {
      const userRes = await fetchFn(env.SUPABASE_URL + '/auth/v1/user', { headers: { Authorization: 'Bearer ' + jwt, apikey: env.SUPABASE_ANON_KEY } });
      if (userRes.status >= 500) return json({ error: 'auth_unavailable' }, 502);
      if (!userRes.ok) return json({ error: 'not_authenticated' }, 401);
      user = await userRes.json();
    } catch (e) { return json({ error: 'auth_unavailable' }, 502); }
    const uid = user && typeof user.id === 'string' ? user.id : '';
    if (!UUID_RE.test(uid) || user.is_anonymous === true) return json({ error: 'not_authenticated' }, 401);

    // 2. The caller's OWN row. The id in the URL is the validated uuid from step 1, never anything from the request.
    const service = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY };
    let row = null;
    try {
      const lookup = await fetchFn(env.SUPABASE_URL + '/rest/v1/app_users?id=eq.' + uid + '&select=handle,stripe_account_id,payouts_enabled', { headers: service });
      if (!lookup.ok) return json({ error: 'lookup_failed' }, 502);
      const rows = await lookup.json();
      if (!Array.isArray(rows)) return json({ error: 'lookup_failed' }, 502);
      row = rows[0] || null;
    } catch (e) { return json({ error: 'lookup_failed' }, 502); }
    const stored = !!(row && row.payouts_enabled === true);
    const accountId = row && typeof row.stripe_account_id === 'string' ? row.stripe_account_id : '';
    if (!accountId) return json({ state: 'not_connected' }, 200);

    // Stores the flag for this user and this account only, and confirms the row now holds the value.
    // The stripe_account_id filter means a row whose account changed in the meantime is left alone.
    const setFlag = async function (value) {
      try {
        const res = await fetchFn(env.SUPABASE_URL + '/rest/v1/app_users?id=eq.' + uid + '&stripe_account_id=eq.' + encodeURIComponent(accountId) + '&select=id,payouts_enabled', {
          method: 'PATCH',
          headers: Object.assign({ 'Content-Type': 'application/json', Prefer: 'return=representation' }, service),
          body: JSON.stringify({ payouts_enabled: value }),
        });
        if (!res.ok) return false;
        const out = await res.json();
        return Array.isArray(out) && out.length === 1 && out[0] && out[0].payouts_enabled === value;
      } catch (e) { return false; }
    };
    const staleAnswer = async function () {
      if (stored && !(await setFlag(false))) return json({ error: 'write_failed' }, 502);
      return json({ state: 'not_connected', stale: true }, 200);
    };
    // A stored value that is not an account id can never be paid out to: same answer as an account Stripe does not know.
    if (!ACCOUNT_RE.test(accountId)) return staleAnswer();

    // 3. Ask Stripe. Only a readable answer about THIS account may change the flag.
    let status = 0, account = null;
    try {
      const res = await fetchFn(STRIPE_API + '/v1/accounts/' + accountId, { headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY } });
      status = res.status;
      account = await res.json();
    } catch (e) { return json({ error: 'stripe_unavailable' }, 502); }
    if (isStaleAccount(status, account)) return staleAnswer();
    if (status === 200 && account && account.id === accountId && account.deleted === true) return staleAnswer();   // a deleted account cannot be finished either
    if (status !== 200 || !account || typeof account !== 'object' || account.id !== accountId) return json({ error: 'stripe_unavailable' }, 502);

    const ready = account.charges_enabled === true && account.payouts_enabled === true && account.details_submitted === true;
    const reqs = account.requirements && typeof account.requirements === 'object' ? account.requirements : {};
    const reason = typeof reqs.disabled_reason === 'string' && /^[a-z0-9_.]{1,80}$/i.test(reqs.disabled_reason) ? reqs.disabled_reason : null;
    const answer = { state: ready ? 'connected' : 'needs_action', due: Array.isArray(reqs.currently_due) ? reqs.currently_due.length : 0, disabled_reason: reason };
    // The answer is built first, so the write below is the last thing that can fail before it is sent.
    if (stored !== ready && !(await setFlag(ready))) return json({ error: 'write_failed' }, 502);

    // 4. Optional: a one-time link to the organizer's own Stripe Express dashboard. Only for a ready account; a failure just leaves it out.
    if (action === 'dashboard' && ready) {
      try {
        const res = await fetchFn(STRIPE_API + '/v1/accounts/' + accountId + '/login_links', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: '',
        });
        if (res.ok) { const link = await res.json(); const url = stripeUrl(link && link.url); if (url) answer.dashboard_url = url; }
      } catch (e) { /* no link this time */ }
    }
    // 5. Optional (G14): read-only balance + the last 5 payouts of the caller's OWN connected account (Stripe-Account = the stored id from
    //    step 2, never the request). Two GETs, nothing is created or moved. Either one failing leaves the whole summary out.
    if (action === 'summary') {
      try {
        const h = { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'Stripe-Account': accountId };
        const [bal, pay] = await Promise.all([
          fetchFn(STRIPE_API + '/v1/balance', { headers: h }),
          fetchFn(STRIPE_API + '/v1/payouts?limit=5', { headers: h }),
        ]);
        if (bal.ok && pay.ok) { const s = payoutSummary(await bal.json(), await pay.json()); if (s) answer.summary = s; }
      } catch (e) { /* no summary this time */ }
    }
    return json(answer, 200);
  } catch (e) {
    return json({ error: 'server_error' }, 500);
  }
}
