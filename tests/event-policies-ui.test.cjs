'use strict';
// Finish plan 2026-12-05, Create-an-event wizard: age policy, refund policy, online link; the buyer sees the refund policy before checkout.
// kil-event-policies.js is shared by /create-event (the form) and the event page (the line above Buy). Until DRAFT SQL 20261205140000 is applied the RPC
// does not exist: the wizard keeps the block hidden and sends none of the keys, and the event page shows nothing.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const P = require(path.join(ROOT, 'assets', 'js', 'kil-event-policies.js'));
const WIZ = fs.readFileSync(path.join(ROOT, 'create-event.html'), 'utf8');
const EVT = fs.readFileSync(path.join(ROOT, 'event.html'), 'utf8');
const EVJS = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'event-page.js'), 'utf8');

const rpc = (answer) => ({ calls: [], rpc(name, args) { this.calls.push([name, args]); return typeof answer === 'function' ? answer(name, args) : Promise.resolve(answer); } });

test('parse keeps only known values and https links; nothing set = null', () => {
  assert.deepEqual(P.parse({ age_policy: '21_plus', refund_policy: '7_days', online_url: 'https://live.example.com/x' }), { age: '21_plus', refund: '7_days', online: 'https://live.example.com/x' });
  assert.deepEqual(P.parse({ age_policy: 'kids', refund_policy: 'none', online_url: 'http://x.example.com' }), { age: null, refund: 'none', online: null });
  assert.equal(P.parse({ age_policy: null, refund_policy: null, online_url: null }), null);
  assert.equal(P.parse(null), null);
  for (const bad of ['javascript:alert(1)', 'https://u:p@x.example.com', 'https://a b.example.com', ' ', 'x'.repeat(501)]) assert.equal(P.httpsUrl(bad), null, bad);
});

test('the line above Buy reads in plain words', () => {
  assert.equal(P.line({ age: '21_plus', refund: '7_days' }), '21+ · Refunds up to 7 days before the event');
  assert.equal(P.line({ age: null, refund: 'none' }), 'No refunds');
  assert.equal(P.line(null), '');
});

test('render: text through textContent, the online link as a real https anchor, hidden when empty', () => {
  const { document } = new JSDOM('<div id="p" hidden></div>').window;
  const el = document.getElementById('p');
  P.render(el, P.parse({ age_policy: '18_plus', online_url: 'https://live.example.com/<b>' }), document);
  assert.equal(el.hidden, false);
  assert.equal(el.querySelector('.pol-line').textContent, '18+');
  const a = el.querySelector('a.pol-online');
  assert.equal(a.getAttribute('href'), 'https://live.example.com/%3Cb%3E'); assert.equal(a.rel, 'noopener noreferrer');
  assert.equal(el.querySelectorAll('b').length, 0, 'no markup from data');
  P.render(el, null, document);
  assert.equal(el.hidden, true); assert.equal(el.childNodes.length, 0);
});

test('supported(): true only when the RPC answers without an error; a missing function, a throw or a rejection is false', async () => {
  assert.equal(await P.supported(rpc({ data: null, error: null })), true);
  assert.equal(await P.supported(rpc({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })), false);
  assert.equal(await P.supported(rpc(() => Promise.reject(new Error('net')))), false);
  assert.equal(await P.supported({ rpc() { throw new Error('boom'); } }), false);
  const sb = rpc({ data: null, error: null }); await P.supported(sb);
  assert.deepEqual(sb.calls, [['get_event_policies', { p_slug: '-' }]]);
});

test('load(): paints the answer for this slug; before the SQL (error) the element stays hidden', async () => {
  const { document } = new JSDOM('<div id="p" hidden></div>').window;
  global.document = document;
  try {
    const el = document.getElementById('p');
    const sb = rpc({ data: { age_policy: 'all_ages', refund_policy: '24_hours', online_url: null }, error: null });
    await P.load(sb, 'my-show', el);
    assert.deepEqual(sb.calls, [['get_event_policies', { p_slug: 'my-show' }]]);
    assert.equal(el.textContent, 'All ages · Refunds up to 24 hours before the event');
    await P.load(rpc({ data: null, error: { code: 'PGRST202' } }), 'my-show', el);
    assert.equal(el.hidden, true);
  } finally { delete global.document; }
});

