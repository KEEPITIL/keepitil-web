// Browser side of the payouts state: assets/js/kil-payouts.js (KilPayouts.status and the panel decisions) and its use by the dashboard Promote bar (kil-creator.js payoutState).
// No network: every call goes to an injected fake, and the real global fetch is replaced by one that fails the test.
// Run: node --test assets/js/kil-payouts.test.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const realFetchCalls = [];
globalThis.fetch = async (u) => { realFetchCalls.push(String(u)); throw new Error('the real fetch must never be reached from a test: ' + u); };
const P = require('./kil-payouts.js');
const C = require('./kil-creator.js');

const URL_ = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
const ANON = 'unit-test-anon-key';
const TOKEN = 'unit-test-user-access-token';
const UID = '6f1c2f0e-3b1a-4c8e-9d2a-0a1b2c3d4e5f';
const session = (over) => Object.assign({ access_token: TOKEN, user: { id: UID, is_anonymous: false } }, over || {});
const sbWith = (s) => { const sb = { supabaseKey: ANON, n: 0, auth: { getSession: async () => { sb.n++; return { data: { session: typeof s === 'function' ? s(sb.n) : s } }; } } }; return sb; };
const J = (body, status) => ({ ok: (status || 200) >= 200 && (status || 200) < 300, status: status || 200, json: async () => body });
function fetchWith(answer) {
  const f = async (url, init) => { f.calls.push({ url: String(url), init }); return typeof answer === 'function' ? answer(url, init) : answer; };
  f.calls = [];
  return f;
}

test('status(): sends the signed-in user\'s token as the bearer and the anon key only as apikey, to connect-status, and maps the answer', async () => {
  const f = fetchWith(J({ state: 'needs_action', due: 2, disabled_reason: 'requirements.past_due' }));
  const out = await P.status({ sb: sbWith(session()), url: URL_, key: ANON, fetch: f });
  assert.deepEqual(out, { state: 'needs_action', due: 2, dashboardUrl: null });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, URL_ + '/functions/v1/connect-status');
  assert.equal(f.calls[0].init.method, 'POST');
  assert.deepEqual(f.calls[0].init.headers, { Authorization: 'Bearer ' + TOKEN, apikey: ANON, 'Content-Type': 'application/json' });
  assert.notEqual(f.calls[0].init.headers.Authorization, 'Bearer ' + ANON);
  assert.equal(f.calls[0].init.body, '{}');
  // the dashboard action is the only thing the body can carry
  const g = fetchWith(J({ state: 'connected', due: 0, dashboard_url: 'https://connect.stripe.com/express/abc' }));
  assert.deepEqual(await P.status({ sb: sbWith(session()), url: URL_, key: ANON, fetch: g, action: 'dashboard' }), { state: 'connected', due: 0, dashboardUrl: 'https://connect.stripe.com/express/abc' });
  assert.equal(g.calls[0].init.body, '{"action":"dashboard"}');
  const h = fetchWith(J({ state: 'connected' }));
  await P.status({ sb: sbWith(session()), url: URL_, key: ANON, fetch: h, action: 'delete-everything' });
  assert.equal(h.calls[0].init.body, '{}');
  // defaults: the project URL, and the key the Supabase client was created with
  const d = fetchWith(J({ state: 'not_connected' }));
  assert.deepEqual(await P.status({ sb: sbWith(session()), fetch: d }), { state: 'not_connected', due: 0, dashboardUrl: null });
  assert.equal(d.calls[0].url, 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/functions/v1/connect-status'); assert.equal(d.calls[0].init.headers.apikey, ANON);
});

test('status(): the session is read fresh on every call (a refreshed token is the one that is sent)', async () => {
  const sb = sbWith((n) => session({ access_token: 'token-' + n }));
  const f = fetchWith(J({ state: 'not_connected' }));
  await P.status({ sb, url: URL_, key: ANON, fetch: f }); await P.status({ sb, url: URL_, key: ANON, fetch: f });
  assert.equal(sb.n, 2);
  assert.deepEqual(f.calls.map((c) => c.init.headers.Authorization), ['Bearer token-1', 'Bearer token-2']);
});

