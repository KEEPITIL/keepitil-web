// create-event.html payouts card: runs the page's REAL functions (init, payoutsPanel, refreshPayouts, payoutsDashboard, startPayouts are cut out of the page source)
// and the REAL assets/js/kil-payouts.js in a jsdom window, against a fake Supabase client and a fake fetch. No network, and the whole page is not loaded.
// Run: node --test assets/js/create-event-payouts.test.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require('jsdom');
const here = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(join(here, '../../create-event.html'), 'utf8');
const KP = readFileSync(join(here, 'kil-payouts.js'), 'utf8');

const SUPA_URL = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
const ANON = 'unit-test-anon-key';
const TOKEN = 'unit-test-user-access-token';
const UID = '6f1c2f0e-3b1a-4c8e-9d2a-0a1b2c3d4e5f';
const FEES = 'You can sell tickets. Buyers pay a 5% + $0.50 service fee per order. Organizers receive the full ticket price. The fee is non-refundable. Fees, payouts and rules.';
const NOT_CONNECTED = "Connect a Stripe account (about 2 minutes) so paid ticket money lands in your bank. Free events don't need this.";
const NEEDS_ACTION = 'Stripe needs a little more information before you can sell tickets.';

// the source of one function of the page's inline script (with its "async" when it has one)
function extract(name, html) {
  html = html || HTML;
  let start = html.indexOf('function ' + name + '(');
  assert.ok(start > 0, name + ' not found in create-event.html');
  if (html.slice(start - 6, start) === 'async ') start -= 6;
  let depth = 0;
  for (let i = html.indexOf('{', start); i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error('unbalanced ' + name);
}
const PAGE_FUNCS = ['startPayouts', 'payoutsPanel', 'refreshPayouts', 'payoutsDashboard', 'init'].map((n) => extract(n)).join('\n');

const J = (body, status) => ({ ok: (status || 200) < 300, status: status || 200, json: async () => body });
// NOTE: DOM nodes and windows are never handed to assert directly (a failing assert would try to print a whole jsdom tree); they are compared first, and the boolean is asserted.
const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 8; i++) await tick(); }

// o.search: the query string the organizer arrives with; o.stored: app_users.payouts_enabled; o.status / o.onboard: what the two functions answer (a value or fn(body));
// o.session: null = signed out; o.open: what window.open returns (default a fake tab), o.noPayoutsScript: kil-payouts.js failed to load.
function page(o) {
  o = o || {};
  const dom = new JSDOM('<!doctype html><body><div id="gate" style="display:none"></div><form id="form" style="display:none"></form><select id="orgSel"></select><div class="rail"><div class="railcard" id="first">preview</div></div></body>',
    { url: 'https://keepitil.com/create-event' + (o.search || ''), runScripts: 'outside-only', virtualConsole: new VirtualConsole() });
  const w = dom.window;
  const p = { w, doc: w.document, sent: [], alerts: [], opened: [], tab: null, addTier: 0 };
  const sess = o.session === undefined ? { access_token: TOKEN, user: { id: UID, is_anonymous: false } } : o.session;
  w.SUPA_URL = SUPA_URL; w.SUPA_KEY = ANON; w.MY_HANDLE = null; w.EDIT_SLUG = '';
  w.$ = (id) => w.document.getElementById(id);
  w.addTier = () => { p.addTier++; };
  w.prefillEdit = async () => {};
  w.alert = (m) => { p.alerts.push(String(m)); };
  w.open = (url, target) => { p.opened.push([url, target, p.sent.length]); p.tab = o.open === undefined ? { opener: 'the-editor-window', closed: false, location: { href: 'about:blank' }, close() { this.closed = true; } } : o.open; return p.tab; };
  w.supa = {
    supabaseKey: ANON,
    auth: { getSession: async () => ({ data: { session: sess } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { handle: 'ray', payouts_enabled: !!o.stored } }) }) }) }),
    rpc: async () => ({ data: null }),
  };
  w.fetch = async (url, init) => {
    const u = String(url);
    p.sent.push({ url: u, init, headers: Object.assign({}, init && init.headers), body: init && init.body ? JSON.parse(init.body) : undefined });   // headers copied out of the jsdom realm so deepEqual can compare them
    const pick = (a) => (typeof a === 'function' ? a(init && init.body ? JSON.parse(init.body) : {}) : a);
    if (u === SUPA_URL + '/functions/v1/connect-status') return pick(o.status === undefined ? J({ message: 'Requested function was not found' }, 404) : o.status);
    if (u === SUPA_URL + '/functions/v1/connect-onboard') return pick(o.onboard === undefined ? J({ error: 'stripe_error' }, 502) : o.onboard);
    throw new Error('unexpected fetch in test: ' + u);
  };
  if (!o.noPayoutsScript) w.eval(KP);
  // Guest-draft helpers (sign in at the final step, 2026-12-13) are not under test here: stubbed so init() runs its real path.
  w.eval('var GUEST; var GUEST_BANNERS = []; function guestBanner(t){ GUEST_BANNERS.push(t); } function restoreGuestDraft(){ return false; }');
  w.eval(PAGE_FUNCS);
  p.card = () => w.document.getElementById('payoutsCard');
  p.text = () => [...p.card().children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');   // badge, heading, note, button
  p.statusCalls = () => p.sent.filter((c) => c.url.endsWith('/connect-status'));
  p.onboardCalls = () => p.sent.filter((c) => c.url.endsWith('/connect-onboard'));
  p.click = async (id) => { w.document.getElementById(id).dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await settle(); };
  p.boot = async () => { await w.init(); await settle(); return p; };
  return p;
}

