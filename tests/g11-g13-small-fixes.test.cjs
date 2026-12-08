'use strict';
// G11-G13 (KEEPITIL web "done" gap list, 2026-12-05). Each check RUNS the shipped code in a vm, and each has a negative control.
// G11 /tickets: no BUY TICKETS on a show that is over (2 h after the start, the evEnded() rule).
// G12 create-event "You're live": the My events link shows for live events too, not only held ones.
// G13 footer: the Login link reads Profile (and goes to /profile) once signed in, like the mobile menu.
//     Since 2026-12-07 Profile is a nav item (and a footer nav link), so signed in the Login link HIDES instead of becoming a second Profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

function el() { return { style: {}, attrs: {}, textContent: '', innerHTML: '', setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; } }; }

// ---------- G11
function ticketsHtml(src, startsAt) {
  const els = {};
  const document = { getElementById: (id) => (els[id] = els[id] || el()) };
  const ctx = { window: {}, document, location: { pathname: '/tickets', search: '' }, URLSearchParams, console, setTimeout,
    KilTicketQr: { payload: () => '' }, qrcode: () => ({}) };
  vm.runInNewContext(src, ctx, { filename: 'tickets-main.js' });
  ctx.TIX = [{ row: { event_id: 1, slug: 's1', title: 'Show', starts_at: startsAt, qty: 1, price_cents: 1000 }, slug: 's1', title: 'Show' }];
  vm.runInContext('render()', vm.createContext(ctx));
  return els.ticketview.innerHTML;
}
const TIX = read('assets/js/pages/tickets-main.js');
const hoursFromNow = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

test('G11: an upcoming show keeps BUY TICKETS', () => {
  assert.match(ticketsHtml(TIX, hoursFromNow(48)), /BUY TICKETS/);
});
test('G11: a show that started 3 h ago (over) has no BUY TICKETS; the ticket and its date still render', () => {
  const h = ticketsHtml(TIX, hoursFromNow(-3));
  assert.doesNotMatch(h, /BUY TICKETS/); assert.match(h, /<h1>Show<\/h1>/);
});
test('G11: 1 h after the start (still on) keeps BUY TICKETS; an unknown start is not over', () => {
  assert.match(ticketsHtml(TIX, hoursFromNow(-1)), /BUY TICKETS/);
  assert.match(ticketsHtml(TIX, null), /BUY TICKETS/);
});
test('G11 NEGATIVE CONTROL: the old always-on button fails the past-show check', () => {
  const old = TIX.split("(past?'':'<a class=\"buymore\"").join("('<a class=\"buymore\"");
  assert.notEqual(old, TIX, 'control rewrote the button');
  assert.match(ticketsHtml(old, hoursFromNow(-3)), /BUY TICKETS/);
});

// ---------- G12
function doneFns(html) {
  const a = html.indexOf('function doneCopy('); const b = html.indexOf('function errText(', a);
  assert.ok(a > 0 && b > a, 'found doneCopy..showDone');
  return html.slice(a, b);
}
function runDone(src, status) {
  const els = { doneIcon: el(), doneH: el(), doneP: el(), doneDash: el() };
  els.doneDash.style.display = 'none';
  const ctx = { $: (id) => els[id] || null, console };
  vm.runInNewContext(src + '\nshowDone(' + JSON.stringify(status) + ', "", false, true);', ctx);
  return els;
}
const CE = read('create-event.html');
test('G12: a published event shows the My events link', () => {
  const e = runDone(doneFns(CE), 'published');
  assert.equal(e.doneDash.style.display, 'inline-block'); assert.match(e.doneDash.textContent, /My events/);
});
test('G12: drafts and held events still show it', () => {
  for (const st of ['draft', 'review']) assert.equal(runDone(doneFns(CE), st).doneDash.style.display, 'inline-block', st);
});
test('G12: the link goes to the dashboard (My events is its first panel)', () => {
  assert.match(CE, /<a class="btn ghost" id="doneDash" href="\/dashboard"/);
  assert.match(read('dashboard.html'), /<div class="panel on" id="tab-events">/);
});
test('G12 NEGATIVE CONTROL: the old held-only rule hides it on a live event', () => {
  const old = doneFns(CE).replace(/if\(\$\('doneDash'\)\)\{[^\n]*\}/, "if($('doneDash')) $('doneDash').style.display=c.held?'inline-block':'none';");
  assert.notEqual(old, doneFns(CE));
  assert.equal(runDone(old, 'published').doneDash.style.display, 'none');
});

// ---------- G13
const SHELL = read('keepitil-shell.js');
function applyAuth(src, session) {
  const a = src.indexOf('function applyAuthState('); const b = src.indexOf('  /* ══ SIGNED IN MEANS HAS A PROFILE', a);
  assert.ok(a > 0 && b > a, 'found applyAuthState');
  const foot = el(); foot.textContent = 'Login'; foot.attrs.href = '/apply';
  const document = { getElementById: (id) => (id === 'v3-foot-login' ? foot : null) };
  vm.runInNewContext(src.slice(a, b) + '\napplyAuthState(null, S);', { document, S: session, IS_MOBILE: false, RULES: {} });
  return foot;
}
test('G13: the footer renders the account link with an id the auth code can find', () => {
  assert.match(SHELL, /\+'<a href="\/apply" id="v3-foot-login">Login<\/a><\/nav>'/);
});
test('G13: signed in, the footer Login link hides (Profile is already a footer nav link), even on a page without the top nav', () => {
  const f = applyAuth(SHELL, { user: { id: 'u1' } });
  assert.equal(f.hidden, true);
  assert.match(SHELL, /\+DESTINATIONS\.map\(function\(d\)\{ return '<a href="'\+d\.href\+'">'\+d\.label\+'<\/a>'; \}\)\.join\(''\)\s*\n\s*\/\* Shop is a footer link/, 'the footer nav row renders DESTINATIONS, which holds Profile');
});
test('G13: signed out, it stays Login -> /apply', () => {
  const f = applyAuth(SHELL, null);
  assert.equal(f.textContent, 'Login'); assert.equal(f.attrs.href, '/apply');
  assert.equal(f.hidden, false);
});
test('G13 NEGATIVE CONTROL: without the footer update the link stays Login after sign-in', () => {
  const old = SHELL.replace(/    \/\* The footer account link tracks sign-in[^\n]*\n(?:[^\n]*\n)*?[^\n]*v3-foot-login[^\n]*\n/, '');
  assert.notEqual(old, SHELL);
  const f = applyAuth(old, { user: { id: 'u1' } });
  assert.equal(f.textContent, 'Login'); assert.notEqual(f.hidden, true, 'without the update a signed-in visitor would see Login next to Profile');
});
