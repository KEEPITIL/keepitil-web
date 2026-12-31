'use strict';
// Money-path batch (Echo review of /services): synthetic only, no network, no Stripe, no database.
// 1) one in-flight lock in go(); 2) a multi-profile owner is asked which profile (never the first); 3) kil-plan-checkout is idempotent on a client request id
//    and never reports success when the session link did not save.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), mod = require('module');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const { JSDOM } = require('jsdom');
const js = R('assets/js/kil-payments.js');
const tick = (n) => new Promise((r) => setTimeout(r, n || 5));

// ── client ────────────────────────────────────────────────────────────────
function client(opts) {
  opts = opts || {};
  const dom = new JSDOM(opts.html || '<!doctype html><body><a id="b" data-pay-item="logo-design" href="mailto:x@y.z">Buy</a></body>', { url: 'https://keepitil.com/services' + (opts.search || ''), runScripts: 'outside-only' });
  const w = dom.window, calls = [], nav = [];
  w.localStorage.setItem('sb-ovmqtzjfpzrbzrlkxwgw-auth-token', JSON.stringify({ access_token: jwt(opts.sub || ME) }));
  w.fetch = (url, init) => {
    calls.push({ url, body: init && init.body ? JSON.parse(init.body) : null });
    return opts.fetch(url, init, calls);
  };
  const loc = { search: opts.search || '', set href(v) { nav.push(v); }, get href() { return nav[nav.length - 1] || ''; } };
  w.eval('(function(location){' + js + '\n})').call(w, loc);   // hand the script a recording location
  const btn = w.document.getElementById('b') || null;
  const click = () => btn && btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  return { w, calls, nav, btn, click, checkout: () => calls.filter((c) => /kil-plan-checkout/.test(c.url)) };
}
const ok = (j, st) => Promise.resolve({ ok: st ? st < 400 : true, status: st || 200, json: () => Promise.resolve(j) });
// Like prod RLS (SELECT true): returns EVERYONE's rows unless the request filters owner_id=eq.<me>. Mine are the slugs passed in; others' are noise.
const ME = '11111111-2222-3333-4444-555555555555';
const owners = (rows) => (url) => { if (!/profile_owners/.test(url)) return null; const mine = new RegExp('[?&]owner_id=eq\\.' + ME + '(&|$)').test(url);
  return ok(rows.map((s) => ({ profile_slug: s })).concat(mine ? [] : [{ profile_slug: 'someone-elses-1' }, { profile_slug: 'someone-elses-2' }])); };
const jwt = (sub) => 'h.' + Buffer.from(JSON.stringify({ sub })).toString('base64url') + '.s';

