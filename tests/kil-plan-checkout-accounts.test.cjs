'use strict';
// Checkout is bound to one account at a time (Echo, #761): a switch or sign-out drops retry, picker, polling and keys; the plan survives profile creation.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const js = fs.readFileSync(path.join(__dirname, '..', 'assets/js/kil-payments.js'), 'utf8');
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', K = 'sb-ovmqtzjfpzrbzrlkxwgw-auth-token';
const tok = (id) => JSON.stringify({ access_token: 'x.' + Buffer.from(JSON.stringify({ sub: id })).toString('base64url') + '.y' });
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const res = (status, body) => Promise.resolve({ ok: status < 300, status, json: async () => body });

function page({ user = A, owned = () => ['mine'], checkout = () => res(503, {}), order = () => res(200, [{ status: 'pending' }]) } = {}) {
  const w = new JSDOM('<body><a id="b" data-pay-item="general_monthly" href="#mail">Go</a></body>', { url: 'https://keepitil.com/profile', runScripts: 'outside-only' }).window;
  const calls = [];
  w.fetch = (u, o) => { calls.push({ url: u, o }); return /profile_owners/.test(u) ? res(200, owned().map((s) => ({ profile_slug: s }))) : /plan_orders/.test(u) ? order() : checkout(); };
  w.KIL_PAY_POLL_MS = 10;
  const signIn = (id) => { if (id) w.localStorage.setItem(K, tok(id)); else w.localStorage.removeItem(K); w.dispatchEvent(new w.Event('storage')); };
  if (user) w.localStorage.setItem(K, tok(user));
  w.eval(js);
  const posts = () => calls.filter((c) => /kil-plan-checkout/.test(c.url));
  return { w, calls, posts, signIn, click: () => w.document.getElementById('b').click() };
}

test("A's Try again is gone after a switch, and stays dead after switching back (A, B, A)", async () => {
  const p = page(); p.click(); await tick();
  const retry = p.w.document.querySelector('[data-pay-retry]'); assert.ok(retry, 'CONTROL: the 503 offers a retry');
  p.signIn(B); p.signIn(A);
  assert.equal(p.w.document.querySelector('[data-pay-retry]'), null);
  retry.click(); await tick();
  assert.equal(p.posts().length, 1, 'the old button sends nothing');
});

test('a retry tapped before any event is noticed still never sends A\'s profile under B', async () => {
  const p = page(); p.click(); await tick();
  p.w.localStorage.setItem(K, tok(B));
  p.w.document.querySelector('[data-pay-retry]').click(); await tick();
  assert.equal(p.posts().length, 1);
});

test('request ids are stored per account', async () => {
  const p = page(); p.click(); await tick();
  assert.ok(p.w.sessionStorage.key(0).startsWith('kilpay:' + A + '|mine|'));
});

test('a late answer after sign-out moves nothing', async () => {
  let done; const p = page({ checkout: () => new Promise((r) => { done = r; }) }); p.click(); await tick();
  p.signIn(null);
  done({ ok: false, status: 409, json: async () => ({}) }); await tick();
  assert.equal(p.w.location.hash, '');
});

test('payment polling stops on a switch: no note, no key removed', async () => {
  let paid = false;
  const p = page({ checkout: () => res(200, { state: 'payment_processing' }), order: () => res(200, [{ status: paid ? 'paid' : 'pending' }]) });
  p.click(); await tick();
  const key = p.w.sessionStorage.key(0);
  p.signIn(B); const before = p.calls.length; paid = true; await tick(60);
  assert.equal(p.calls.length, before, 'no further reads');
  assert.equal(p.w.document.querySelector('[data-pay-err]'), null);
  assert.ok(p.w.sessionStorage.getItem(key));
});

test('no profile yet: the plan is kept through profile creation, then offered; never for another account', async () => {
  let list = [];
  const p = page({ owned: () => list }); p.click(); await tick();
  assert.match(p.w.localStorage.getItem('kil-plan-intent'), /general_monthly/);
  assert.equal(p.w.document.getElementById('kil-plan-intent'), null, 'nothing to upgrade yet');
  p.signIn(B); await tick(); assert.equal(p.w.document.getElementById('kil-plan-intent'), null);
  p.signIn(A); await tick(); list = ['new-profile']; await tick(60);
  assert.ok(p.w.document.querySelector('#kil-plan-intent [data-pay-item="general_monthly"]'));
  assert.equal(p.posts().length, 0, 'offering never starts a checkout');
});

test('a draft saved with a plain-text event password is scrubbed, and the box is never saved', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'create-event.html'), 'utf8');
  const scrub = html.match(/\(function\(\)\{ try\{ var d=JSON\.parse\(localStorage\.getItem\(GUEST_KEY\)[^\n]*/)[0];
  const store = { k: JSON.stringify({ v: 1, f: { ev_password: { v: 'secret' }, title: { v: 'T' } } }) };
  new Function('localStorage', 'GUEST_KEY', scrub)({ getItem: (x) => store[x], setItem: (x, v) => { store[x] = v; } }, 'k');
  assert.doesNotMatch(store.k, /secret/); assert.match(store.k, /title/);
  assert.match(html, /el\.id==='ev_password'/);
});
