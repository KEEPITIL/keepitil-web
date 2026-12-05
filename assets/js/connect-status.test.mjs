// connect-status Edge Function (supabase/functions/connect-status/status.mjs): every branch, with a fake Supabase and a fake Stripe.
// No network: the handler only ever sees the injected fetch, and an unexpected URL fails the test.
// Run: node --test assets/js/connect-status.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStatus, stripeUrl, isStaleAccount, corsHeaders } from '../../supabase/functions/connect-status/status.mjs';

const SUPA = 'https://db.example.co';
const UID = '6f1c2f0e-3b1a-4c8e-9d2a-0a1b2c3d4e5f';
const OTHER_UID = '11111111-2222-4333-8444-555555555555';
const ACCT = 'acct_1UnitTestAcct01';
// Built at runtime so no file in the repo holds a key-shaped string (tests/secret-guard.test.cjs scans test files too).
const STRIPE_KEY = ['sk', 'live', 'UNITTESTONLY0001'].join('_');
const SERVICE_KEY = 'unit-test-service-key-0002';
const ANON_KEY = 'unit-test-anon-key-0003';
const USER_JWT = 'unit-test-user-access-token-0004';
const RAW = 'RAW-STRIPE-TEXT-do-not-forward';
const ENV = { STRIPE_SECRET_KEY: STRIPE_KEY, SUPABASE_URL: SUPA, SUPABASE_ANON_KEY: ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

const J = (body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: { 'content-type': 'application/json' } });
const stripeErr = (status, code) => J({ error: { type: 'invalid_request_error', code: code, message: RAW + ' ' + STRIPE_KEY + ' ' + ACCT } }, status);
const account = (over) => Object.assign({ id: ACCT, object: 'account', charges_enabled: true, payouts_enabled: true, details_submitted: true, requirements: { currently_due: [], disabled_reason: null } }, over || {});

// One fake backend per test. row = the caller's app_users row (null = no row). stripe / login = what Stripe answers (a Response, or a function that may throw).
const BAL = { object: 'balance', available: [{ amount: 1234, currency: 'usd', source_types: { card: 1234 } }], pending: [{ amount: 55, currency: 'usd' }], livemode: true };
const PAYS = { object: 'list', has_more: false, data: [
  { id: 'po_SECRETID1', object: 'payout', amount: 5000, currency: 'usd', status: 'paid', arrival_date: 1764892800, destination: 'ba_BANKSECRET', statement_descriptor: RAW, failure_message: RAW },
  { id: 'po_SECRETID2', object: 'payout', amount: 700, currency: 'usd', status: 'weird_new_state', arrival_date: 'x' },
  { id: 'po_bad', object: 'payout', amount: 1.5, currency: 'usd', status: 'paid' },
] };
function world(o) {
  const w = { calls: [], row: o.row === undefined ? { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: false } : o.row };
  w.fetch = async (url, init) => {
    const u = String(url), method = (init && init.method) || 'GET', headers = (init && init.headers) || {};
    w.calls.push({ url: u, method, headers, body: init && init.body });
    if (u === SUPA + '/auth/v1/user') {
      if (o.auth) return o.auth();
      return J(o.user === undefined ? { id: UID, email: 'ray@example.com', is_anonymous: false } : o.user);
    }
    if (u.startsWith(SUPA + '/rest/v1/app_users?')) {
      const q = new URL(u).searchParams;
      if (method === 'GET') {
        if (o.lookup) return o.lookup();
        return J(w.row && q.get('id') === 'eq.' + UID ? [w.row] : []);
      }
      if (method === 'PATCH') {
        if (o.patch) return o.patch();
        const hit = w.row && q.get('id') === 'eq.' + UID && q.get('stripe_account_id') === 'eq.' + w.row.stripe_account_id;
        if (hit) Object.assign(w.row, JSON.parse(init.body));
        return J(hit ? [{ id: UID, payouts_enabled: w.row.payouts_enabled }] : []);
      }
    }
    if (u === 'https://api.stripe.com/v1/accounts/' + ACCT && method === 'GET') return typeof o.stripe === 'function' ? o.stripe() : (o.stripe || J(account()));
    if (u === 'https://api.stripe.com/v1/accounts/' + ACCT + '/login_links' && method === 'POST') return typeof o.login === 'function' ? o.login() : (o.login || J({ object: 'login_link', url: 'https://connect.stripe.com/express/abc123' }));
    if (u === 'https://api.stripe.com/v1/balance' && method === 'GET') return typeof o.balance === 'function' ? o.balance() : (o.balance || J(BAL));
    if (u === 'https://api.stripe.com/v1/payouts?limit=5' && method === 'GET') return typeof o.payouts === 'function' ? o.payouts() : (o.payouts || J(PAYS));
    throw new Error('unexpected fetch in test: ' + method + ' ' + u);
  };
  w.writes = () => w.calls.filter((c) => c.method !== 'GET' && c.url.startsWith(SUPA + '/rest/'));
  w.stripeCalls = () => w.calls.filter((c) => c.url.startsWith('https://api.stripe.com/'));
  return w;
}
const SEEN = [];   // every response body this file produced, for the leak test at the end
async function call(w, o) {
  o = o || {};
  const headers = Object.assign({}, o.headers || {});
  if (o.jwt !== null) headers.authorization = 'Bearer ' + (o.jwt || USER_JWT);
  const init = { method: o.method || 'POST', headers };
  if (o.body !== undefined) init.body = typeof o.body === 'string' ? o.body : JSON.stringify(o.body);
  const res = await handleStatus(new Request('https://fn.example.test/connect-status', init), o.env || ENV, w.fetch);
  const text = await res.text();
  SEEN.push(text);
  let body = null; try { body = JSON.parse(text); } catch (e) { body = null; }
  return { status: res.status, body, text, headers: res.headers };
}

