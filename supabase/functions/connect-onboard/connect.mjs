// Stripe Connect Express onboarding, NEXT version. NOT deployed by merging the site (production still runs the older v52).
// Deploy (needs a GO and live secrets): supabase functions deploy connect-onboard --project-ref ovmqtzjfpzrbzrlkxwgw
// Required secrets, set in the Supabase function environment, never in the browser:
//   STRIPE_SECRET_KEY            platform secret key with Connect enabled
//   SUPABASE_URL                 injected by Supabase
//   SUPABASE_ANON_KEY            injected by Supabase
//   SUPABASE_SERVICE_ROLE_KEY    injected by Supabase, reads the caller's own row and stores stripe_account_id
//   SITE_URL                     optional, defaults to https://keepitil.com
// CORS allows authorization, content-type, apikey and x-client-info from keepitil.com (same rule as connect-status).
// The pages still send Authorization only, which also works against the deployed v52.
//
// What changed against the first scaffold:
//   - an anonymous session is refused;
//   - a new account carries the same fields as the deployed v52 (email, business name, keepitil_handle, keepitil_email) plus supabase_uid;
//   - a stored account that Stripe no longer knows (a test-mode id under a live key) is replaced ONCE by a fresh one;
//   - a new account id always resets payouts_enabled to false (connect-status sets it back to true from Stripe);
//   - the organizer returns to /create-event, where the payouts panel asks connect-status for the real state;
//   - the browser only ever gets a short error code, never Stripe's message or an exception text.