test('status(): NOTHING is sent when signed out, anonymous, or when the only "token" would be the anon key; it resolves to null and never rejects', async () => {
  const cases = {
    'signed out': { sb: sbWith(null) },
    'anonymous session': { sb: sbWith(session({ user: { id: UID, is_anonymous: true } })) },
    'session without a token': { sb: sbWith(session({ access_token: '' })) },
    'session without a user': { sb: sbWith({ access_token: TOKEN }) },
    'the anon key as the token': { sb: sbWith(session({ access_token: ANON })) },
    'getSession rejects': { sb: { supabaseKey: ANON, auth: { getSession: () => Promise.reject(new Error('x')) } } },
    'getSession throws': { sb: { supabaseKey: ANON, auth: { getSession: () => { throw new Error('x'); } } } },
    'no client': { sb: null },
    'no anon key at all': { sb: Object.assign(sbWith(session()), { supabaseKey: '' }), key: '' },
    'a URL that is not https': { sb: sbWith(session()), url: 'http://ovmqtzjfpzrbzrlkxwgw.supabase.co' },
    'a URL with a path': { sb: sbWith(session()), url: 'https://evil.example/x?y=' },
  };
  for (const [name, o] of Object.entries(cases)) {
    const f = fetchWith(J({ state: 'connected' }));
    const out = await P.status(Object.assign({ url: URL_, key: ANON, fetch: f }, o));
    assert.equal(out, null, name); assert.equal(f.calls.length, 0, name + ': nothing sent');
  }
  assert.equal(await P.status(), null); assert.equal(await P.status(null), null);
  // NEGATIVE CONTROL: the same call with a real signed-in session does send
  const f = fetchWith(J({ state: 'connected' }));
  assert.notEqual(await P.status({ sb: sbWith(session()), url: URL_, key: ANON, fetch: f }), null); assert.equal(f.calls.length, 1);
});

test('status(): null when the function is not there or not usable (404 before deploy, 401, 5xx, network error, unknown body)', async () => {
  const answers = {
    '404 not deployed': J({ code: 'NOT_FOUND', message: 'Requested function was not found' }, 404),
    '404 with a state in the body': J({ state: 'connected' }, 404),
    '401': J({ error: 'not_authenticated' }, 401),
    '500': J({ error: 'server_error' }, 500),
    '502 stripe_unavailable': J({ error: 'stripe_unavailable' }, 502),
    '503': J({ error: 'stripe_not_configured' }, 503),
    'network error': () => Promise.reject(new TypeError('Failed to fetch')),
    'fetch throws': () => { throw new Error('blocked'); },
    'body is not JSON': { ok: true, status: 200, json: () => Promise.reject(new SyntaxError('x')) },
    'unknown state': J({ state: 'paused' }),
    'no state': J({ due: 1 }),
    'state of the wrong type': J({ state: ['connected'] }),
    'an inherited property name': J({ state: 'constructor' }),
    'array': J(['connected']),
    'null': J(null),
    'string': J('connected'),
    'no response': undefined,
  };
  for (const [name, a] of Object.entries(answers)) {
    const f = fetchWith(a);
    assert.equal(await P.status({ sb: sbWith(session()), url: URL_, key: ANON, fetch: f }), null, name);
    assert.equal(f.calls.length, 1, name + ': it did ask');
  }
});

test('status(): a dashboard link is passed on only for "connected" and only when it is an https stripe.com address', async () => {
  const ask = async (body) => P.status({ sb: sbWith(session()), url: URL_, key: ANON, fetch: fetchWith(J(body)), action: 'dashboard' });
  assert.equal((await ask({ state: 'connected', dashboard_url: 'https://connect.stripe.com/express/abc' })).dashboardUrl, 'https://connect.stripe.com/express/abc');
  assert.equal((await ask({ state: 'connected', dashboard_url: 'https://dashboard.stripe.com/b/x' })).dashboardUrl, 'https://dashboard.stripe.com/b/x');
  const bad = ['http://connect.stripe.com/x', 'https://evil.example/x', 'https://connect.stripe.com.evil.example/x', 'https://evilstripe.com/x', 'https://stripe.com.evil.example/', 'https://connect.stripe.com@evil.example/x',
    'https://user:pw@connect.stripe.com/x', 'https://connect.stripe.com:444/x', 'javascript:alert(1)', 'data:text/html,x', '//connect.stripe.com/x', '/express/x', '', null, undefined, 7, { href: 'https://connect.stripe.com/x' }];
  for (const u of bad) {
    const out = await ask({ state: 'connected', dashboard_url: u });
    assert.deepEqual(out, { state: 'connected', due: 0, dashboardUrl: null }, String(u));
    assert.equal(P.stripeUrl(u), null, String(u));
  }
  assert.equal((await ask({ state: 'needs_action', dashboard_url: 'https://connect.stripe.com/express/abc' })).dashboardUrl, null, 'never for an account that is not ready');
  assert.equal((await ask({ state: 'not_connected', dashboard_url: 'https://connect.stripe.com/express/abc' })).dashboardUrl, null);
  // due is a small non-negative whole number or 0
  for (const [due, want] of [[3, 3], [0, 0], [-2, 0], ['4', 0], [2.9, 2], [null, 0], [Infinity, 0], [NaN, 0]]) assert.equal((await ask({ state: 'needs_action', due })).due, want, String(due));
});

