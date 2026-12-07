// connect-onboard, NEXT version (supabase/functions/connect-onboard/connect.mjs; production still runs the older v52).
// Fake Supabase + fake Stripe, no network: an unexpected URL fails the test.
// Run: node --test assets/js/connect-onboard-next.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleOnboard, isStaleAccount, corsHeaders } from '../../supabase/functions/connect-onboard/connect.mjs';
import { corsHeaders as statusCors } from '../../supabase/functions/connect-status/status.mjs';

const SUPA = 'https://db.example.co';
const UID = '6f1c2f0e-3b1a-4c8e-9d2a-0a1b2c3d4e5f';
const OLD = 'acct_1OldTestModeAcct';
const STRIPE_KEY = ['sk', 'live', 'UNITTESTONLY0001'].join('_');   // built at runtime: no key-shaped string in the repo
const SERVICE_KEY = 'unit-test-service-key-0002';
const ANON_KEY = 'unit-test-anon-key-0003';
const USER_JWT = 'unit-test-user-access-token-0004';
const RAW = 'RAW-STRIPE-TEXT-do-not-forward';
const ENV = { STRIPE_SECRET_KEY: STRIPE_KEY, SUPABASE_URL: SUPA, SUPABASE_ANON_KEY: ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, SITE_URL: 'https://keepitil.com' };

const J = (body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: { 'content-type': 'application/json' } });
const stripeErr = (status, code, param) => J({ error: { type: 'invalid_request_error', code, param, message: RAW + ' ' + STRIPE_KEY } }, status);
const LINK_OK = () => J({ object: 'account_link', url: 'https://connect.stripe.com/setup/e/abc123' });

// row = the caller's app_users row. link(n, accountId) answers the n-th account_links call; newAccount(n) the n-th POST /v1/accounts.
function world(o) {
  const w = { calls: [], row: o.row === undefined ? { handle: 'ray', stripe_account_id: null, payouts_enabled: false } : o.row, made: 0, links: 0 };
  w.fetch = async (url, init) => {
    const u = String(url), method = (init && init.method) || 'GET', headers = (init && init.headers) || {};
    const form = method === 'POST' && u.startsWith('https://api.stripe.com/') ? Object.fromEntries(new URLSearchParams(init.body)) : null;
    w.calls.push({ url: u, method, headers, body: init && init.body, form });
    if (u === SUPA + '/auth/v1/user') {
      if (o.auth) return o.auth();
      return J(o.user === undefined ? { id: UID, email: 'ray@example.com', is_anonymous: false } : o.user);
    }
    if (u.startsWith(SUPA + '/rest/v1/app_users?')) {
      const q = new URL(u).searchParams;
      if (method === 'GET') { if (o.lookup) return o.lookup(); return J(w.row && q.get('id') === 'eq.' + UID ? [w.row] : []); }
      if (method === 'PATCH') {
        if (o.patch) return o.patch();
        const hit = w.row && q.get('id') === 'eq.' + UID;
        if (hit) Object.assign(w.row, JSON.parse(init.body));
        return J(hit ? [{ id: UID }] : []);
      }
    }
    if (u === 'https://api.stripe.com/v1/accounts' && method === 'POST') { w.made++; return o.newAccount ? o.newAccount(w.made) : J({ id: 'acct_1FreshLive' + w.made, object: 'account' }); }
    if (u === 'https://api.stripe.com/v1/account_links' && method === 'POST') { w.links++; return o.link ? o.link(w.links, form.account) : LINK_OK(); }
    throw new Error('unexpected fetch in test: ' + method + ' ' + u);
  };
  w.of = (suffix) => w.calls.filter((c) => c.url === 'https://api.stripe.com' + suffix);
  w.writes = () => w.calls.filter((c) => c.method === 'PATCH');
  return w;
}
const SEEN = [];
async function call(w, o) {
  o = o || {};
  const headers = Object.assign({}, o.headers || {});
  if (o.jwt !== null) headers.authorization = 'Bearer ' + (o.jwt || USER_JWT);
  const res = await handleOnboard(new Request('https://fn.example.test/connect-onboard', { method: o.method || 'POST', headers }), o.env || ENV, w.fetch);
  const text = await res.text();
  SEEN.push(text);
  let body = null; try { body = JSON.parse(text); } catch (e) { body = null; }
  return { status: res.status, body, text, headers: res.headers };
}