test('no session: 401 before anything is fetched; a token Supabase Auth rejects: 401 and no row is read', async () => {
  const none = world({});
  const a = await call(none, { jwt: null });
  assert.equal(a.status, 401); assert.deepEqual(a.body, { error: 'not_authenticated' }); assert.equal(none.calls.length, 0);

  const bad = world({ auth: () => J({ msg: 'invalid JWT' }, 401) });
  const b = await call(bad);
  assert.equal(b.status, 401); assert.deepEqual(b.body, { error: 'not_authenticated' });
  assert.deepEqual(bad.calls.map((c) => c.url), [SUPA + '/auth/v1/user'], 'only the auth check ran');
  // the caller is resolved from THEIR token, with the anon key only as apikey
  assert.equal(bad.calls[0].headers.Authorization, 'Bearer ' + USER_JWT); assert.equal(bad.calls[0].headers.apikey, ANON_KEY);

  const down = world({ auth: () => J({}, 503) });
  const c = await call(down);
  assert.equal(c.status, 502); assert.deepEqual(c.body, { error: 'auth_unavailable' }); assert.equal(down.calls.length, 1);
  const offline = world({ auth: () => { throw new Error('socket ' + RAW); } });
  const d = await call(offline);
  assert.equal(d.status, 502); assert.deepEqual(d.body, { error: 'auth_unavailable' });
});

test('an anonymous session and a user id that is not a uuid are refused with 401, and nothing after the auth check runs', async () => {
  for (const user of [{ id: UID, is_anonymous: true }, { id: 'user-1' }, { id: UID + '&select=*' }, { id: 42 }, {}, null]) {
    const w = world({ user });
    const r = await call(w);
    assert.equal(r.status, 401, JSON.stringify(user)); assert.deepEqual(r.body, { error: 'not_authenticated' });
    assert.equal(w.calls.length, 1, 'no row lookup, no Stripe call');
  }
  // NEGATIVE CONTROL: the same world with a real signed-in user goes on to read the row and ask Stripe
  const ok = world({});
  const r = await call(ok);
  assert.equal(r.status, 200); assert.equal(ok.calls.length > 1, true);
});

test('missing configuration answers 503 with a short code and fetches nothing', async () => {
  const cases = [
    [{ STRIPE_SECRET_KEY: '' }, 'stripe_not_configured'],
    [{ SUPABASE_URL: '' }, 'supabase_not_configured'],
    [{ SUPABASE_ANON_KEY: '' }, 'supabase_not_configured'],
    [{ SUPABASE_SERVICE_ROLE_KEY: '' }, 'supabase_not_configured'],
  ];
  for (const [over, code] of cases) {
    const w = world({});
    const r = await call(w, { env: Object.assign({}, ENV, over) });
    assert.equal(r.status, 503, code); assert.deepEqual(r.body, { error: code }); assert.equal(w.calls.length, 0);
  }
});