test('before connect-status is deployed (404) the page behaves as today: the card comes from the stored flag, in the same place, with the same words', async () => {
  const off = await page({ stored: false }).boot();
  assert.equal(off.doc.querySelector('.rail').firstElementChild === off.card(), true, 'first card of the rail');
  assert.equal(off.card().className, 'card');
  assert.equal(off.text(), 'Payouts Set up payouts to sell tickets ' + NOT_CONNECTED + ' Set up payouts');
  assert.equal(off.doc.getElementById('payoutsBtn').className, 'addtier');
  assert.equal(off.statusCalls().length, 1, 'stored flag false: it asked once, got a 404, and kept the card');
  const on = await page({ stored: true }).boot();
  assert.equal(on.card().querySelector('h3').textContent, 'Payouts connected ✓');
  assert.equal(on.card().querySelector('p.note').textContent, FEES);
  assert.equal(on.card().querySelector('p.note a').getAttribute('href'), '/organizer-fees');
  assert.equal(on.statusCalls().length, 1, 'asked once per load, like the dashboard bar; the 404 keeps the stored card');
  assert.equal(on.doc.getElementById('payoutsDashBtn') === null, true, 'no answer from Stripe: no "View payouts on Stripe" button that could not work');
  assert.equal(on.doc.getElementById('form').style.display, 'block'); assert.equal(on.addTier, 1, 'the rest of init still ran');
});