test('fromForm(): only listed values and an https link go in the payload', () => {
  const v = (value) => ({ value });
  assert.deepEqual(P.fromForm(v('18_plus'), v('7_days'), v(' https://x.example.com ')), { age_policy: '18_plus', refund_policy: '7_days', online_url: 'https://x.example.com/' });
  assert.deepEqual(P.fromForm(v(''), v('forever'), v('http://x')), { age_policy: null, refund_policy: null, online_url: null });
});

test('wizard wiring: block hidden by default, shown only after supported(); keys sent only when POL_ON; edit prefill; https check', () => {
  assert.match(WIZ, /<script src="\/assets\/js\/kil-event-policies\.js\?v=h[0-9a-f]{8}"><\/script>/);
  assert.match(WIZ, /<div class="addon" id="ad-pol" hidden>/);
  for (const id of ['age_policy', 'refund_policy', 'online_url']) assert.match(WIZ, new RegExp(`<label for="${id}">`));
  assert.match(WIZ, /var POL_ON=false;\nif\(supa && window\.KilEventPolicies\)\{ KilEventPolicies\.supported\(supa\)\.then\(function\(ok\)\{ if\(!ok\) return; POL_ON=true;/);
  assert.match(WIZ, /if\(POL_ON\)\{ var _pol=KilEventPolicies\.fromForm\(/);
  assert.match(WIZ, /if\(ev\.age_policy\) \$\('age_policy'\)\.value=ev\.age_policy;/);
  assert.match(WIZ, /The online link must be one https:\/\/ address\./);
  const opts = (id) => [...WIZ.match(new RegExp(`<select id="${id}">([\\s\\S]*?)</select>`))[1].matchAll(/value="([^"]*)"/g)].map((m) => m[1]).filter(Boolean);
  assert.deepEqual(opts('age_policy'), Object.keys(P.AGE));
  assert.deepEqual(opts('refund_policy'), Object.keys(P.REFUND));
});

test('event page wiring: the policy slot sits above the description and tickets; loaded only for KEEPITIL (non-external) events', () => {
  assert.match(EVT, /<script src="\/assets\/js\/kil-event-policies\.js\?v=h[0-9a-f]{8}"><\/script>\n<script src="\/assets\/js\/event-page\.js/);
  const slot = EVT.indexOf('id="ev-policy"'), tix = EVT.indexOf('id="sec-tickets"');
  assert.ok(slot > 0 && slot < tix, 'policy line comes before the ticket card (and its Buy button)');
  assert.match(EVJS, /if\(window\.KilEventPolicies\)\{ if\(!x\.is_external\) window\.KilEventPolicies\.load\(sb, ev\.slug, \$\('ev-policy'\)\); else window\.KilEventPolicies\.check\(sb, ev\.slug\); \}/, 'the policy line is drawn only for KEEPITIL events; imported ones get the delivery answer only (check draws nothing)');
});

test('NEGATIVE CONTROL: a wizard that always sends the keys, or an always-visible block, fails the wiring check', () => {
  const always = WIZ.replace('<div class="addon" id="ad-pol" hidden>', '<div class="addon" id="ad-pol">');
  assert.doesNotMatch(always, /<div class="addon" id="ad-pol" hidden>/);
  const noGate = WIZ.replace('if(POL_ON){ var _pol=', 'if(true){ var _pol=');
  assert.doesNotMatch(noGate, /if\(POL_ON\)\{ var _pol=KilEventPolicies\.fromForm\(/);
  assert.equal(P.parse({ age_policy: '<script>' }), null);
});