test('only POST and OPTIONS: a preflight answers 204 with no body, anything else 405', async () => {
  const w = world({});
  const pre = await call(w, { method: 'OPTIONS', jwt: null });
  assert.equal(pre.status, 204); assert.equal(pre.text, ''); assert.equal(pre.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  const get = await call(w, { method: 'GET' });
  assert.equal(get.status, 405); assert.deepEqual(get.body, { error: 'method' });
  assert.equal(w.calls.length, 0);
});

test('no stored account (no row, null, empty): not_connected, no Stripe call, no write', async () => {
  for (const row of [null, { handle: 'ray', stripe_account_id: null, payouts_enabled: false }, { handle: 'ray', stripe_account_id: '', payouts_enabled: false }, { handle: 'ray', stripe_account_id: null, payouts_enabled: true }]) {
    const w = world({ row });
    const r = await call(w);
    assert.equal(r.status, 200); assert.deepEqual(r.body, { state: 'not_connected' });
    assert.equal(w.stripeCalls().length, 0); assert.equal(w.writes().length, 0);
  }
});

test('the row is the caller\'s own: read with the service key by the uuid from the token, and nothing in the request body can aim it elsewhere', async () => {
  const w = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: false } });
  const r = await call(w, { body: { user_id: OTHER_UID, id: OTHER_UID, stripe_account_id: 'acct_SomeoneElse001', payouts_enabled: true, action: 'dashboard' } });
  assert.equal(r.status, 200);
  const rest = w.calls.filter((c) => c.url.startsWith(SUPA + '/rest/'));
  assert.equal(rest.length, 2, 'one read, one write');
  assert.equal(rest[0].url, SUPA + '/rest/v1/app_users?id=eq.' + UID + '&select=handle,stripe_account_id,payouts_enabled');
  for (const c of rest) {
    assert.equal(c.headers.apikey, SERVICE_KEY); assert.equal(c.headers.Authorization, 'Bearer ' + SERVICE_KEY);
    assert.equal(new URL(c.url).searchParams.get('id'), 'eq.' + UID);
    assert.equal(c.url.includes(OTHER_UID), false); assert.equal(c.url.includes('acct_SomeoneElse001'), false);
  }
  assert.deepEqual(w.stripeCalls().map((c) => c.url), ['https://api.stripe.com/v1/accounts/' + ACCT, 'https://api.stripe.com/v1/accounts/' + ACCT + '/login_links']);
  for (const c of w.stripeCalls()) assert.equal(c.headers.Authorization, 'Bearer ' + STRIPE_KEY);
  assert.deepEqual(JSON.parse(rest[1].body), { payouts_enabled: true }, 'the written value is Stripe\'s, and only the flag is written');
});

test('a row that cannot be read answers 502 lookup_failed: no Stripe call, no write', async () => {
  for (const lookup of [() => J({ message: 'boom' }, 500), () => { throw new Error('offline'); }, () => J({ not: 'an array' }), () => new Response('<html>', { status: 200 })]) {
    const w = world({ lookup });
    const r = await call(w);
    assert.equal(r.status, 502); assert.deepEqual(r.body, { error: 'lookup_failed' });
    assert.equal(w.stripeCalls().length, 0); assert.equal(w.writes().length, 0);
  }
});

test('Stripe 401 / 429 / 5xx / network error / unreadable body / an unexpected body: 502 stripe_unavailable and NOTHING is written, whatever the stored flag', async () => {
  const answers = {
    'bad key 401': () => stripeErr(401, 'api_key_invalid'),
    'rate limit 429': () => stripeErr(429, 'rate_limit'),
    'outage 500': () => stripeErr(500, undefined),
    'outage 503 html': () => new Response('<html>Service Unavailable</html>', { status: 503 }),
    'network error': () => { throw new TypeError('fetch failed ' + RAW); },
    'not JSON on 200': () => new Response('ok', { status: 200 }),
    '200 but another account': () => J(account({ id: 'acct_AnotherAccount01' })),
    '200 with JSON null': () => J(null),
    '400 other': () => stripeErr(400, 'parameter_unknown'),
    '403 that is not about the account': () => stripeErr(403, 'platform_api_key_expired'),
    '404 with no code': () => J({ error: { message: RAW } }, 404),
    '400 resource_missing (not the 403/404 shape)': () => stripeErr(400, 'resource_missing'),
    '402 account_invalid (wrong status)': () => stripeErr(402, 'account_invalid'),
  };
  for (const [name, stripe] of Object.entries(answers)) {
    for (const stored of [true, false]) {
      const w = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: stored }, stripe });
      const r = await call(w);
      assert.equal(r.status, 502, name); assert.deepEqual(r.body, { error: 'stripe_unavailable' }, name);
      assert.equal(w.writes().length, 0, name + ': no write'); assert.equal(w.row.payouts_enabled, stored, name + ': flag untouched');
    }
  }
});