const SITE_ORIGINS = ['https://keepitil.com', 'https://www.keepitil.com'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT_RE = /^acct_[A-Za-z0-9]{1,64}$/;
const STALE_CODES = ['account_invalid', 'resource_missing'];

export function corsHeaders(req) {
  const origin = String((req && req.headers && req.headers.get('origin')) || '');
  return {
    'access-control-allow-origin': SITE_ORIGINS.indexOf(origin) >= 0 ? origin : SITE_ORIGINS[0],
    'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    'vary': 'Origin',
  };
}

// Stripe says the account in this request does not exist for the platform key. 403 or 404 with one of the two codes
// (the shape seen on GET /v1/accounts/<id>), or 400 resource_missing that names the `account` parameter (Stripe's
// usual shape when an id in a POST body is unknown). Every other failure is NOT stale: a bad key (401), a rate
// limit (429), an outage (5xx) or any other 400 must never replace an organizer's account.
export function isStaleAccount(status, body) {
  const err = body && body.error;
  const code = err && err.code;
  if ((status === 403 || status === 404) && STALE_CODES.indexOf(code) >= 0) return true;
  return status === 400 && code === 'resource_missing' && err.param === 'account';
}

function stripeUrl(value) {
  if (typeof value !== 'string' || !value) return null;
  let u;
  try { u = new URL(value); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  return /\.stripe\.com$/.test(u.hostname.toLowerCase()) ? u.href : null;
}

// POST a form to Stripe. Never throws: { ok, status, data }. status 0 = no readable answer.
async function stripeForm(fetchImpl, key, path, params) {
  const body = new URLSearchParams();
  Object.keys(params).forEach(function (k) { if (params[k] != null && params[k] !== '') body.set(k, String(params[k])); });
  try {
    const res = await fetchImpl('https://api.stripe.com' + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const data = await res.json();
    return { ok: res.ok && !!data && typeof data === 'object', status: res.status, data: data };
  } catch (e) {
    return { ok: false, status: 0, data: null };
  }
}

export async function handleOnboard(req, env, fetchImpl) {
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

    let user = null;
    try {
      const userRes = await fetchFn(env.SUPABASE_URL + '/auth/v1/user', { headers: { Authorization: 'Bearer ' + jwt, apikey: env.SUPABASE_ANON_KEY } });
      if (userRes.status >= 500) return json({ error: 'auth_unavailable' }, 502);
      if (!userRes.ok) return json({ error: 'not_authenticated' }, 401);
      user = await userRes.json();
    } catch (e) { return json({ error: 'auth_unavailable' }, 502); }
    const uid = user && typeof user.id === 'string' ? user.id : '';
    if (!UUID_RE.test(uid) || user.is_anonymous === true) return json({ error: 'not_authenticated' }, 401);
    const email = typeof user.email === 'string' ? user.email : '';

    // The caller's own row. A failed read stops here: guessing "no account yet" would create a second Stripe account and overwrite a good one.
    const service = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY };
    let row = null;
    try {
      const lookup = await fetchFn(env.SUPABASE_URL + '/rest/v1/app_users?id=eq.' + uid + '&select=handle,stripe_account_id', { headers: service });
      if (!lookup.ok) return json({ error: 'lookup_failed' }, 502);
      const rows = await lookup.json();
      if (!Array.isArray(rows)) return json({ error: 'lookup_failed' }, 502);
      row = rows[0] || null;
    } catch (e) { return json({ error: 'lookup_failed' }, 502); }
    if (!row) return json({ error: 'no_profile' }, 409);   // nowhere to store an account id: do not create one
    const handle = typeof row.handle === 'string' ? row.handle : '';
    const storedId = typeof row.stripe_account_id === 'string' && ACCOUNT_RE.test(row.stripe_account_id) ? row.stripe_account_id : '';

    // A new Express account, stored on the caller's row. A new account is never payout-ready, so the flag goes to false with it.
    // Returns { id } or { error }: 'stripe_error' when Stripe did not create one, 'store_failed' when the row did not take it.
    const createAndStore = async function () {
      const made = await stripeForm(fetchFn, env.STRIPE_SECRET_KEY, '/v1/accounts', {
        type: 'express',
        country: 'US',
        email: email,
        'capabilities[card_payments][requested]': 'true',
        'capabilities[transfers][requested]': 'true',
        'business_profile[name]': handle ? '@' + handle + ' on KEEPITIL' : 'KEEPITIL creator',
        'metadata[keepitil_handle]': handle,
        'metadata[keepitil_email]': email,
        'metadata[supabase_uid]': uid,
      });
      const id = made.ok && typeof made.data.id === 'string' && ACCOUNT_RE.test(made.data.id) ? made.data.id : '';
      if (!id) return { error: 'stripe_error' };
      try {
        const res = await fetchFn(env.SUPABASE_URL + '/rest/v1/app_users?id=eq.' + uid + '&select=id', {
          method: 'PATCH',
          headers: Object.assign({ 'Content-Type': 'application/json', Prefer: 'return=representation' }, service),
          body: JSON.stringify({ stripe_account_id: id, payouts_enabled: false }),
        });
        if (!res.ok) return { error: 'store_failed' };
        const out = await res.json();
        return Array.isArray(out) && out.length === 1 ? { id: id } : { error: 'store_failed' };
      } catch (e) { return { error: 'store_failed' }; }
    };
    const site = String(env.SITE_URL || 'https://keepitil.com').replace(/\/+$/, '');
    const linkFor = function (accountId) {
      return stripeForm(fetchFn, env.STRIPE_SECRET_KEY, '/v1/account_links', {
        account: accountId,
        type: 'account_onboarding',
        refresh_url: site + '/create-event?payouts=retry',
        return_url: site + '/create-event?payouts=done',
      });
    };

    let accountId = storedId;
    let fresh = false;
    if (!accountId) {
      const made = await createAndStore();
      if (!made.id) return json({ error: made.error }, 502);
      accountId = made.id;
      fresh = true;
    }
    let link = await linkFor(accountId);
    if (!link.ok && !fresh && isStaleAccount(link.status, link.data)) {
      // The stored account is not this platform's. Replace it and try the link exactly once more.
      const made = await createAndStore();
      if (!made.id) return json({ error: made.error }, 502);
      accountId = made.id;
      link = await linkFor(accountId);
    }
    const url = link.ok ? stripeUrl(link.data.url) : null;
    if (!url) return json({ error: 'stripe_error' }, 502);
    return json({ url: url }, 200);
  } catch (e) {
    return json({ error: 'server_error' }, 500);
  }
}