test('double click: one checkout request, the second click is ignored while the first is in flight', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  const c = client({ search: '?slug=a-band', fetch: (url) => gate.then(() => ok({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' })) });
  c.click(); c.click(); c.click();
  await tick(); release(); await tick(20);
  assert.equal(c.checkout().length, 1, 'one request for three clicks');
  assert.deepEqual(c.nav, ['https://checkout.stripe.com/c/pay/cs_test_1']);
  assert.equal(c.btn.getAttribute('aria-busy'), 'true', 'stays busy while the browser leaves for Stripe');
  c.click(); await tick(); assert.equal(c.checkout().length, 1, 'still locked after hand-off');
});
test('lost reply (network error): no mailto switch, explicit Try again, and the retry carries the SAME client_request_id', async () => {
  let n = 0;
  const c = client({ search: '?slug=a-band', fetch: () => (++n === 1 ? Promise.reject(new Error('network')) : ok({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' })) });
  c.click(); await tick(20);
  assert.deepEqual(c.nav, [], 'no automatic mailto'); assert.equal(c.btn.getAttribute('aria-busy'), null, 'released');
  const retry = c.w.document.querySelector('[data-pay-retry]'); assert.ok(retry, 'Try again is offered'); assert.equal(retry.textContent, 'Try again');
  retry.click(); await tick(20);
  const [a, b] = c.checkout();
  assert.ok(a.body.client_request_id && /^[A-Za-z0-9_-]{16,64}$/.test(a.body.client_request_id));
  assert.equal(a.body.client_request_id, b.body.client_request_id, 'retry reuses the id so the server returns the same session');
  assert.deepEqual(Object.keys(a.body).sort(), ['client_request_id', 'item', 'profile_slug']);
  assert.deepEqual(c.nav, ['https://checkout.stripe.com/c/pay/cs_test_1']); assert.equal(c.w.document.querySelector('[data-pay-retry]'), null, 'message cleared');
});
test('id lifetime: 5xx, 502, 429 and a 200 without a Stripe url KEEP the id (Try again); a confirmed 409/400 ROTATES it and falls back to the email', async () => {
  const replies = [() => ok({ error: 'x' }, 500), () => ok({ error: 'x' }, 502), () => ok({ error: 'x' }, 429), () => ok({ url: 'https://evil.example/x' }), () => ok({ error: 'order already paid' }, 409), () => ok({ url: 'https://checkout.stripe.com/c/pay/cs_test_2' })];
  let i = 0; const c = client({ search: '?slug=a-band', fetch: () => replies[i++]() });
  for (let k = 0; k < 6; k++) { c.click(); await tick(20); }
  const ids = c.checkout().map((x) => x.body.client_request_id);
  assert.equal(new Set(ids.slice(0, 5)).size, 1, 'same id through 500, 502, 429, bad url and the 409 attempt itself');
  assert.notEqual(ids[5], ids[0], 'rotated only after the confirmed 409');
  assert.deepEqual(c.nav, ['mailto:x@y.z', 'https://checkout.stripe.com/c/pay/cs_test_2']);
});
test('one owned profile: used directly, no picker', async () => {
  const c = client({ fetch: (u) => owners(['only-one'])(u) || ok({ url: 'https://checkout.stripe.com/c/pay/cs_test_3' }) });
  c.click(); await tick(20);
  assert.equal(c.checkout()[0].body.profile_slug, 'only-one'); assert.equal(c.w.document.getElementById('kil-pay-pick'), null);
  assert.ok(!/limit=1/.test(c.calls[0].url), 'the lookup reads every owned profile, not just the first row');
});
test('two owned profiles: asks which one, never the first; the chosen profile is sent', async () => {
  const c = client({ fetch: (u) => owners(['alpha', 'bravo'])(u) || ok({ url: 'https://checkout.stripe.com/c/pay/cs_test_4' }) });
  c.click(); await tick(20);
  const pick = c.w.document.getElementById('kil-pay-pick'); assert.ok(pick, 'picker shown');
  assert.equal(c.checkout().length, 0, 'nothing is charged or created before the user chooses');
  assert.deepEqual([...pick.querySelectorAll('[data-pick-slug]')].map((x) => x.getAttribute('data-pick-slug')), ['alpha', 'bravo']);
  pick.querySelector('[data-pick-slug="bravo"]').click(); await tick(20);
  assert.equal(c.checkout().length, 1); assert.equal(c.checkout()[0].body.profile_slug, 'bravo');
  assert.equal(c.w.document.getElementById('kil-pay-pick'), null, 'picker closed');
});
test('two owned profiles: Cancel shows no success, makes no request, no redirect, and releases the lock', async () => {
  const c = client({ fetch: (u) => owners(['alpha', 'bravo'])(u) || ok({ url: 'https://checkout.stripe.com/c/pay/cs_test_5' }) });
  c.click(); await tick(20);
  c.w.document.querySelector('[data-pick-cancel]').click(); await tick(20);
  assert.equal(c.checkout().length, 0); assert.deepEqual(c.nav, []); assert.equal(c.btn.getAttribute('aria-busy'), null);
  c.click(); await tick(20); assert.ok(c.w.document.getElementById('kil-pay-pick'), 'can start again');
});
const press = (c, el) => el.dispatchEvent(new c.w.MouseEvent('click', { bubbles: true, cancelable: true }));
test('two cards: A fails, then B fails; tapping A\'s (older) Try again sends A\'s item and id, and only one labeled retry is ever on the page', async () => {
  const html = '<!doctype html><body><article><h3>Logo design</h3><a id="a" data-pay-item="logo-design" href="mailto:a@y.z">Buy</a></article><article><h3>Event flyer</h3><a id="f" data-pay-item="event-flyer" href="mailto:f@y.z">Buy</a></article></body>';
  const c = client({ html, search: '?slug=a-band', fetch: () => Promise.reject(new Error('network')) });
  const d = c.w.document, A = d.getElementById('a'), B = d.getElementById('f');
  press(c, A); await tick(20);
  assert.match(d.querySelector('[data-pay-err]').textContent, /Logo design/); const retryA = d.querySelector('[data-pay-retry]');
  press(c, B); await tick(20);
  const errs = d.querySelectorAll('[data-pay-err]'); assert.equal(errs.length, 1, 'only one retry control is active'); assert.match(errs[0].textContent, /Event flyer/); assert.equal(errs[0].querySelector('[data-pay-retry]').getAttribute('aria-label'), 'Try again: Event flyer');
  assert.equal(retryA.isConnected, false, 'A\'s stale retry was removed');
  const before = c.checkout().length; retryA.click(); await tick(20);       // a stale handle must still carry A, never B
  const last = c.checkout()[before]; assert.equal(last.body.item, 'logo-design'); assert.equal(last.body.client_request_id, c.checkout()[0].body.client_request_id);
  assert.match(d.querySelector('[data-pay-err]').textContent, /Logo design/, 'the visible label follows the card that is retrying');
  press(c, d.querySelector('[data-pay-retry]')); await tick(20); assert.equal(c.checkout().at(-1).body.item, 'logo-design', 'the visible retry sends the item it names');
  press(c, B); await tick(20); press(c, d.querySelector('[data-pay-retry]')); await tick(20);
  assert.equal(c.checkout().at(-1).body.item, 'event-flyer'); assert.equal(c.checkout().at(-1).body.client_request_id, c.checkout().filter((x) => x.body.item === 'event-flyer')[0].body.client_request_id);
});
test('two profiles: a failure then Try again reuses the chosen profile and never shows the picker again', async () => {
  let post = 0;
  const c = client({ fetch: (u) => owners(['alpha', 'bravo'])(u) || (++post === 1 ? Promise.reject(new Error('network')) : ok({ url: 'https://checkout.stripe.com/c/pay/cs_test_9' })) });
  c.click(); await tick(20);
  c.w.document.querySelector('[data-pick-slug="bravo"]').click(); await tick(20);
  assert.ok(c.w.document.querySelector('[data-pay-retry]')); const lookups = c.calls.filter((x) => /profile_owners/.test(x.url)).length;
  c.w.document.querySelector('[data-pay-retry]').click(); await tick(20);
  assert.equal(c.w.document.getElementById('kil-pay-pick'), null, 'no picker on retry'); assert.equal(c.calls.filter((x) => /profile_owners/.test(x.url)).length, lookups, 'no second profile lookup');
  const [a, b] = c.checkout(); assert.equal(a.body.profile_slug, 'bravo'); assert.equal(b.body.profile_slug, 'bravo'); assert.equal(a.body.client_request_id, b.body.client_request_id);
});
test('RLS-open profile_owners: the lookup filters owner_id, so one owned profile is used and other people\'s are never shown', async () => {
  const one = client({ fetch: (u) => owners(['mine-only'])(u) || ok({ url: 'https://checkout.stripe.com/c/pay/cs_test_7' }) });
  one.click(); await tick(20);
  assert.match(one.calls[0].url, new RegExp('owner_id=eq\\.' + ME)); assert.equal(one.checkout()[0].body.profile_slug, 'mine-only'); assert.equal(one.w.document.getElementById('kil-pay-pick'), null);
  const two = client({ fetch: (u) => owners(['alpha', 'bravo'])(u) || ok({ url: 'https://x' }) });
  two.click(); await tick(20);
  assert.deepEqual([...two.w.document.querySelectorAll('[data-pick-slug]')].map((x) => x.getAttribute('data-pick-slug')), ['alpha', 'bravo']);
  const bad = client({ sub: 'not-a-uuid', fetch: (u) => owners(['alpha'])(u) || ok({ url: 'https://x' }) }); bad.click(); await tick(20);
  assert.equal(bad.calls.length, 0, 'no usable user id: no lookup, falls back'); assert.deepEqual(bad.nav, ['mailto:x@y.z']);
});
test('picker: Escape cancels, focus goes to the first choice and back to the button', async () => {
  const c = client({ fetch: (u) => owners(['alpha', 'bravo'])(u) || ok({ url: 'https://x' }) });
  c.btn.focus(); c.click(); await tick(20);
  const d = c.w.document; assert.equal(d.activeElement.getAttribute('data-pick-slug'), 'alpha');
  d.dispatchEvent(new c.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await tick(20);
  assert.equal(d.getElementById('kil-pay-pick'), null); assert.equal(d.activeElement, c.btn); assert.equal(c.checkout().length, 0); assert.equal(c.btn.getAttribute('aria-busy'), null);
});
test('plan=paid: the id is cleared only after the order reads back as paid; the URL alone, a pending/failed read or another id leaves it', async () => {
  const mk = async (rowsFor) => {
    const c = client({ search: '?slug=a-band', fetch: () => ok({ url: 'https://checkout.stripe.com/c/pay/cs_test_8' }) });
    c.click(); await tick(20); const k = c.w.sessionStorage.key(0), v = c.w.sessionStorage.getItem(k); c.w.sessionStorage.setItem('kilpay:other|x', 'keep');
    const calls = []; c.w.fetch = (u) => { calls.push(u); return rowsFor(v); };
    c.w.KIL_PAY_POLL_MS = 10;
    c.w.eval('(function(location){' + js + '\n})').call(c.w, { search: '?slug=a-band&plan=paid', set href(x) {}, get href() { return ''; } });
    await tick(80); return { c, k, v, calls };
  };
  const paid = await mk((v) => ok([{ item: 'logo-design', client_request_id: v }]));
  assert.match(paid.calls[0], /plan_orders\?select=item,client_request_id&status=eq\.paid&owner_id=eq\.11111111/); assert.equal(paid.c.w.sessionStorage.getItem(paid.k), null); assert.equal(paid.c.w.sessionStorage.getItem('kilpay:other|x'), 'keep');
  const pending = await mk(() => ok([])); assert.ok(pending.c.w.sessionStorage.getItem(pending.k), 'not paid yet: kept'); assert.ok(pending.calls.length > 1, 'it asks again for a while');
  const failed = await mk(() => ok({}, 500)); assert.ok(failed.c.w.sessionStorage.getItem(failed.k), 'read failed: kept');
  const otherId = await mk(() => ok([{ item: 'logo-design', client_request_id: 'someone_elses_request' }])); assert.ok(otherId.c.w.sessionStorage.getItem(otherId.k), 'another id: kept');
  const none = client({ search: '?slug=a-band&plan=paid', fetch: () => ok([]) }); assert.equal(none.calls.length, 0, 'nothing stored: no read');
});
test('explicit ?slug= wins: no lookup, no picker; a failed lookup is a failure (never "no profile")', async () => {
  const a = client({ search: '?slug=chosen', fetch: () => ok({ url: 'https://checkout.stripe.com/c/pay/cs_test_6' }) });
  a.click(); await tick(20); assert.equal(a.calls.length, 1); assert.equal(a.checkout()[0].body.profile_slug, 'chosen');
  const b = client({ fetch: (u) => /profile_owners/.test(u) ? ok({}, 500) : ok({ url: 'https://checkout.stripe.com/x' }) });
  b.click(); await tick(20); assert.equal(b.checkout().length, 0); assert.deepEqual(b.nav, []); assert.ok(b.w.document.querySelector('[data-pay-retry]'), 'a failed lookup offers Try again');
  const none = client({ fetch: (u) => owners([])(u) }); none.click(); await tick(20); assert.deepEqual(none.nav, ['/profile']); assert.equal(none.btn.getAttribute('aria-busy'), null);
});

// ── edge function (type-stripped, run against in-memory fakes) ───────────────
const strip = mod.stripTypeScriptTypes;
async function server() {
  const { pick } = await import(path.join(__dirname, '..', 'supabase/functions/kil-plan-checkout/items.mjs'));
  const state = { inflight: new Set(), createDelay: 0, orders: [], sessions: new Map(), creates: 0, failLink: 0, nextId: 1, owners: [{ owner_id: 'u1', profile_slug: 'a-band' }] };
  const query = (table) => {
    const q = { f: [], op: 'select', row: null, patch: null };
    const api = {
      select() { return api; }, eq(k, v) { q.f.push([k, v]); return api; },
      insert(row) { q.op = 'insert'; q.row = row; return api; }, update(p) { q.op = 'update'; q.patch = p; return api; },
      single() { return run(true); }, maybeSingle() { return run(false); },
      then(res, rej) { return run(false).then(res, rej); },
    };
    const match = (r) => q.f.every(([k, v]) => r[k] === v);
    function run() {
      if (table === 'profile_owners') return Promise.resolve({ data: state.owners.find(match) || null });
      if (q.op === 'insert') {
        const dup = q.row.client_request_id && state.orders.find((o) => o.owner_id === q.row.owner_id && o.client_request_id === q.row.client_request_id);
        if (dup) return Promise.resolve({ data: null, error: { code: '23505' } });
        const o = { stripe_session_id: null, ...q.row, id: state.nextId++ }; state.orders.push(o); return Promise.resolve({ data: o, error: null });
      }
      if (q.op === 'update') { if (state.failLink > 0) { state.failLink--; return Promise.resolve({ error: { message: 'down' } }); } state.orders.filter(match).forEach((o) => Object.assign(o, q.patch)); return Promise.resolve({ error: null }); }
      return Promise.resolve({ data: state.orders.find(match) || null });
    }
    return api;
  };
  const admin = { from: query, auth: { getUser: async (t) => ({ data: { user: t === 'tok' ? { id: 'u1' } : null } }) } };
  class Stripe { constructor() { this.checkout = { sessions: {
    create: async (params, o) => { const k = o && o.idempotencyKey; if (!k) throw new Error('no idempotency key'); if (state.mismatch) { state.mismatch = false; const e = new Error('Keys for idempotent requests can only be used with the same parameters'); e.type = 'StripeIdempotencyError'; e.code = 'idempotency_error'; throw e; } if (state.sessions.has(k)) return state.sessions.get(k); if (state.inflight.has(k)) { const e = new Error('in use'); e.code = 'idempotency_key_in_use'; throw e; } state.inflight.add(k); if (state.createDelay) await tick(state.createDelay); state.inflight.delete(k); state.creates++; const s = { id: 'cs_test_' + state.creates, url: 'https://checkout.stripe.com/c/pay/cs_test_' + state.creates, status: 'open', params }; state.sessions.set(k, s); return s; },
    retrieve: async (id) => [...state.sessions.values()].find((s) => s.id === id),
  } }; } }
  const src = strip(R('supabase/functions/kil-plan-checkout/index.ts'))
    .replace(/^import Stripe .*$/m, '').replace(/^import \{ createClient \}.*$/m, '').replace(/^import \{ pick \}.*$/m, '');
  let handler; const Deno = { env: { get: (k) => (k === 'KIL_CHECKOUT_PAUSED' ? (globalThis.__paused ? '1' : undefined) : k === 'STRIPE_SECRET_KEY' ? (globalThis.__key || ('sk_' + 'live_unittest')) : 'x') }, serve: (h) => { handler = h; } };
  new Function('Deno', 'Stripe', 'createClient', 'pick', src)(Deno, Stripe, () => admin, pick);
  const post = async (body, tok) => { const r = await handler(new Request('https://x/f', { method: 'POST', headers: { authorization: 'Bearer ' + (tok || 'tok') }, body: JSON.stringify(body) })); return { status: r.status, j: await r.json() }; };
  const raw = (body, tok) => handler(new Request('https://x/f', { method: 'POST', headers: { authorization: 'Bearer ' + (tok || 'tok') }, body: JSON.stringify(body) }));
  const postPaused = async (body) => { const r = await handler(new Request('https://x/f', { method: 'POST', headers: { authorization: 'Bearer tok' }, body: JSON.stringify(body) })); globalThis.__paused = false; return { status: r.status, j: await r.json() }; };
  return { state, post, raw, postPaused };
}
const RID = 'req_0123456789abcdef';
test('server: a repeated click (same request id) gives one pending order and one Stripe session, same url', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const s = await server(); const body = { profile_slug: 'a-band', item: 'logo-design', client_request_id: RID };
  const [x, y, z] = [await s.post(body), await s.post(body), await s.post(body)];
  assert.deepEqual([x.status, y.status, z.status], [200, 200, 200]); assert.equal(x.j.url, y.j.url); assert.equal(y.j.url, z.j.url);
  assert.equal(s.state.orders.length, 1); assert.equal(s.state.creates, 1);
  assert.equal(s.state.orders[0].client_request_id, RID); assert.equal(s.state.orders[0].stripe_session_id, 'cs_test_1');
});
test('server: a lost reply is retried with the same id and returns the same session (the client never saw the first answer)', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const s = await server(); const body = { profile_slug: 'a-band', item: 'logo-design', client_request_id: RID };
  await s.post(body);                                   // reply "lost"
  const again = await s.post(body);
  assert.equal(again.status, 200); assert.equal(s.state.orders.length, 1); assert.equal(s.state.creates, 1);
  const other = await s.post({ ...body, client_request_id: 'req_fedcba9876543210' });   // a genuinely new attempt is a new order
  assert.equal(other.status, 200); assert.equal(s.state.orders.length, 2);
});
test('server: a failed session-link save is an error, not a success; the retry returns the same session and links it, no duplicate', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const s = await server(); s.state.failLink = 1; const body = { profile_slug: 'a-band', item: 'logo-design', client_request_id: RID };
  const bad = await s.post(body);
  assert.equal(bad.status, 500); assert.ok(!bad.j.url, 'no checkout url on a failed link save'); assert.equal(s.state.orders[0].stripe_session_id, null);
  const good = await s.post(body);
  assert.equal(good.status, 200); assert.equal(good.j.url, 'https://checkout.stripe.com/c/pay/cs_test_1');
  assert.equal(s.state.orders.length, 1); assert.equal(s.state.creates, 1); assert.equal(s.state.orders[0].stripe_session_id, 'cs_test_1');
});
test('server: a legacy call with NO id is accepted (server-made id, logged); a malformed id is 400; a reused id for another item or a paid order is 409; no new row or session', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const s = await server(); const warn = console.warn; const logged = []; console.warn = (...a) => logged.push(a.join(' '));
  try {
    const legacy = await s.post({ profile_slug: 'a-band', item: 'logo-design' });
    assert.equal(legacy.status, 200); assert.match(s.state.orders[0].client_request_id, /^srv_[0-9a-f]{32}$/); assert.equal(logged.length, 1); assert.match(logged[0], /legacy/);
  } finally { console.warn = warn; }
  assert.equal((await s.post({ profile_slug: 'a-band', item: 'logo-design', client_request_id: 'short' })).status, 400);
  assert.equal((await s.post({ profile_slug: 'a-band', item: 'logo-design', client_request_id: 12345678901234567 })).status, 400);
  assert.equal(s.state.orders.length, 1); assert.equal(s.state.creates, 1);
  await s.post({ profile_slug: 'a-band', item: 'logo-design', client_request_id: RID });
  assert.equal((await s.post({ profile_slug: 'a-band', item: 'event-flyer', client_request_id: RID })).status, 409);
  s.state.orders[1].status = 'paid';
  assert.equal((await s.post({ profile_slug: 'a-band', item: 'logo-design', client_request_id: RID })).status, 409);
  assert.equal(s.state.orders.length, 2); assert.equal(s.state.creates, 2);
  assert.equal((await s.post({ profile_slug: 'a-band', item: 'logo-design', client_request_id: RID }, 'bad')).status, 401);
  assert.equal((await s.post({ profile_slug: 'not-mine', item: 'logo-design', client_request_id: 'req_aaaaaaaaaaaaaaaa' })).status, 403);
});
// ── end to end: the REAL client driving the REAL handler over fake Stripe + DB ────
async function e2e(wrap) {
  const s = await server();
  const c = client({ search: '?slug=a-band', fetch: (url, init) => {
    if (/plan_orders/.test(url)) { const m = /client_request_id=eq\.([^&]+)/.exec(url); return ok(s.state.orders.filter((o) => o.client_request_id === m[1]).map((o) => ({ status: o.status }))); }
    const body = JSON.parse(init.body); const run = () => s.raw(body);
    return wrap ? wrap(run, init) : run();
  } });
  return { s, c };
}
test('e2e: first link save fails, the user taps Try again: same id, ONE order, ONE session, and the user lands on that session', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const { s, c } = await e2e(); s.state.failLink = 1;
  c.click(); await tick(30);
  assert.deepEqual(c.nav, [], 'no success, no mailto'); assert.equal(s.state.creates, 1); assert.equal(s.state.orders[0].stripe_session_id, null);
  c.w.document.querySelector('[data-pay-retry]').click(); await tick(30);
  const ids = c.checkout().map((x) => x.body.client_request_id); assert.equal(ids.length, 2); assert.equal(ids[0], ids[1]);
  assert.equal(s.state.orders.length, 1); assert.equal(s.state.creates, 1); assert.equal(s.state.orders[0].stripe_session_id, 'cs_test_1');
  assert.deepEqual(c.nav, ['https://checkout.stripe.com/c/pay/cs_test_1']);
});
test('e2e: a 502 from the gateway after the server finished, and a client timeout, both keep the id: ONE order, ONE session', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const a = await e2e((run, init) => run().then(() => ({ ok: false, status: 502, json: () => Promise.reject(new Error('html')) })));   // server did the work, the reply became a 502
  a.c.click(); await tick(30); assert.deepEqual(a.c.nav, []); assert.ok(a.c.w.document.querySelector('[data-pay-retry]'));
  const real = a.c.w.fetch; a.c.w.fetch = (u, i) => real(u, i);   // same stub; retry hits it again (still 502): the id must still not change
  a.c.w.document.querySelector('[data-pay-retry]').click(); await tick(30);
  assert.equal(new Set(a.c.checkout().map((x) => x.body.client_request_id)).size, 1); assert.equal(a.s.state.orders.length, 1); assert.equal(a.s.state.creates, 1);
  let n = 0;
  const b = await e2e((run, init) => (++n === 1 ? new Promise((_, rej) => { run(); init.signal.addEventListener('abort', () => rej(new Error('aborted'))); }) : run()));   // reply never arrives
  b.c.w.KIL_PAY_TIMEOUT_MS = 40; b.c.click(); await tick(120);
  assert.deepEqual(b.c.nav, [], 'timeout: no mailto'); b.c.w.document.querySelector('[data-pay-retry]').click(); await tick(40);
  assert.equal(new Set(b.c.checkout().map((x) => x.body.client_request_id)).size, 1); assert.equal(b.s.state.orders.length, 1); assert.equal(b.s.state.creates, 1);
  assert.deepEqual(b.c.nav, ['https://checkout.stripe.com/c/pay/cs_test_1']);
});
test('e2e: two concurrent requests with one id (two tabs sharing it, or a retry racing the first): one order, one session, the loser is told to retry (503), never a terminal 4xx', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const s = await server(); s.state.createDelay = 30; const body = { profile_slug: 'a-band', item: 'logo-design', client_request_id: RID };
  const [x, y] = await Promise.all([s.raw(body), s.raw(body)]);
  assert.deepEqual([x.status, y.status].sort(), [200, 503]); assert.equal(s.state.orders.length, 1); assert.equal(s.state.creates, 1);
  const again = await s.raw(body); assert.equal(again.status, 200); assert.equal(s.state.creates, 1);
  const { c } = await e2e(() => Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({ error: 'busy' }) })); c.click(); await tick(30);
  assert.ok(c.w.document.querySelector('[data-pay-retry]'), '503 shows Try again and keeps the id');
});
test('e2e: paid, cancelled and expired end the id: the client falls back to the email, and the next click makes a NEW order and session', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  for (const how of ['paid', 'cancelled', 'expired']) {
    const { s, c } = await e2e();
    c.click(); await tick(30); const first = c.checkout()[0].body.client_request_id; assert.equal(c.nav.length, 1);   // lands on Stripe
    c.w.dispatchEvent(new c.w.Event('pageshow')); const pe = new c.w.Event('pageshow'); pe.persisted = true; c.w.dispatchEvent(pe);   // back from Stripe
    if (how === 'expired') [...s.state.sessions.values()][0].status = 'expired'; else s.state.orders[0].status = how;
    c.click(); await tick(30);
    assert.equal(c.checkout()[1].body.client_request_id, first, how + ': same id is sent'); assert.equal(c.nav[c.nav.length - 1], 'mailto:x@y.z', how + ': 409 is terminal'); assert.equal(s.state.creates, 1, how + ': no duplicate session');
    c.click(); await tick(30);
    assert.notEqual(c.checkout()[2].body.client_request_id, first, how + ': rotated after the 409'); assert.equal(s.state.orders.length, 2); assert.equal(s.state.creates, 2);
    assert.equal(c.nav[c.nav.length - 1], 'https://checkout.stripe.com/c/pay/cs_test_2');
  }
});
test('e2e: Stripe session complete but the webhook has not marked the order paid: 202 payment_processing, id KEPT, no email fallback, no new checkout; it settles when the order reads paid', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const { s, c } = await e2e(); c.w.KIL_PAY_POLL_MS = 15;
  c.click(); await tick(30); const first = c.checkout()[0].body.client_request_id; assert.equal(c.nav.length, 1);
  const pe = new c.w.Event('pageshow'); pe.persisted = true; c.w.dispatchEvent(pe);
  [...s.state.sessions.values()][0].status = 'complete';          // customer paid; webhook is late
  c.click(); await tick(40);
  assert.equal(s.state.orders.length, 1); assert.equal(s.state.creates, 1); assert.equal(c.nav.length, 1, 'no mailto and no second Stripe redirect');
  assert.match(c.w.document.querySelector('[data-pay-err]').textContent, /Checking payment status/);
  c.click(); await tick(20); assert.equal(c.checkout().length, 2, 'while confirming, clicks do not start anything');
  assert.equal(c.checkout()[1].body.client_request_id, first, 'id kept');
  s.state.orders[0].status = 'paid'; await tick(60);
  assert.match(c.w.document.querySelector('[data-pay-err]').textContent, /Payment confirmed/); assert.equal(c.w.sessionStorage.length, 0, 'id cleared only after the order read paid');
  c.click(); await tick(30); assert.notEqual(c.checkout()[2].body.client_request_id, first); assert.equal(s.state.orders.length, 2);
  const direct = await server(); const b = { profile_slug: 'a-band', item: 'logo-design', client_request_id: RID }; await direct.post(b);
  [...direct.state.sessions.values()][0].status = 'complete'; const r = await direct.post(b); assert.deepEqual([r.status, r.j], [202, { state: 'payment_processing' }]); assert.equal(direct.state.orders.length, 1); assert.equal(direct.state.creates, 1);
});
test('e2e: Stripe idempotency_error (same key, changed parameters) is a terminal 409: the orphan order is cancelled, the id rotates, the next click starts fresh', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const { s, c } = await e2e(); s.state.failLink = 1; s.state.mismatch = false;
  c.click(); await tick(30); const first = c.checkout()[0].body.client_request_id;
  s.state.mismatch = true;                                           // the retry hits a key Stripe saw with other parameters
  c.w.document.querySelector('[data-pay-retry]').click(); await tick(30);
  assert.equal(c.nav[c.nav.length - 1], 'mailto:x@y.z', '409 is terminal, not a Try again loop'); assert.equal(c.w.document.querySelector('[data-pay-retry]'), null);
  assert.equal(s.state.orders[0].status, 'cancelled', 'orphan pending order closed');
  c.click(); await tick(30);
  assert.notEqual(c.checkout()[2].body.client_request_id, first); assert.equal(s.state.orders.length, 2); assert.equal(c.nav[c.nav.length - 1].startsWith('https://checkout.stripe.com/'), true);
});
test('Stripe metadata carries the signed-in owner_id on the session, the payment intent / subscription, so the webhook orphan check can match the owner', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  for (const item of ['logo-design', 'general_monthly']) {
    const s = await server(); await s.post({ profile_slug: 'a-band', item, client_request_id: RID });
    const p = [...s.state.sessions.values()][0].params, want = { plan_order_id: '1', item, profile_slug: 'a-band', owner_id: 'u1' };
    assert.deepEqual(p.metadata, want); assert.deepEqual((p.payment_intent_data || p.subscription_data).metadata, want);
  }
  assert.match(R('supabase/functions/kil-plan-checkout/index.ts'), /owner_id: u\.user\.id \}/);
});
test('CI runs the plan-orders PGlite proof: tests/*.mjs is in the node test job and KIL_PGLITE is set there (so it is not skipped)', () => {
  const wf = R('.github/workflows/node-tests.yml');
  assert.match(wf, /node --test [^\n]*tests\/\*\.mjs/); assert.match(wf, /KIL_PGLITE: \$\{\{ github\.workspace \}\}\/node_modules\/@electric-sql\/pglite/);
  assert.ok(fs.existsSync(path.join(__dirname, 'plan-orders-request-id.pglite.test.mjs')));
  assert.match(R('package.json'), /"@electric-sql\/pglite"/);
});
test('kill switch: KIL_CHECKOUT_PAUSED=1 answers 503 before any row or Stripe session, and the page treats it as Try again with the same id', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const s = await server(); const env = process.env; globalThis.__paused = true;
  const b = { profile_slug: 'a-band', item: 'logo-design', client_request_id: RID };
  const r = await s.postPaused(b); assert.equal(r.status, 503); assert.equal(s.state.orders.length, 0); assert.equal(s.state.creates, 0);
  const { c } = await e2e(() => Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({ error: 'paused' }) })); c.click(); await tick(30);
  assert.ok(c.w.document.querySelector('[data-pay-retry]')); assert.deepEqual(c.nav, []);
  assert.equal((await s.post(b)).status, 200, 'unpaused again: works and the same id is honoured'); void env;
});
test('rollback runbook: PRIMARY is logical (pause the new function, keep additive columns, revert JS only if needed); the destructive SQL rollback is last resort with its caveats; prod has 0 rows', () => {
  const up = R('db/drafts/2026-12-25-plan-orders-request-id.sql'), head = up.slice(0, up.indexOf('-- DRAFT, NOT APPLIED.'));
  assert.match(head, /ROLLBACK RUNBOOK/); const at = (re) => { const m = re.exec(head); assert.ok(m, String(re)); return m.index; };
  const order = [at(/PRIMARY ROLLBACK IS LOGICAL/), at(/1\. PAUSE the NEW function[^\n]*KIL_CHECKOUT_PAUSED=1/), at(/2\. Revert the page JS[^\n]*only if needed/), at(/3\. Fix forward, then UNPAUSE/), at(/LAST RESORT ONLY[^\n]*rollback\.sql[^\n]*DESTRUCTIVE/)];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(head, /Keep the column, the check and the unique index/); assert.match(head, /PREVIOUS function ignores it AND ignores request ids/); assert.match(head, /stale tabs outlive the cache/);
  assert.match(head, /second order and session/); assert.match(head, /plan_orders had 0 rows when read \(KODE, 12-25 14:50 PT\)/); assert.match(head, /export it first/);
  assert.match(R('supabase/functions/kil-plan-checkout/index.ts'), /Deno\.env\.get\("KIL_CHECKOUT_PAUSED"\) === "1"\) return json\(\{ error: "checkout is paused/);
});
test('draft SQL + rollback exist, are unapplied drafts, and match the function', () => {
  const up = R('db/drafts/2026-12-25-plan-orders-request-id.sql'), down = R('db/drafts/2026-12-25-plan-orders-request-id.rollback.sql'), fn = R('supabase/functions/kil-plan-checkout/index.ts');
  assert.match(up, /DRAFT, NOT APPLIED/); assert.match(up, /add column if not exists client_request_id text/); assert.match(up, /unique index if not exists plan_orders_owner_request_uq on public\.plan_orders \(owner_id, client_request_id\)/);
  assert.match(down, /drop index if exists public\.plan_orders_owner_request_uq/); assert.match(down, /drop column if exists client_request_id/);
  assert.match(fn, /idempotencyKey: `kilplan:\$\{u\.user\.id\}:\$\{rid\}`/); assert.match(fn, /client_request_id: rid/);
});

test('live only: kil-plan-checkout refuses (503 config_not_live) unless STRIPE_SECRET_KEY is sk_live_ or rk_live_; nothing is read, written or created; the prod check is not loosened by the tests (they inject a live-shaped key)', async (t) => {
  if (!strip) return t.skip('node lacks stripTypeScriptTypes');
  const s = await server(); const b = { profile_slug: 'a-band', item: 'logo-design', client_request_id: RID };
  try {
    for (const k of ['sk_test_x', 'rk_test_x', 'pk_live_x', 'whsec_x', ' ', 'x_sk_live_x']) { globalThis.__key = k; const r = await s.post(b); assert.equal(r.status, 503, k); assert.equal(r.j.error, 'config_not_live'); assert.equal(s.state.orders.length, 0, k); assert.equal(s.state.creates, 0, k); }
    for (const k of ['rk_live_x', 'sk_live_x']) { globalThis.__key = k; assert.equal((await s.post({ ...b, client_request_id: 'req_live_' + k })).status, 200, k); }
  } finally { delete globalThis.__key; }
  assert.match(R('supabase/functions/kil-plan-checkout/index.ts'), /\^\(sk\|rk\)_live_\/\.test\(Deno\.env\.get\("STRIPE_SECRET_KEY"\) \|\| ""\)\) return json\(\{ error: "config_not_live" \}, 503\)/);
});

test('account switch: a late checkout answer never moves the other account, and a signed-out pick keeps the plan', () => {
  assert.match(js, /if\(switched\(\)\)\{ release\(btn\); return; \}\n\s+if\(r\.ok&&j&&j\.state/, 'checked before any navigation from the answer');
  assert.match(js, /if\(switched\(\)\) return;\n\s+if\(e&&e\.terminal\)/);
  assert.match(js, /keepIntent\(item\); location\.href='\/signup\?plan='/);
});