test('a first-time organizer: one Express account with the same fields as the deployed v52 (plus supabase_uid), stored on their own row, then the onboarding link', async () => {
  const w = world({});
  const r = await call(w);
  assert.equal(r.status, 200); assert.deepEqual(r.body, { url: 'https://connect.stripe.com/setup/e/abc123' });
  // the row is read once, handle together with the account id, with the service key, by the uuid from the token
  const read = w.calls.find((c) => c.url.startsWith(SUPA + '/rest/') && c.method === 'GET');
  assert.equal(read.url, SUPA + '/rest/v1/app_users?id=eq.' + UID + '&select=handle,stripe_account_id');
  assert.equal(read.headers.apikey, SERVICE_KEY);
  // account creation
  assert.equal(w.made, 1);
  assert.deepEqual(w.of('/v1/accounts')[0].form, {
    type: 'express',
    country: 'US',
    email: 'ray@example.com',
    'capabilities[card_payments][requested]': 'true',
    'capabilities[transfers][requested]': 'true',
    'business_profile[name]': '@ray on KEEPITIL',
    'metadata[keepitil_handle]': 'ray',
    'metadata[keepitil_email]': 'ray@example.com',
    'metadata[supabase_uid]': UID,
  });
  assert.equal(w.of('/v1/accounts')[0].headers.Authorization, 'Bearer ' + STRIPE_KEY);
  // stored: the new id, and the flag reset to false (a new account is never payout-ready)
  assert.equal(w.writes().length, 1);
  assert.equal(new URL(w.writes()[0].url).searchParams.get('id'), 'eq.' + UID);
  assert.deepEqual(JSON.parse(w.writes()[0].body), { stripe_account_id: 'acct_1FreshLive1', payouts_enabled: false });
  assert.equal(w.writes()[0].headers.apikey, SERVICE_KEY);
  // link: for that account, back to the create-event payouts panel
  assert.equal(w.links, 1);
  assert.deepEqual(w.of('/v1/account_links')[0].form, { account: 'acct_1FreshLive1', type: 'account_onboarding', refresh_url: 'https://keepitil.com/create-event?payouts=retry', return_url: 'https://keepitil.com/create-event?payouts=done' });
});

test('no handle: the business name falls back to "KEEPITIL creator" and no empty metadata is sent', async () => {
  const w = world({ row: { handle: null, stripe_account_id: null, payouts_enabled: false }, user: { id: UID } });
  assert.equal((await call(w)).status, 200);
  const form = w.of('/v1/accounts')[0].form;
  assert.equal(form['business_profile[name]'], 'KEEPITIL creator');
  assert.equal('metadata[keepitil_handle]' in form, false); assert.equal('metadata[keepitil_email]' in form, false); assert.equal('email' in form, false);
  assert.equal(form['metadata[supabase_uid]'], UID);
});

test('return and refresh URLs follow SITE_URL (default keepitil.com, trailing slash ignored) and always point at /create-event', async () => {
  for (const [site, base] of [[undefined, 'https://keepitil.com'], ['', 'https://keepitil.com'], ['https://www.keepitil.com/', 'https://www.keepitil.com'], ['https://staging.keepitil.com', 'https://staging.keepitil.com']]) {
    const w = world({ row: { handle: 'ray', stripe_account_id: OLD, payouts_enabled: false } });
    await call(w, { env: Object.assign({}, ENV, { SITE_URL: site }) });
    const form = w.of('/v1/account_links')[0].form;
    assert.equal(form.return_url, base + '/create-event?payouts=done'); assert.equal(form.refresh_url, base + '/create-event?payouts=retry');
  }
});