test('a stale stored account (403/404 + account_invalid/resource_missing): flag forced to false only when it was true, the id is kept, answer says stale', async () => {
  for (const [status, code] of [[403, 'account_invalid'], [404, 'resource_missing'], [403, 'resource_missing'], [404, 'account_invalid']]) {
    const was = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true }, stripe: () => stripeErr(status, code) });
    const a = await call(was);
    assert.equal(a.status, 200); assert.deepEqual(a.body, { state: 'not_connected', stale: true });
    assert.equal(was.writes().length, 1);
    assert.deepEqual(JSON.parse(was.writes()[0].body), { payouts_enabled: false }, 'the stored id is not cleared');
    const q = new URL(was.writes()[0].url).searchParams;
    assert.equal(q.get('id'), 'eq.' + UID); assert.equal(q.get('stripe_account_id'), 'eq.' + ACCT);
    assert.deepEqual(was.row, { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: false });

    const wasNot = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: false }, stripe: () => stripeErr(status, code) });
    const b = await call(wasNot);
    assert.deepEqual(b.body, { state: 'not_connected', stale: true });
    assert.equal(wasNot.writes().length, 0, 'already false: no write');
  }
  // the pure rule, with its negative controls
  assert.equal(isStaleAccount(403, { error: { code: 'account_invalid' } }), true);
  assert.equal(isStaleAccount(404, { error: { code: 'resource_missing' } }), true);
  for (const [s, b] of [[401, { error: { code: 'account_invalid' } }], [429, { error: { code: 'resource_missing' } }], [500, { error: { code: 'resource_missing' } }], [400, { error: { code: 'resource_missing' } }],
    [403, { error: { code: 'something_else' } }], [404, {}], [404, null], [200, { error: { code: 'account_invalid' } }]]) assert.equal(isStaleAccount(s, b), false, s + ' ' + JSON.stringify(b));
});

test('a stored value that is not an account id, and an account Stripe reports as deleted, are stale too; the bad id is never put in a Stripe path', async () => {
  for (const bad of ['../v1/charges', 'acct_', 'acct_x/../../y', 'cus_123', 'acct_ok?expand[]=x']) {
    const w = world({ row: { handle: 'ray', stripe_account_id: bad, payouts_enabled: true } });
    const r = await call(w);
    assert.deepEqual(r.body, { state: 'not_connected', stale: true }, bad);
    assert.equal(w.stripeCalls().length, 0, bad); assert.equal(w.row.payouts_enabled, false); assert.equal(w.row.stripe_account_id, bad);
  }
  const gone = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true }, stripe: () => J({ id: ACCT, object: 'account', deleted: true }) });
  assert.deepEqual((await call(gone)).body, { state: 'not_connected', stale: true });
  assert.equal(gone.row.payouts_enabled, false);
});