test('a new organizer back from Stripe (?payouts=done): the card follows Stripe\'s answer, the parameter is removed, the rest of the URL stays', async () => {
  const done = await page({ stored: false, search: '?payouts=done', status: J({ state: 'connected', due: 0, disabled_reason: null }) }).boot();
  assert.equal(done.card().querySelector('h3').textContent, 'Payouts connected ✓');
  assert.equal(done.card().querySelector('p.note').textContent, FEES);
  assert.equal(done.doc.querySelectorAll('#payoutsCard').length, 1, 'repainted in place, not a second card');
  assert.equal(done.doc.querySelector('.rail').firstElementChild === done.card(), true, 'still the first card of the rail');
  assert.equal(done.w.location.href, 'https://keepitil.com/create-event');
  // what was sent: the user's token, the anon key only as apikey, no action
  const c = done.statusCalls()[0];
  assert.deepEqual(c.headers, { Authorization: 'Bearer ' + TOKEN, apikey: ANON, 'Content-Type': 'application/json' }); assert.deepEqual(c.body, {});

  const retry = await page({ stored: false, search: '?e=big-night&payouts=retry', status: J({ state: 'needs_action', due: 2, disabled_reason: 'requirements.past_due' }) }).boot();
  assert.equal(retry.text(), 'Payouts Payouts need action ' + NEEDS_ACTION + ' Finish payout setup');
  assert.equal(retry.w.location.href, 'https://keepitil.com/create-event?e=big-night');

  // stored flag true but the organizer just came back: Stripe is asked, and its answer replaces the stored one
  const lost = await page({ stored: true, search: '?payouts=done', status: J({ state: 'needs_action', due: 1 }) }).boot();
  assert.equal(lost.statusCalls().length, 1); assert.equal(lost.card().querySelector('h3').textContent, 'Payouts need action');
  const stale = await page({ stored: true, search: '?payouts=done', status: J({ state: 'not_connected', stale: true }) }).boot();
  assert.equal(stale.text(), 'Payouts Set up payouts to sell tickets ' + NOT_CONNECTED + ' Set up payouts');

  // no usable answer: the parameter is still removed, and the card stays on the stored flag
  for (const status of [J({ error: 'stripe_unavailable' }, 502), J({ state: 'paused' }), () => Promise.reject(new TypeError('Failed to fetch'))]) {
    const p = await page({ stored: true, search: '?payouts=done', status }).boot();
    assert.equal(p.card().querySelector('h3').textContent, 'Payouts connected ✓'); assert.equal(p.w.location.search, '');
  }
  // an unrelated value is not "back from Stripe": the URL is left untouched (the usual one call per load still happens)
  const other = await page({ stored: true, search: '?payouts=1&e=x' }).boot();
  assert.equal(other.w.location.search, '?payouts=1&e=x'); assert.equal(other.statusCalls().length, 1);
});

test('stored flag false, no parameter: Stripe is still asked (an organizer who finished setup elsewhere becomes connected without a webhook)', async () => {
  const p = await page({ stored: false, status: J({ state: 'connected', due: 0 }) }).boot();
  assert.equal(p.statusCalls().length, 1); assert.equal(p.card().querySelector('h3').textContent, 'Payouts connected ✓');
  assert.equal(p.doc.getElementById('payoutsDashBtn') !== null, true);
});

test('signed out or anonymous: nothing is sent to connect-status', async () => {
  const anon = await page({ stored: false, search: '?payouts=done', session: { access_token: TOKEN, user: { id: UID, is_anonymous: true } }, status: J({ state: 'connected' }) }).boot();
  assert.equal(anon.sent.length, 0); assert.equal(anon.text().includes('Set up payouts to sell tickets'), true);
  const out = page({ stored: false, session: null, status: J({ state: 'connected' }) });
  await out.boot();
  assert.equal(out.sent.length, 0); assert.equal(out.card() === null, true, 'signed out: no payouts card');
  // signed out builds the event first and logs in at the final step (2026-12-13): the form shows, the gate does not
  assert.equal(out.doc.getElementById('gate').style.display, 'none'); assert.equal(out.doc.getElementById('form').style.display, 'block');
  assert.equal(out.w.GUEST, true);
});