test('an organizer who already has a live account gets a link for THAT account: no new account, no write', async () => {
  const w = world({ row: { handle: 'ray', stripe_account_id: OLD, payouts_enabled: true } });
  const r = await call(w);
  assert.equal(r.status, 200); assert.equal(w.made, 0); assert.equal(w.writes().length, 0); assert.equal(w.links, 1);
  assert.equal(w.of('/v1/account_links')[0].form.account, OLD);
  assert.deepEqual(w.row, { handle: 'ray', stripe_account_id: OLD, payouts_enabled: true });
});

test('an anonymous session, a rejected token and a non-uuid user id are refused with 401 before any row read or Stripe call', async () => {
  for (const o of [{ user: { id: UID, is_anonymous: true, email: 'x@example.com' } }, { auth: () => J({ msg: 'bad jwt' }, 401) }, { user: { id: 'user-1' } }, { user: {} }]) {
    const w = world(o);
    const r = await call(w);
    assert.equal(r.status, 401); assert.deepEqual(r.body, { error: 'not_authenticated' });
    assert.equal(w.calls.length, 1); assert.equal(w.made, 0);
  }
  const none = world({});
  const r = await call(none, { jwt: null });
  assert.equal(r.status, 401); assert.equal(none.calls.length, 0);
  // NEGATIVE CONTROL: is_anonymous false goes through
  const ok = world({ user: { id: UID, is_anonymous: false } });
  assert.equal((await call(ok)).status, 200);
});

test('STALE stored account: the link is refused as invalid/missing, so ONE fresh account is created and stored with the flag off, and the link is retried exactly once', async () => {
  const stale = [[403, 'account_invalid', undefined], [404, 'resource_missing', undefined], [404, 'account_invalid', undefined], [403, 'resource_missing', 'account'], [400, 'resource_missing', 'account']];
  for (const [status, code, param] of stale) {
    const w = world({ row: { handle: 'ray', stripe_account_id: OLD, payouts_enabled: true }, link: (n, acct) => (acct === OLD ? stripeErr(status, code, param) : LINK_OK()) });
    const r = await call(w);
    const name = status + ' ' + code;
    assert.equal(r.status, 200, name); assert.deepEqual(r.body, { url: 'https://connect.stripe.com/setup/e/abc123' });
    assert.equal(w.made, 1, name + ': exactly one new account'); assert.equal(w.links, 2, name + ': first try + exactly one retry');
    assert.deepEqual(w.of('/v1/account_links').map((c) => c.form.account), [OLD, 'acct_1FreshLive1']);
    assert.deepEqual(w.row, { handle: 'ray', stripe_account_id: 'acct_1FreshLive1', payouts_enabled: false }, name + ': new id stored, flag off');
    assert.equal(w.of('/v1/accounts')[0].form['metadata[supabase_uid]'], UID);
  }
});

test('the retry happens once: a second refusal, or a refusal for an account created in this same call, ends in stripe_error with no further account', async () => {
  const always = world({ row: { handle: 'ray', stripe_account_id: OLD, payouts_enabled: true }, link: () => stripeErr(403, 'account_invalid') });
  const a = await call(always);
  assert.equal(a.status, 502); assert.deepEqual(a.body, { error: 'stripe_error' });
  assert.equal(always.made, 1); assert.equal(always.links, 2);

  const fresh = world({ row: { handle: 'ray', stripe_account_id: null, payouts_enabled: false }, link: () => stripeErr(404, 'resource_missing') });
  const b = await call(fresh);
  assert.equal(b.status, 502); assert.deepEqual(b.body, { error: 'stripe_error' });
  assert.equal(fresh.made, 1, 'no second account'); assert.equal(fresh.links, 1, 'no retry for an account we just made');
});