test('ready = charges_enabled AND payouts_enabled AND details_submitted, each strictly true; the flag is written only when it differs', async () => {
  // ready, stored false -> written true
  const a = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: false } });
  const ra = await call(a);
  assert.equal(ra.status, 200); assert.deepEqual(ra.body, { state: 'connected', due: 0, disabled_reason: null });
  assert.equal(a.writes().length, 1); assert.equal(a.row.payouts_enabled, true);
  assert.equal(a.writes()[0].headers.Prefer, 'return=representation');
  // ready, stored true -> no write
  const b = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true } });
  assert.deepEqual((await call(b)).body, { state: 'connected', due: 0, disabled_reason: null });
  assert.equal(b.writes().length, 0);
  // not ready in every way that matters, including truthy values that are not true
  const notReady = [{ charges_enabled: false }, { payouts_enabled: false }, { details_submitted: false }, { charges_enabled: 'true' }, { payouts_enabled: 1 }, { details_submitted: undefined }, { charges_enabled: null, payouts_enabled: null }];
  for (const over of notReady) {
    const reqs = { currently_due: ['external_account', 'tos_acceptance.date', 'individual.id_number'], disabled_reason: 'requirements.past_due' };
    const c = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true }, stripe: () => J(account(Object.assign({ requirements: reqs }, over))) });
    const rc = await call(c);
    assert.deepEqual(rc.body, { state: 'needs_action', due: 3, disabled_reason: 'requirements.past_due' }, JSON.stringify(over));
    assert.equal(c.writes().length, 1); assert.deepEqual(JSON.parse(c.writes()[0].body), { payouts_enabled: false }); assert.equal(c.row.payouts_enabled, false);
    const d = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: false }, stripe: () => J(account(over)) });
    assert.equal((await call(d)).body.state, 'needs_action'); assert.equal(d.writes().length, 0, 'already false: no write');
  }
  // odd requirement shapes never break the answer or leak text
  const odd = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true }, stripe: () => J(account({ requirements: { currently_due: 'nope', disabled_reason: '<b>' + RAW + '</b>' } })) });
  assert.deepEqual((await call(odd)).body, { state: 'connected', due: 0, disabled_reason: null });
});

test('a write that does not land answers 502 write_failed: the function never reports a state it did not store', async () => {
  const fails = {
    'http 500': () => J({ message: RAW }, 500),
    'refused 403': () => J({ code: '42501' }, 403),
    'no row matched': () => J([]),
    'row came back unchanged': () => J([{ id: UID, payouts_enabled: false }]),
    'network': () => { throw new Error('offline'); },
    'not JSON': () => new Response('', { status: 200 }),
  };
  for (const [name, patch] of Object.entries(fails)) {
    const w = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: false }, patch });
    const r = await call(w, { body: { action: 'dashboard' } });
    assert.equal(r.status, 502, name); assert.deepEqual(r.body, { error: 'write_failed' }, name);
    assert.equal(w.stripeCalls().some((c) => c.url.endsWith('/login_links')), false, name + ': no dashboard link after a failed write');
  }
  // the stale path has the same rule
  const stale = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true }, stripe: () => stripeErr(404, 'resource_missing'), patch: () => J({}, 500) });
  const s = await call(stale);
  assert.equal(s.status, 502); assert.deepEqual(s.body, { error: 'write_failed' });
  // the account on the row changed between the read and the write (connect-onboard replaced it): the filter matches nothing, so the old account's answer is not stored
  const raced = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: false } });
  const realFetch = raced.fetch;
  raced.fetch = async (url, init) => { if (String(url).startsWith('https://api.stripe.com/')) raced.row.stripe_account_id = 'acct_ReplacedMeanwhile1'; return realFetch(url, init); };
  const rr = await call(raced);
  assert.equal(rr.status, 502); assert.deepEqual(rr.body, { error: 'write_failed' });
  assert.deepEqual(raced.row, { handle: 'ray', stripe_account_id: 'acct_ReplacedMeanwhile1', payouts_enabled: false }, 'the new account did not inherit the old account\'s "ready"');
});