test('"Finish payout setup" and "Set up payouts" both run the existing startPayouts: Authorization only (works against the deployed v52), and the button gets its own label back on failure', async () => {
  for (const [status, label] of [[J({ state: 'needs_action', due: 1 }), 'Finish payout setup'], [J({ state: 'not_connected' }), 'Set up payouts']]) {
    const p = await page({ stored: false, status, onboard: J({ error: 'stripe_error' }, 502) }).boot();
    const btn = p.doc.getElementById('payoutsBtn');
    assert.equal(btn.textContent, label); assert.equal(btn.className, 'addtier'); assert.equal(btn.type, 'button');
    await p.click('payoutsBtn');
    assert.equal(p.onboardCalls().length, 1);
    assert.equal(p.onboardCalls()[0].init.method, 'POST');
    assert.deepEqual(p.onboardCalls()[0].headers, { Authorization: 'Bearer ' + TOKEN }, 'no apikey header: the deployed function\'s CORS list does not allow it');
    assert.equal(btn.textContent, label, 'label restored'); assert.equal(btn.disabled, false);
    assert.deepEqual(p.alerts, ['Payouts: stripe_error']);
  }
  // a network failure restores the label too
  const net = await page({ stored: false, status: J({ state: 'needs_action' }), onboard: () => Promise.reject(new TypeError('Failed to fetch')) }).boot();
  await net.click('payoutsBtn');
  assert.equal(net.doc.getElementById('payoutsBtn').textContent, 'Finish payout setup'); assert.deepEqual(net.alerts, ['Could not start payout setup.']);
});

test('"View payouts on Stripe": a tab is opened inside the click, the link is asked with action "dashboard", and the tab goes to the Stripe link with no opener', async () => {
  const p = await page({ stored: true, status: (b) => J({ state: 'connected', due: 0, dashboard_url: b.action === 'dashboard' ? 'https://connect.stripe.com/express/abc123' : undefined }) }).boot();
  const btn = p.doc.getElementById('payoutsDashBtn');
  assert.equal(btn.textContent, 'View payouts on Stripe'); assert.equal(btn.className, 'addtier', 'the same secondary button style as the rest of the page'); assert.equal(btn.type, 'button');
  assert.equal(p.doc.getElementById('payoutsMsg').hidden, true, 'the message line takes no room until it is needed');
  await p.click('payoutsDashBtn');
  assert.deepEqual(p.opened, [['about:blank', '_blank', 1]], 'opened once, inside the click, before the dashboard request was sent (the 1 is the page-load check)');
  assert.equal(p.statusCalls().length, 2); assert.deepEqual(p.statusCalls()[1].body, { action: 'dashboard' });
  assert.equal(p.tab.location.href, 'https://connect.stripe.com/express/abc123'); assert.equal(p.tab.opener, null); assert.equal(p.tab.closed, false);
  assert.equal(btn.textContent, 'View payouts on Stripe'); assert.equal(btn.disabled, false);
  assert.equal(p.w.location.href, 'https://keepitil.com/create-event', 'the editor itself did not navigate');
});

test('"View payouts on Stripe": a link that is not Stripe\'s, or no answer, opens nothing: the blank tab is closed and a short line says so', async () => {
  const answers = {
    'foreign link': J({ state: 'connected', dashboard_url: 'https://evil.example/express/abc' }),
    'http link': J({ state: 'connected', dashboard_url: 'http://connect.stripe.com/express/abc' }),
    'lookalike host': J({ state: 'connected', dashboard_url: 'https://connect.stripe.com.evil.example/x' }),
    'script link': J({ state: 'connected', dashboard_url: 'javascript:alert(1)' }),
    'no link': J({ state: 'connected' }),
    'function not deployed': J({}, 404),
    'offline': () => Promise.reject(new TypeError('Failed to fetch')),
  };
  for (const [name, answer] of Object.entries(answers)) {
    // the page-load check says connected (so the button is offered); only the dashboard request gets the bad answer
    const status = (b) => (b.action === 'dashboard' ? (typeof answer === 'function' ? answer(b) : answer) : J({ state: 'connected', due: 0 }));
    const p = await page({ stored: true, status }).boot();
    await p.click('payoutsDashBtn');
    assert.equal(p.tab.closed, true, name); assert.equal(p.tab.location.href, 'about:blank', name + ': the tab never left about:blank');
    const msg = p.doc.getElementById('payoutsMsg');
    assert.equal(msg.textContent, 'Could not open Stripe just now. Try again in a moment.', name); assert.equal(msg.hidden, false); assert.equal(msg.querySelector('a') === null, true);
    assert.equal(p.card().querySelector('h3').textContent, 'Payouts connected ✓', name);
    assert.equal(p.doc.getElementById('payoutsDashBtn').disabled, false);
  }
});