test('every OTHER Stripe failure is not "stale": no account is created, nothing is written, the stored account stays', async () => {
  const others = {
    'bad key 401': () => stripeErr(401, 'api_key_invalid'),
    '401 that names the stale code': () => stripeErr(401, 'account_invalid'),
    'rate limit 429': () => stripeErr(429, 'rate_limit'),
    '429 resource_missing': () => stripeErr(429, 'resource_missing', 'account'),
    'outage 500': () => stripeErr(500, undefined),
    '500 account_invalid': () => stripeErr(500, 'account_invalid'),
    'outage html': () => new Response('<html>bad gateway</html>', { status: 502 }),
    'network': () => { throw new TypeError('fetch failed'); },
    '400 other code': () => stripeErr(400, 'parameter_invalid_empty', 'account'),
    '400 resource_missing about another parameter': () => stripeErr(400, 'resource_missing', 'collection_options'),
    '400 account_invalid': () => stripeErr(400, 'account_invalid', 'account'),
    '403 other code': () => stripeErr(403, 'platform_api_key_expired'),
    '404 no code': () => J({ error: { message: RAW } }, 404),
    '200 without a usable url': () => J({ url: 'https://evil.example/setup' }),
    '200 not JSON': () => new Response('ok', { status: 200 }),
  };
  for (const [name, link] of Object.entries(others)) {
    const w = world({ row: { handle: 'ray', stripe_account_id: OLD, payouts_enabled: true }, link });
    const r = await call(w);
    assert.equal(r.status, 502, name); assert.deepEqual(r.body, { error: 'stripe_error' }, name);
    assert.equal(w.made, 0, name + ': no new account'); assert.equal(w.links, 1, name + ': no retry'); assert.equal(w.writes().length, 0, name + ': no write');
    assert.deepEqual(w.row, { handle: 'ray', stripe_account_id: OLD, payouts_enabled: true }, name);
  }
  // the pure rule
  assert.equal(isStaleAccount(403, { error: { code: 'account_invalid' } }), true);
  assert.equal(isStaleAccount(400, { error: { code: 'resource_missing', param: 'account' } }), true);
  for (const [s, b] of [[400, { error: { code: 'resource_missing' } }], [400, { error: { code: 'resource_missing', param: 'type' } }], [401, { error: { code: 'account_invalid' } }], [0, null], [403, {}], [200, { error: { code: 'account_invalid' } }]]) assert.equal(isStaleAccount(s, b), false, s + ' ' + JSON.stringify(b));
});

test('a row that cannot be read, or does not exist, stops before Stripe: no second account is ever created on a guess', async () => {
  for (const lookup of [() => J({ message: 'boom' }, 500), () => { throw new Error('offline'); }, () => J({ not: 'rows' })]) {
    const w = world({ lookup });
    const r = await call(w);
    assert.equal(r.status, 502); assert.deepEqual(r.body, { error: 'lookup_failed' }); assert.equal(w.made, 0); assert.equal(w.links, 0);
  }
  const noRow = world({ row: null });
  const r = await call(noRow);
  assert.equal(r.status, 409); assert.deepEqual(r.body, { error: 'no_profile' }); assert.equal(noRow.made, 0);
});

test('account creation or storing that fails ends with a short code and no onboarding link', async () => {
  for (const newAccount of [() => stripeErr(400, 'parameter_invalid'), () => stripeErr(401, 'api_key_invalid'), () => { throw new Error('offline'); }, () => J({ id: 'not-an-account-id' }), () => J({})]) {
    const w = world({ newAccount });
    const r = await call(w);
    assert.equal(r.status, 502); assert.deepEqual(r.body, { error: 'stripe_error' }); assert.equal(w.writes().length, 0); assert.equal(w.links, 0);
  }
  for (const patch of [() => J({ message: RAW }, 500), () => J([]), () => { throw new Error('offline'); }, () => new Response('', { status: 200 })]) {
    const w = world({ patch });
    const r = await call(w);
    assert.equal(r.status, 502); assert.deepEqual(r.body, { error: 'store_failed' }); assert.equal(w.links, 0, 'no link for an account the row does not remember');
  }
});