test('dashboard link: only on request, only for a ready account, and only an https stripe.com address', async () => {
  const ready = () => world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true } });
  // asked + ready -> link
  const a = ready();
  const ra = await call(a, { body: { action: 'dashboard' } });
  assert.deepEqual(ra.body, { state: 'connected', due: 0, disabled_reason: null, dashboard_url: 'https://connect.stripe.com/express/abc123' });
  const login = a.stripeCalls().filter((c) => c.url.endsWith('/login_links'));
  assert.equal(login.length, 1); assert.equal(login[0].method, 'POST'); assert.equal(login[0].headers.Authorization, 'Bearer ' + STRIPE_KEY);
  // not asked (no body, empty body, other action, unreadable body) -> no login link call at all
  for (const body of [undefined, {}, { action: 'other' }, { action: ['dashboard'] }, 'not json', '"dashboard"']) {
    const w = ready();
    const r = await call(w, { body });
    assert.deepEqual(r.body, { state: 'connected', due: 0, disabled_reason: null }, String(JSON.stringify(body)));
    assert.equal(w.stripeCalls().length, 1, 'only the account read');
  }
  // asked but not ready -> no link, no error, no login link call
  const nr = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: false }, stripe: () => J(account({ details_submitted: false })) });
  const rn = await call(nr, { body: { action: 'dashboard' } });
  assert.equal(rn.status, 200); assert.deepEqual(rn.body, { state: 'needs_action', due: 0, disabled_reason: null });
  assert.equal(nr.stripeCalls().length, 1);
  // asked, ready, but Stripe's link call fails or returns something that is not a Stripe https address -> answered without a link
  const bad = ['http://connect.stripe.com/express/x', 'https://evil.example/express/x', 'https://connect.stripe.com.evil.example/x', 'https://notstripe.com/x', 'https://evilstripe.com/x',
    'https://connect.stripe.com@evil.example/x', 'javascript:alert(1)', '//connect.stripe.com/x', '', null, 42, 'https://connect.stripe.com:8443/x', 'https://stripe.com.evil.example/x'];
  for (const url of bad) {
    const w = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true }, login: () => J({ url }) });
    const r = await call(w, { body: { action: 'dashboard' } });
    assert.equal(r.status, 200, String(url)); assert.deepEqual(r.body, { state: 'connected', due: 0, disabled_reason: null }, String(url));
  }
  for (const login2 of [() => stripeErr(400, 'oauth_not_supported'), () => stripeErr(500), () => { throw new Error('offline'); }, () => new Response('nope', { status: 200 })]) {
    const w = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true }, login: login2 });
    const r = await call(w, { body: { action: 'dashboard' } });
    assert.equal(r.status, 200); assert.deepEqual(r.body, { state: 'connected', due: 0, disabled_reason: null });
  }
  // the pure allow-list
  assert.equal(stripeUrl('https://connect.stripe.com/express/abc'), 'https://connect.stripe.com/express/abc');
  assert.equal(stripeUrl('https://dashboard.stripe.com/x'), 'https://dashboard.stripe.com/x');
  for (const u of bad) assert.equal(stripeUrl(u), null, String(u));
});

test('CORS: the two keepitil.com origins are echoed, every other origin gets https://keepitil.com; the headers are on errors too', async () => {
  const want = { 'https://keepitil.com': 'https://keepitil.com', 'https://www.keepitil.com': 'https://www.keepitil.com', 'https://evil.example': 'https://keepitil.com',
    'http://keepitil.com': 'https://keepitil.com', 'https://keepitil.com.evil.example': 'https://keepitil.com', 'null': 'https://keepitil.com' };
  for (const [origin, allow] of Object.entries(want)) {
    for (const method of ['OPTIONS', 'POST']) {
      const r = await call(world({}), { method, headers: { origin } });
      assert.equal(r.headers.get('access-control-allow-origin'), allow, origin + ' ' + method);
      assert.equal(r.headers.get('access-control-allow-headers'), 'authorization, content-type, apikey, x-client-info');
      assert.equal(r.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
      assert.equal(r.headers.get('vary'), 'Origin');
    }
  }
  const noOrigin = await call(world({}), { jwt: null });
  assert.equal(noOrigin.status, 401); assert.equal(noOrigin.headers.get('access-control-allow-origin'), 'https://keepitil.com');
  const err = await call(world({ stripe: () => stripeErr(500) }), { headers: { origin: 'https://www.keepitil.com' } });
  assert.equal(err.status, 502); assert.equal(err.headers.get('access-control-allow-origin'), 'https://www.keepitil.com');
  assert.equal(err.headers.get('cache-control'), 'no-store');
  assert.equal(corsHeaders(new Request('https://x.test/', { headers: { origin: 'https://evil.example' } }))['access-control-allow-origin'], 'https://keepitil.com');
});

test('an unexpected exception answers a generic 500, not the exception text', async () => {
  const boom = { id: ACCT, charges_enabled: true, payouts_enabled: true, details_submitted: true, get requirements() { throw new Error('boom ' + RAW + ' ' + STRIPE_KEY); } };
  const w = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true }, stripe: () => ({ status: 200, ok: true, json: async () => boom }) });
  const r = await call(w);
  assert.equal(r.status, 500); assert.deepEqual(r.body, { error: 'server_error' });
});