test('panel decisions: Stripe\'s answer when there is one, else the stored flag; when to ask; the payouts parameter is removed and the rest of the URL kept', () => {
  assert.equal(P.view(true, null), 'connected'); assert.equal(P.view(false, null), 'not_connected'); assert.equal(P.view(undefined, null), 'not_connected'); assert.equal(P.view('yes', null), 'not_connected');
  assert.equal(P.view(true, { state: 'needs_action' }), 'needs_action'); assert.equal(P.view(false, { state: 'connected' }), 'connected'); assert.equal(P.view(true, { state: 'not_connected' }), 'not_connected');
  assert.equal(P.view(true, { state: 'bogus' }), 'connected', 'an unknown state never overrides the stored flag'); assert.equal(P.view(false, {}), 'not_connected');
  assert.equal(P.returned('?payouts=done'), 'done'); assert.equal(P.returned('?e=big-night&payouts=retry'), 'retry');
  for (const s of ['', '?', '?payouts=', '?payouts=yes', '?payouts=refresh', '?xpayouts=done', '?e=payouts=done', null, undefined]) assert.equal(P.returned(s), '', String(s));
  assert.equal(P.shouldCheck('', true), false, 'stored true and not back from Stripe: no call');
  assert.equal(P.shouldCheck('', false), true); assert.equal(P.shouldCheck('', undefined), true);
  assert.equal(P.shouldCheck('?payouts=done', true), true); assert.equal(P.shouldCheck('?payouts=retry', true), true); assert.equal(P.shouldCheck('?payouts=nope', true), false);
  assert.equal(P.withoutParam('https://keepitil.com/create-event?payouts=done'), '/create-event');
  assert.equal(P.withoutParam('https://keepitil.com/create-event?e=big-night&payouts=retry#tickets'), '/create-event?e=big-night#tickets');
  assert.equal(P.withoutParam('https://keepitil.com/create-event?e=big-night'), null); assert.equal(P.withoutParam('not a url'), null);
});