test('a stored value that is not an account id is treated as "no account": it is never sent to Stripe', async () => {
  const w = world({ row: { handle: 'ray', stripe_account_id: 'acct_x&type=custom', payouts_enabled: true } });
  const r = await call(w);
  assert.equal(r.status, 200); assert.equal(w.made, 1);
  assert.deepEqual(w.of('/v1/account_links').map((c) => c.form.account), ['acct_1FreshLive1']);
  assert.deepEqual(w.row, { handle: 'ray', stripe_account_id: 'acct_1FreshLive1', payouts_enabled: false });
});

test('configuration, method and CORS: 503 codes, 405, a 204 preflight, and the same origin rule and header list as connect-status', async () => {
  for (const [over, code] of [[{ STRIPE_SECRET_KEY: '' }, 'stripe_not_configured'], [{ SUPABASE_URL: '' }, 'supabase_not_configured'], [{ SUPABASE_ANON_KEY: '' }, 'supabase_not_configured'], [{ SUPABASE_SERVICE_ROLE_KEY: '' }, 'supabase_not_configured']]) {
    const w = world({});
    const r = await call(w, { env: Object.assign({}, ENV, over) });
    assert.equal(r.status, 503); assert.deepEqual(r.body, { error: code }); assert.equal(w.calls.length, 0);
  }
  const w = world({});
  assert.equal((await call(w, { method: 'GET' })).status, 405);
  const pre = await call(w, { method: 'OPTIONS', jwt: null, headers: { origin: 'https://www.keepitil.com' } });
  assert.equal(pre.status, 204); assert.equal(pre.text, ''); assert.equal(w.calls.length, 0);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'https://www.keepitil.com');
  assert.equal(pre.headers.get('access-control-allow-headers'), 'authorization, content-type, apikey, x-client-info');
  for (const origin of ['https://keepitil.com', 'https://www.keepitil.com', 'https://evil.example', 'http://keepitil.com', '']) {
    const req = new Request('https://x.test/', { headers: origin ? { origin } : {} });
    assert.deepEqual(corsHeaders(req), statusCors(req), origin);
    assert.equal(corsHeaders(req)['access-control-allow-origin'], origin === 'https://www.keepitil.com' ? origin : 'https://keepitil.com');
  }
  const err = await call(world({ link: () => stripeErr(500) , row: { handle: 'ray', stripe_account_id: OLD, payouts_enabled: false } }), { headers: { origin: 'https://evil.example' } });
  assert.equal(err.status, 502); assert.equal(err.headers.get('access-control-allow-origin'), 'https://keepitil.com'); assert.equal(err.headers.get('vary'), 'Origin');
});

test('an unexpected exception answers a generic 500', async () => {
  const w = world({});
  const req = { method: 'POST', headers: { get: (k) => { if (k === 'origin') return ''; throw new Error('boom ' + RAW); } } };
  const res = await handleOnboard(req, ENV, w.fetch);
  const text = await res.text(); SEEN.push(text);
  assert.equal(res.status, 500); assert.deepEqual(JSON.parse(text), { error: 'server_error' });
});

test('LEAKS: no response body holds the Stripe key, the service key, the caller token, Stripe\'s raw text or an exception text', () => {
  const leaks = (text) => [STRIPE_KEY, SERVICE_KEY, ANON_KEY, USER_JWT, RAW, 'boom', 'Error', 'fetch failed'].filter((s) => text.includes(s));
  assert.equal(SEEN.length >= 50, true, 'the scan covers the branches (' + SEEN.length + ' responses)');
  for (const text of SEEN) assert.deepEqual(leaks(text), [], text);
  // NEGATIVE CONTROL: what the deployed v52 does (500 {error: String(e)}) with the fake Stripe's message is caught by the same detector
  assert.deepEqual(leaks(JSON.stringify({ error: String(new Error(RAW + ' ' + STRIPE_KEY)) })), [STRIPE_KEY, RAW, 'Error']);
});