test('G14 summary: read-only GETs with Stripe-Account = the STORED account; only amounts, currencies, status and dates come back', async () => {
  const w = world({ row: { handle: 'ray', stripe_account_id: ACCT, payouts_enabled: true } });
  const r = await call(w, { body: { action: 'summary', account: 'acct_SOMEONEELSE' } });
  assert.equal(r.status, 200); assert.equal(r.body.state, 'connected');
  assert.deepEqual(r.body.summary, {
    available: [{ amount: 1234, currency: 'usd' }], pending: [{ amount: 55, currency: 'usd' }],
    payouts: [{ amount: 5000, currency: 'usd', status: 'paid', arrival: 1764892800 }, { amount: 700, currency: 'usd', status: 'pending', arrival: null }],
  });
  const sc = w.stripeCalls();
  assert.deepEqual(sc.map((c) => c.method + ' ' + c.url).sort(), ['GET https://api.stripe.com/v1/accounts/' + ACCT, 'GET https://api.stripe.com/v1/balance', 'GET https://api.stripe.com/v1/payouts?limit=5']);
  for (const c of sc.filter((c) => !c.url.includes('/accounts/'))) assert.equal(c.headers['Stripe-Account'], ACCT, 'the account comes from the caller row, never the body');
  assert.equal(w.writes().length, 0, 'nothing written');
  assert.doesNotMatch(r.text, /po_|ba_|SECRET|source_types|destination/);
});
test('G14 summary: a needs_action account still gets its balance; no action = no balance calls; a Stripe failure leaves summary out but keeps the state', async () => {
  const na = world({ stripe: J(account({ payouts_enabled: false, requirements: { currently_due: ['x'], disabled_reason: null } })) });
  const a = await call(na, { body: { action: 'summary' } });
  assert.equal(a.body.state, 'needs_action'); assert.ok(a.body.summary);
  const plain = world({});
  const b = await call(plain, { body: {} });
  assert.equal(b.body.summary, undefined); assert.equal(plain.stripeCalls().length, 1);
  const down = world({ payouts: () => { throw new Error('boom'); } });
  const c = await call(down, { body: { action: 'summary' } });
  assert.equal(c.status, 200); assert.equal(c.body.state, 'connected'); assert.equal(c.body.summary, undefined);
  const err = world({ balance: stripeErr(403, 'permission_denied') });
  const d = await call(err, { body: { action: 'summary' } });
  assert.equal(d.status, 200); assert.equal(d.body.summary, undefined);
  const odd = world({ balance: J({ object: 'nope' }) });
  assert.equal((await call(odd, { body: { action: 'summary' } })).body.summary, undefined);
});
test('G14 summary: no stored account or a stale one never asks Stripe for a balance', async () => {
  const none = world({ row: { handle: 'ray', stripe_account_id: null, payouts_enabled: false } });
  const a = await call(none, { body: { action: 'summary' } });
  assert.deepEqual(a.body, { state: 'not_connected' }); assert.equal(none.stripeCalls().length, 0);
  const stale = world({ stripe: stripeErr(404, 'resource_missing') });
  const b = await call(stale, { body: { action: 'summary' } });
  assert.equal(b.body.stale, true); assert.equal(stale.stripeCalls().length, 1);
});

test('LEAKS: no response body from any test above holds the Stripe key, the service key, the anon key, the caller token, the account id or Stripe\'s raw text', () => {
  const leaks = (text) => [STRIPE_KEY, SERVICE_KEY, ANON_KEY, USER_JWT, RAW, ACCT, 'boom', 'acct_'].filter((s) => text.includes(s));
  assert.equal(SEEN.length >= 120, true, 'the leak scan really covers the branches (' + SEEN.length + ' responses)');
  for (const text of SEEN) assert.deepEqual(leaks(text), [], text);
  // NEGATIVE CONTROL: the detector catches the body the fake Stripe sent (what a String(e) handler would have forwarded)
  assert.deepEqual(leaks(JSON.stringify({ error: { message: RAW + ' ' + STRIPE_KEY + ' ' + ACCT } })), [STRIPE_KEY, RAW, ACCT, 'acct_']);
});