test('in a page it attaches window.KilPayouts (no module there), and both pages load it before the code that uses it', () => {
  const src = readFileSync(join(here, 'kil-payouts.js'), 'utf8');
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  dom.window.eval(src);
  assert.equal(typeof dom.window.KilPayouts.status, 'function'); assert.deepEqual([...dom.window.KilPayouts.STATES], ['connected', 'needs_action', 'not_connected']);
  assert.doesNotMatch(src, /innerHTML|onclick|document\.write|eval\(/);
  const tagBefore = (html, user) => { const m = /<script src="\/assets\/js\/kil-payouts\.js\?v=h[0-9a-f]{8}"><\/script>/.exec(html); return !!m && m.index < html.indexOf(user); };
  const create = readFileSync(join(root, 'create-event.html'), 'utf8'), dash = readFileSync(join(root, 'dashboard.html'), 'utf8');
  assert.equal(tagBefore(create, 'function refreshPayouts('), true, 'create-event.html');
  assert.equal(tagBefore(dash, '<script src="/assets/js/kil-creator.js'), true, 'dashboard.html');
  // NEGATIVE CONTROL: the detector fails without the tag, with an unstamped tag, and when the tag comes after its user
  assert.equal(tagBefore(dash.replace(/<script src="\/assets\/js\/kil-payouts\.js[^>]*><\/script>\n?/, ''), '<script src="/assets/js/kil-creator.js'), false);
  assert.equal(tagBefore('<script src="/assets/js/kil-payouts.js"></script><script src="/assets/js/kil-creator.js"></script>', '<script src="/assets/js/kil-creator.js'), false);
  assert.equal(tagBefore('<script src="/assets/js/kil-creator.js"></script><script src="/assets/js/kil-payouts.js?v=h0123abcd"></script>', '<script src="/assets/js/kil-creator.js'), false);
});

/* ---- dashboard Promote bar (kil-creator.js) ---- */
const supaStored = (flag) => ({
  supabaseKey: ANON,
  from: (t) => ({ select: (c) => ({ eq: (k, v) => ({ maybeSingle: async () => { supaStored.asked.push([t, c, k, v]); if (flag instanceof Error) throw flag; return { data: flag === null ? null : { payouts_enabled: flag } }; } }) }) }),
});
supaStored.asked = [];

test('dashboard payoutState: without kil-payouts.js it is the stored flag, exactly as before', async () => {
  delete globalThis.KilPayouts;
  const s = session();
  assert.equal(await C.payoutState(supaStored(true), s), 'connected');
  assert.equal(await C.payoutState(supaStored(false), s), 'not_connected');
  assert.equal(await C.payoutState(supaStored(null), s), 'not_connected');
  assert.equal(await C.payoutState(supaStored(new Error('rls')), s), 'not_connected');
  assert.equal(await C.payoutState(supaStored(true), null), 'not_connected', 'no session: nothing is asked');
  assert.deepEqual(supaStored.asked[0], ['app_users', 'payouts_enabled', 'id', UID]);
});

test('dashboard payoutState: Stripe\'s answer wins when KilPayouts answers; no answer, a throw or an unknown state falls back to the stored flag', async () => {
  const s = session();
  const seen = [];
  const withStatus = (fn) => { globalThis.KilPayouts = { status: (o) => { seen.push(o); return fn(o); } }; };
  try {
    for (const state of ['connected', 'needs_action', 'not_connected']) {
      withStatus(async () => ({ state, due: 0, dashboardUrl: null }));
      const supa = supaStored(state !== 'connected');   // the stored flag says the opposite: the answer must be Stripe's
      assert.equal(await C.payoutState(supa, s), state);
      assert.equal(seen[seen.length - 1].sb, supa, 'asked with the page\'s own client');
    }
    for (const [name, fn] of [['null (not deployed)', async () => null], ['rejects', () => Promise.reject(new Error('x'))], ['throws', () => { throw new Error('x'); }], ['unknown state', async () => ({ state: 'paused' })], ['undefined', () => undefined]]) {
      withStatus(fn);
      assert.equal(await C.payoutState(supaStored(true), s), 'connected', name + ' -> stored true');
      assert.equal(await C.payoutState(supaStored(false), s), 'not_connected', name + ' -> stored false');
    }
    // signed out: KilPayouts is not even asked
    seen.length = 0; withStatus(async () => ({ state: 'connected' }));
    assert.equal(await C.payoutState(supaStored(true), null), 'not_connected'); assert.equal(seen.length, 0);
  } finally { delete globalThis.KilPayouts; }
});

test('dashboard, end to end with the real KilPayouts: the Promote bar shows what connect-status answered, and falls back to the stored flag on a 404', async () => {
  const doc = new JSDOM('<!doctype html><div id="creator-tools"></div>').window.document;
  const supa = Object.assign(supaStored(true), { auth: { getSession: async () => ({ data: { session: session() } }) }, rpc: async (name) => (name === 'organizer_dashboard' ? { data: [] } : { data: null }) });
  const sent = [];
  const realGlobal = globalThis.fetch;
  globalThis.KilPayouts = P;
  try {
    globalThis.fetch = async (url, init) => { sent.push({ url: String(url), init }); return J({ state: 'needs_action', due: 1 }); };
    const host = doc.getElementById('creator-tools');
    assert.equal(await C.mount(host, supa), true);
    assert.equal(host.querySelector('.cr-connect').getAttribute('data-connect'), 'needs_action');
    assert.equal(host.querySelector('.cr-badge').textContent, 'Payouts need action');
    assert.equal(sent.length, 1); assert.equal(sent[0].url, URL_ + '/functions/v1/connect-status');
    assert.equal(sent[0].init.headers.Authorization, 'Bearer ' + TOKEN); assert.equal(sent[0].init.headers.apikey, ANON);
    globalThis.fetch = async () => J({ message: 'not found' }, 404);
    assert.equal(await C.mount(host, supa), true);
    assert.equal(host.querySelector('.cr-connect').getAttribute('data-connect'), 'connected', 'stored flag (true) when the function is not deployed');
  } finally { globalThis.fetch = realGlobal; delete globalThis.KilPayouts; }
});

test('no test in this file reached the real network', () => { assert.deepEqual(realFetchCalls, []); });

test('G14 status({ action: "summary" }): asks for the summary and passes on only checked amounts, currencies, statuses and dates', async () => {
  const sum = { available: [{ amount: 1234, currency: 'usd' }, { amount: '9', currency: 'usd' }], pending: [{ amount: 55, currency: 'USD<' }],
    payouts: [{ amount: 5000, currency: 'usd', status: 'paid', arrival: 1764892800, id: 'po_x' }, { amount: 1, currency: 'usd', status: '<b>', arrival: 'x' }, { amount: 2.5, currency: 'usd' }] };
  const f = fetchWith(J({ state: 'connected', due: 0, summary: sum }));
  const out = await P.status({ sb: sbWith(session()), url: URL_, key: ANON, fetch: f, action: 'summary' });
  assert.deepEqual(JSON.parse(f.calls[0].init.body), { action: 'summary' });
  assert.deepEqual(out.summary, { available: [{ amount: 1234, currency: 'usd' }], pending: [],
    payouts: [{ amount: 5000, currency: 'usd', status: 'paid', arrival: 1764892800 }, { amount: 1, currency: 'usd', status: 'pending', arrival: null }] });
  const g = fetchWith(J({ state: 'connected', due: 0 }));
  assert.equal((await P.status({ sb: sbWith(session()), url: URL_, key: ANON, fetch: g, action: 'summary' })).summary, undefined, 'an older connect-status: no summary');
  const h = fetchWith(J({ state: 'not_connected', summary: sum }));
  assert.equal((await P.status({ sb: sbWith(session()), url: URL_, key: ANON, fetch: h })).summary, undefined, 'never a summary for an unconnected account');
  const k = fetchWith(J({}));
  await P.status({ sb: sbWith(session()), url: URL_, key: ANON, fetch: k, action: 'other' });
  assert.deepEqual(JSON.parse(k.calls[0].init.body), {}, 'unknown actions are not forwarded');
});

test('G14 fmtMoney: cents to dollars, zero-decimal currencies untouched', () => {
  assert.equal(P.fmtMoney(1234, 'usd'), '$12.34'); assert.equal(P.fmtMoney(0, 'usd'), '$0.00'); assert.equal(P.fmtMoney(500, 'jpy'), '¥500');
});

test('G14 dashboard payouts panel: hidden until a summary arrives, then balance + payouts as text; never for not_connected', async () => {
  globalThis.KilPayouts = P;
  const doc = new JSDOM('<!doctype html><div></div>').window.document;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const sum = { available: [{ amount: 1234, currency: 'usd' }], pending: [], payouts: [{ amount: 5000, currency: 'usd', status: 'in_transit', arrival: 1764892800 }] };
  const n = C.render(doc, [], { connect: 'connected', loadPayouts: () => Promise.resolve(sum) });
  const box = n.querySelector('.cr-payouts'); assert.equal(box.hidden, true);
  await tick(); await tick();
  assert.equal(box.hidden, false);
  assert.equal(box.querySelector('.cr-pay-bal').textContent, 'Available: $12.34 · Not yet available: $0.00');
  assert.equal(box.querySelector('li').textContent, 'Dec 5, 2025 · $50.00 · On the way');
  const empty = C.render(doc, [], { connect: 'connected', loadPayouts: () => Promise.resolve({ available: [], pending: [], payouts: [] }) });
  await tick(); await tick(); assert.match(empty.querySelector('.cr-payouts').textContent, /No payouts yet/);
  const none = C.render(doc, [], { connect: 'connected', loadPayouts: () => Promise.resolve(null) });
  await tick(); await tick(); assert.equal(none.querySelector('.cr-payouts').hidden, true, 'no summary (older function, or Stripe down): nothing shown');
  let asked = 0;
  const nc = C.render(doc, [], { connect: 'not_connected', loadPayouts: () => { asked++; return Promise.resolve(sum); } });
  assert.equal(nc.querySelector('.cr-payouts'), null); assert.equal(asked, 0, 'NEGATIVE CONTROL: not connected never asks Stripe for a balance');
  delete globalThis.KilPayouts;
});
