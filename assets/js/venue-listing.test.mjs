// node --test assets/js/venue-listing.test.mjs
// Self-serve venue listing, PR-A (flag LISTING_CONTROLS=false until venue-listing-DRAFT.sql is applied). Joe's rules 2026-12-13.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const L = createRequire(import.meta.url)('./venue-listing.js');
const HTML = read('venue.html'), MAIN = read('assets/js/pages/venue-main.js'), MOD = read('assets/js/venue-listing.js');

test('the flag ships OFF, and with it off nothing new runs: the legacy RPC, legacy claim prompt and no apply()', () => {
  assert.match(MAIN, /var LISTING_CONTROLS=false;/);
  assert.match(MAIN, /if\(LISTING_CONTROLS&&window\.KilVenueListing\) KilVenueListing\.apply\(/);
  assert.match(MAIN, /SB\.rpc\(LISTING_CONTROLS\?'submit_booking_request_v2':'submit_booking_request'/);
  assert.match(MAIN, /async function claim\(\)\{\n  if\(LISTING_CONTROLS&&window\.KilVenueListing\)/);
  assert.match(MAIN, /rpc\('claim_venue'/, 'the legacy path is still there for flag off');
  assert.ok(HTML.indexOf('venue-listing.js') > 0 && HTML.indexOf('venue-listing.js') < HTML.indexOf('venue-main.js'), 'module loads before venue-main');
});

test('booking: email on file -> form; phone only -> phone; neither (or unknown) -> hidden', () => {
  assert.equal(L.bookingView({ booking_mode: 'email' }), 'form');
  assert.equal(L.bookingView({ booking_mode: 'phone' }), 'phone');
  assert.equal(L.bookingView({ booking_mode: 'hide' }), 'hidden');
  assert.equal(L.bookingView({}), 'hidden'); assert.equal(L.bookingView(null), 'hidden');
});

test('rates are shown only when the owner chose rates; default is request a quote', () => {
  assert.equal(L.showRates({ rate_mode: 'rates' }), true);
  assert.equal(L.showRates({ rate_mode: 'quote' }), false); assert.equal(L.showRates({}), false);
});

test('claim proofs come from what the listing publishes; phone codes stay off until an SMS sender exists', () => {
  const v = { socials: { website: 'https://www.hallevents.com/rent' }, phone: '(714) 555-0100' };
  assert.deepEqual(L.claimMethods(v, {}), ['domain_email', 'site_code']);
  assert.deepEqual(L.claimMethods(v, { phoneCodes: true }), ['domain_email', 'site_code', 'phone_code']);
  assert.deepEqual(L.claimMethods({ phone: '7145550100' }, { phoneCodes: true }), ['phone_code']);
  assert.deepEqual(L.claimMethods({}, { phoneCodes: true }), []);
  assert.equal(L.emailMatchesSite('boss@hallevents.com', v), true);
  assert.equal(L.emailMatchesSite('boss@gmail.com', v), false);
  assert.equal(L.emailMatchesSite('boss@hallevents.com.evil.io', v), false);
  assert.equal(L.emailMatchesSite('boss@x.com', {}), false);
});

test('only a Stripe checkout address is ever followed', () => {
  assert.equal(L.checkoutUrlOk('https://checkout.stripe.com/c/pay/abc'), true);
  for (const u of ['http://checkout.stripe.com/x', 'https://checkout.stripe.com.evil.io/x', 'javascript:alert(1)', '//evil.io', '', null]) assert.equal(L.checkoutUrlOk(u), false, String(u));
});

const page = () => {
  const dom = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'https://keepitil.com/venue?v=hall', pretendToBeVisual: true });
  const d = dom.window.document;
  d.getElementById('vQuick').innerHTML = '<div class="q"><div class="val">120</div></div><div class="q"><div class="val">from $900</div></div><div class="q"><div class="val">Send a request below</div></div>';
  d.getElementById('vRooms').innerHTML = '<div class="card room"><div class="rn">A</div><div class="price"><span>Hr</span><span class="p">$900</span></div></div>';
  return { dom, d };
};
const sb = (features) => ({ rpc: async (n) => ({ data: n === 'listing_features' ? features : null }), auth: { getSession: async () => ({ data: { session: null } }) } });

test('hidden: no email, no phone -> the booking section, the hero button and the sticky bar are removed', async () => {
  const { d } = page();
  await L.apply({ slug: 'hall', booking_mode: 'hide' }, { doc: d, SB: sb(null) });
  assert.equal(d.getElementById('bookSec'), null); assert.equal(d.getElementById('sticky'), null); assert.equal(d.querySelector('.v-cta .btn.prim'), null);
});
test('phone only: the form becomes a call link and nothing is submitted through KEEPITIL', async () => {
  const { d } = page();
  await L.apply({ slug: 'hall', booking_mode: 'phone', phone: '(714) 555-0100' }, { doc: d, SB: sb(null) });
  const sec = d.getElementById('bookSec'); assert.ok(sec);
  assert.equal(sec.querySelector('input,textarea,select,#bSend'), null, 'no form controls');
  assert.match(sec.querySelector('a').getAttribute('href'), /^tel:\+17145550100$/);
  assert.equal(d.getElementById('sticky'), null);
});
test('email on file: the form stays', async () => {
  const { d } = page();
  await L.apply({ slug: 'hall', booking_mode: 'email', rate_mode: 'rates' }, { doc: d, SB: sb(null) });
  assert.ok(d.getElementById('bSend')); assert.ok(d.getElementById('sticky')); assert.ok(d.querySelector('#vRooms .price'), 'rates mode keeps the prices');
});
test('quote mode hides the room prices and says request a quote', async () => {
  const { d } = page();
  await L.apply({ slug: 'hall', booking_mode: 'email', rate_mode: 'quote' }, { doc: d, SB: sb(null) });
  assert.equal(d.querySelector('#vRooms .price'), null);
  assert.equal(d.querySelectorAll('#vQuick .val')[1].textContent, 'Request a quote');
});

test('reviews and ask-the-venue: OFF until the server says claimed + verified, and OFF if the call fails', async () => {
  for (const [feat, on] of [[null, false], [{ plan: 'free', verified: false, reviews: false, ask: false }, false], [{ plan: 'paid', verified: true, reviews: true, ask: true }, true]]) {
    const { d } = page();
    await L.apply({ slug: 'hall', booking_mode: 'email' }, { doc: d, SB: sb(feat) });
    const rev = d.getElementById('vReviews').closest('.sec'), ask = d.getElementById('askSec'), btn = d.querySelector('.v-cta .btn.neon');
    for (const e of [rev, ask, btn]) assert.equal(e.style.display === 'none', !on, e.id || e.className);
  }
  const { d } = page();
  await L.apply({ slug: 'hall', booking_mode: 'email' }, { doc: d, SB: { rpc: async () => { throw new Error('down'); }, auth: {} } });
  assert.equal(d.getElementById('askSec').style.display, 'none');
});

test('claim dialog: signed out -> sign-in link; no website/phone -> support route, no form', async () => {
  const { dom, d } = page();
  L.openClaim({ slug: 'hall', name: 'Hall', socials: { website: 'https://hallevents.com' } }, { doc: d, SB: sb(null), fnBase: 'https://x/functions/v1' });
  await new Promise((r) => setTimeout(r, 10));
  assert.match(d.querySelector('#claimDlg a.btn').getAttribute('href'), /^\/apply\?next=/);
  const s2 = { rpc: async () => ({}), auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } };
  L.openClaim({ slug: 'bare', name: 'Bare' }, { doc: d, SB: s2, fnBase: 'x' });
  await new Promise((r) => setTimeout(r, 10));
  assert.match(d.getElementById('claimDlg').textContent, /info@keepitil\.com/); assert.equal(d.querySelector('#claimDlg select'), null);
});

test('claim dialog, end to end with fakes: proof email -> code -> plan -> Stripe checkout address only', async () => {
  const { d } = page(); const calls = []; let went = null;
  const SB = { rpc: async (n, a) => { calls.push([n, a]); return { data: n === 'start_listing_claim' ? { claim_id: 'c1', method: 'domain_email' } : { ok: true } }; },
    auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } };
  globalThis.fetch = async (url, init) => ({ ok: true, json: async () => ({ url: 'https://checkout.stripe.com/c/pay/x' }), _u: url, _i: init });
  const v = { slug: 'hall', name: 'Hall', socials: { website: 'https://www.hallevents.com' } };
  L.openClaim(v, { doc: d, SB, fnBase: 'https://x/functions/v1', go: (u) => { went = u; } });
  const tick = () => new Promise((r) => setTimeout(r, 10));
  await tick();
  const click = (txt) => [...d.querySelectorAll('#claimDlg button')].find((b) => b.textContent === txt).click();
  const email = d.querySelector('#claimDlg input[type=email]');
  email.value = 'boss@gmail.com'; click('Continue'); await tick();
  assert.match(d.querySelector('.cmsg').textContent, /Use an email at hallevents\.com/); assert.equal(calls.length, 0, 'wrong domain never reaches the server');
  email.value = 'boss@hallevents.com'; click('Continue'); await tick();
  assert.deepEqual(calls[0], ['start_listing_claim', { p_kind: 'venue', p_slug: 'hall', p_method: 'domain_email', p_target: 'boss@hallevents.com' }]);
  d.querySelector('#claimDlg input').value = '123456'; click('Verify'); await tick();
  assert.equal(calls[1][0], 'confirm_listing_claim'); assert.equal(calls[1][1].p_code, '123456');
  click('$10 / month'); await tick(); await tick();
  assert.equal(went, 'https://checkout.stripe.com/c/pay/x');
});

test('no cannabis wording, no invented fee beyond Joe\'s two plan labels, no innerHTML with data in the module', () => {
  assert.doesNotMatch(MOD, /cannabis|dispensar|weed/i);
  assert.deepEqual([...MOD.matchAll(/\$\d{2,}[\d,]*(?: \/ \w+)?/g)].map((m) => m[0]).filter((x, i, a) => a.indexOf(x) === i).sort(), ['$10 / month', '$100 / year']);
  assert.doesNotMatch(MOD, /\.innerHTML\s*=/);
});