test('"View payouts on Stripe": when the browser blocks the new tab the Stripe link is offered as one safe link; when Stripe no longer says connected the card shows the real state', async () => {
  const blocked = await page({ stored: true, open: null, status: J({ state: 'connected', dashboard_url: 'https://connect.stripe.com/express/abc123' }) }).boot();
  await blocked.click('payoutsDashBtn');
  const a = blocked.doc.querySelector('#payoutsMsg a');
  assert.equal(a.getAttribute('href'), 'https://connect.stripe.com/express/abc123'); assert.equal(a.target, '_blank'); assert.equal(a.rel, 'noopener noreferrer'); assert.equal(a.textContent, 'Open your Stripe payouts');
  assert.equal(blocked.doc.getElementById('payoutsMsg').hidden, false);
  assert.equal(blocked.w.location.href, 'https://keepitil.com/create-event', 'the editor (and an unsaved event) is not navigated away');

  const lost = await page({ stored: true, status: (b) => (b.action === 'dashboard' ? J({ state: 'needs_action', due: 1, dashboard_url: 'https://connect.stripe.com/express/abc123' }) : J({ state: 'connected', due: 0 })) }).boot();
  await lost.click('payoutsDashBtn');
  assert.equal(lost.tab.closed, true, 'no dashboard for an account that is not ready');
  assert.equal(lost.text(), 'Payouts Payouts need action ' + NEEDS_ACTION + ' Finish payout setup');
  assert.equal(lost.doc.getElementById('payoutsDashBtn') === null, true);
});

test('if kil-payouts.js did not load, the page still works from the stored flag and offers no button that cannot work', async () => {
  const on = await page({ stored: true, noPayoutsScript: true, search: '?payouts=done' }).boot();
  assert.equal(on.card().querySelector('h3').textContent, 'Payouts connected ✓'); assert.equal(on.doc.getElementById('payoutsDashBtn') === null, true); assert.equal(on.sent.length, 0);
  const off = await page({ stored: false, noPayoutsScript: true }).boot();
  assert.equal(off.text(), 'Payouts Set up payouts to sell tickets ' + NOT_CONNECTED + ' Set up payouts'); assert.equal(off.sent.length, 0);
});

test('copy: the three cards use plain sentences with no em dash, and the fee sentence is unchanged', () => {
  const fn = extract('payoutsPanel');
  const strings = [...fn.matchAll(/wrap\.innerHTML='((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
  assert.equal(strings.length, 3, 'connected, needs action, not connected');
  for (const s of strings) assert.equal(/—|–/.test(s), false, s);
  assert.equal(strings.filter((s) => s.includes('You can sell tickets. Buyers pay a 5% + $0.50 service fee per order. Organizers receive the full ticket price. The fee is non-refundable.')).length, 1);
  assert.equal(strings.filter((s) => s.includes(NEEDS_ACTION)).length, 1);
  // NEGATIVE CONTROL: the dash detector sees one
  assert.equal(/—|–/.test('Stripe needs more — finish setup'), true);
  // the page functions under test are the page's own: a card function with the old boolean signature would not be found here
  assert.match(fn, /^function payoutsPanel\(state, live\)\{/);
  // the dashboard button exists only in the live (Stripe-answered) branch
  assert.match(fn, /\(live\?'<button type="button" class="addtier" id="payoutsDashBtn">/);
  assert.throws(() => extract('payoutsPanel', HTML.replace('function payoutsPanel(', 'function payoutsCard(')), /not found/);
});
