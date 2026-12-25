'use strict';
// Run: node --test tests/event-ticket-trust.test.cjs
// Echo 2026-12-25: three trust gaps on the event page.
//  1. The URL could supply the ticket link / VIP link / price / JSON-LD Offer before the database answered. Now ticket data comes ONLY from the event's own record.
//  2. ?paid=1 alone printed "Your ticket is confirmed". Now it shows only when the signed-in buyer's own paid order for THIS event is read back; any miss or error shows nothing.
//  3. The About line called every source_url "the official seller". It now says "Tickets via <source>" and never "official".
// The REAL assets/js/event-page.js runs against the REAL event.html in jsdom, with a fake database client (fixtures only: no network, no orders, no payments).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'assets/js/event-page.js'), 'utf8');
const TEMPLATE = fs.readFileSync(path.join(ROOT, 'event.html'), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FUTURE = new Date(Date.now() + 14 * 864e5).toISOString();
const PAST = new Date(Date.now() - 14 * 864e5).toISOString();

const ROW = (o) => Object.assign({ id: 7, slug: 'sg-night', title: 'Night Shift', venue: 'The Hall', city: 'Los Angeles', state: 'CA', starts_at: FUTURE, ends_at: null, tz: 'America/Los_Angeles',
  status: 'published', is_external: true, source: 'seatgeek', source_url: 'https://seatgeek.com/night-shift-tickets/1', description: '', genres: 'electronic', cover_url: '' }, o || {});

// a chainable, awaitable fake query: every method returns itself, awaiting it gives { data: [] }
function chain(result) { const t = { then: (ok, no) => Promise.resolve(result).then(ok, no), catch: (no) => Promise.resolve(result).catch(no) }; return new Proxy(t, { get: (o, k) => (k in o ? o[k] : () => chain(result)) }); }

async function run({ query = '', row = ROW(), eventFails = false, session = { user: { id: 'u1' } }, tickets = { data: [] }, tiers = [], wait = 80 } = {}) {
  const dom = new JSDOM(TEMPLATE, { url: 'https://keepitil.com/event?e=sg-night' + query, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, calls = [];
  w.qrcode = () => ({ addData() {}, make() {}, createDataURL: () => 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' });
  w.fetch = () => Promise.reject(new Error('offline'));
  w.IntersectionObserver = function () { this.observe = () => {}; this.disconnect = () => {}; };
  w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, addEventListener() {} }));
  const sb = {
    auth: { getSession: () => Promise.resolve({ data: { session } }) },
    rpc: (name, args) => { calls.push(name); if (name === 'get_event_view') return eventFails ? Promise.reject(new Error('network down')) : Promise.resolve({ data: [row] }); if (name === 'get_my_tickets') return tickets instanceof Error ? Promise.reject(tickets) : Promise.resolve(tickets); return Promise.resolve({ data: null }); },
    from: (t) => chain({ data: t === 'ticket_tiers' ? tiers : [] }),
  };
  w.supabase = { createClient: () => sb };
  w.eval(SRC);
  await sleep(wait);
  const q = (s) => w.document.querySelector(s);
  const ld = () => { const e = w.document.getElementById('ld-event'); return e ? JSON.parse(e.textContent) : null; };
  return { w, q, ld, calls, ctas: () => q('#ev-ctas') ? q('#ev-ctas').innerHTML : '', about: () => (q('#ev-about') ? q('#ev-about').textContent : ''), paid: () => !!q('#ev-paid') || /ticket is confirmed/i.test(w.document.body.textContent), done: () => w.close() };
}

test('a normal source link: the ticket action, the About line and the Offer all come from the record, named by its real source', async () => {
  const r = await run();
  assert.match(r.ctas(), /href="https:\/\/seatgeek\.com\/night-shift-tickets\/1"/);
  assert.match(r.ctas(), /Get tickets on seatgeek\.com/);
  assert.match(r.about(), /Tickets via SeatGeek\. KEEPITIL does not sell or resell these tickets\./);
  assert.doesNotMatch(r.about(), /official/i, 'a distributor is never called official');
  assert.doesNotMatch(r.w.document.body.innerHTML, /official seller/i);
  assert.equal(r.ld().offers.url, 'https://seatgeek.com/night-shift-tickets/1');
  r.done();
});

test('an unknown source is labelled by its host, still never "official"', async () => {
  const r = await run({ row: ROW({ source: 'importer-x', source_url: 'https://www.somepromoter.example/e/9' }) });
  assert.match(r.about(), /Tickets via somepromoter\.example\./);
  assert.doesNotMatch(r.about(), /official/i);
  r.done();
});

test('a ticket address injected through the query string is ignored (hero, VIP, About, JSON-LD) even when it differs from the record', async () => {
  const evil = 'https://evil.example/pay';
  const r = await run({ query: '&tix=' + encodeURIComponent(evil) + '&vip=1&pr=1', row: ROW() });
  const all = r.w.document.documentElement.innerHTML;
  assert.doesNotMatch(all, /evil\.example/, 'the injected address appears nowhere on the page');
  assert.doesNotMatch(r.ctas(), /cta-vip/, 'no VIP button from ?vip=1');
  assert.match(r.ctas(), /seatgeek\.com\/night-shift-tickets\/1/);
  assert.equal(r.ld().offers.url, 'https://seatgeek.com/night-shift-tickets/1');
  r.done();
});

test('the injected address cannot show up BEFORE the record answers either (first paint)', async () => {
  const r = await run({ query: '&tix=' + encodeURIComponent('https://evil.example/pay') + '&vip=1', eventFails: true });
  assert.doesNotMatch(r.w.document.documentElement.innerHTML, /evil\.example/);
  assert.doesNotMatch(r.ctas(), /cta-tix|cta-vip/);
  assert.ok(!r.ld() || !r.ld().offers, 'no Offer from the URL');
  r.done();
});

test('a failed fetch shows no ticket action and no Offer', async () => {
  const r = await run({ eventFails: true });
  assert.doesNotMatch(r.ctas(), /<a /, 'no ticket link, no VIP link');
  assert.ok(!r.ld() || !r.ld().offers);
  r.done();
});

test('a record with no usable source address (or a javascript: one) gives no ticket action and no Offer', async () => {
  for (const bad of ['', null, 'javascript:alert(1)', 'data:text/html,x']) {
    const r = await run({ row: ROW({ source_url: bad }), query: '&tix=' + encodeURIComponent('https://evil.example/pay') });
    assert.doesNotMatch(r.ctas(), /<a /, String(bad));
    assert.doesNotMatch(r.w.document.documentElement.innerHTML, /evil\.example/, String(bad));
    assert.ok(!r.ld() || !r.ld().offers, String(bad));
    r.done();
  }
});

test('cancelled and ended events carry no ticket action or Offer', async () => {
  const c = await run({ row: ROW({ status: 'cancelled' }) });
  assert.doesNotMatch(c.ctas(), /cta-tix|cta-vip/); assert.ok(!c.ld() || !c.ld().offers); c.done();
  const e = await run({ row: ROW({ starts_at: PAST }) });
  assert.match(e.ctas(), /This event has ended/); assert.doesNotMatch(e.ctas(), /cta-tix|cta-vip/); assert.doesNotMatch(e.about(), /Tickets \/ info on/); e.done();
});

test('a fake confirmation marker (?paid=1 with no order) shows no success, and nothing is read without a session', async () => {
  const none = await run({ query: '&paid=1', tickets: { data: [] } });
  assert.equal(none.paid(), false, 'no paid order for this user = no success message');
  assert.ok(none.calls.includes('get_my_tickets'), 'it looked the order up');
  none.done();
  const anon = await run({ query: '&paid=1', session: null });
  assert.equal(anon.paid(), false); assert.ok(!anon.calls.includes('get_my_tickets')); anon.done();
});

test('fails closed: an error from the order lookup, or an order for a DIFFERENT event or not paid, shows no success', async () => {
  const err = await run({ query: '&paid=1', tickets: { error: { message: 'boom' } } }); assert.equal(err.paid(), false); err.done();
  const thrown = await run({ query: '&paid=1', tickets: new Error('network') }); assert.equal(thrown.paid(), false); thrown.done();
  const other = await run({ query: '&paid=1', tickets: { data: [{ event_id: 999, slug: 'other-event', status: 'paid' }] } }); assert.equal(other.paid(), false); other.done();
  const unpaid = await run({ query: '&paid=1', tickets: { data: [{ event_id: 7, slug: 'sg-night', status: 'pending' }] } }); assert.equal(unpaid.paid(), false); unpaid.done();
});

test('a real owned paid order for this event (fixture) DOES show the confirmation, and only with the marker', async () => {
  const order = { data: [{ order_id: 1, event_id: 7, slug: 'sg-night', status: 'paid', qty: 1 }] };
  const yes = await run({ query: '&paid=1', tickets: order });
  assert.equal(yes.paid(), true); assert.match(yes.q('#ev-paid').textContent, /Your ticket is confirmed/); yes.done();
  const nomarker = await run({ tickets: order });
  assert.equal(nomarker.paid(), false, 'no ?paid=1, no banner'); nomarker.done();
});

// OUR OWN events (not external): the hero Buy is driven by the tiers read from the database, points only at our own tickets card/checkout, and never at the URL.
const OWN = (o) => ROW(Object.assign({ is_external: false, source: null, source_url: null, slug: 'sg-night' }, o || {}));
const TIER = (o) => Object.assign({ id: 11, event_id: 7, name: 'General', price_cents: 2500, currency: 'usd', sort: 1, active: true, qty_total: 100, qty_sold: 0, description: '' }, o || {});

test('an own ticketed event shows the hero Buy, pointing to our own tickets card (checkout), and the tiers card still sells', async () => {
  const r = await run({ row: OWN(), tiers: [TIER()] });
  const a = r.q('#ev-ctas a.cta-tix');
  assert.ok(a, 'hero Buy present'); assert.equal(a.getAttribute('href'), '#sec-tickets'); assert.equal(a.getAttribute('target'), null);
  assert.match(a.textContent, /Buy tickets/);
  assert.equal(r.q('#ev-ctas').querySelectorAll('.cta-tix').length, 1, 'ONE ticket action');
  assert.ok(r.q('#sec-tickets .tixrow'), 'the tiers card is there');
  assert.ok(r.q(a.getAttribute('href')), 'the anchor target exists on the page');
  r.done();
});

test('an own event with ?tix injected still points only to our checkout', async () => {
  const r = await run({ row: OWN(), tiers: [TIER()], query: '&tix=' + encodeURIComponent('https://evil.example/pay') + '&vip=1' });
  const hrefs = [...r.w.document.querySelectorAll('#ev-ctas a')].map((x) => x.getAttribute('href'));
  assert.deepEqual(hrefs, ['#sec-tickets']);
  assert.doesNotMatch(r.w.document.documentElement.innerHTML, /evil\.example/);
  r.done();
});

test('an own event with no tiers, only closed tiers, a cancelled or an ended event shows no Buy', async () => {
  for (const [label, o] of [['no tiers', { tiers: [] }], ['sold-out tier only', { tiers: [TIER({ qty_total: 5, qty_sold: 5 })] }], ['cancelled', { row: OWN({ status: 'cancelled' }), tiers: [TIER()] }], ['ended', { row: OWN({ starts_at: PAST }), tiers: [TIER()] }]]) {
    const r = await run(Object.assign({ row: OWN() }, o));
    assert.equal(r.q('#ev-ctas a.cta-tix'), null, label); r.done();
  }
});

// ONE RULE: cancelled or ended = no purchase link and no Offer anywhere (hero, About, JSON-LD tier Offers and the source-link Offer).
test('a cancelled event that has NOT ended: no source link anywhere (About included) and no Offer, external or own', async () => {
  for (const [label, row, tiers] of [['external', ROW({ status: 'cancelled' }), []], ['own with tiers', OWN({ status: 'cancelled' }), [TIER()]]]) {
    const r = await run({ row, tiers });
    const html = r.w.document.documentElement.innerHTML;
    assert.equal(r.q('#ev-about a.seller'), null, label + ': no seller link in About');
    assert.doesNotMatch(html, /href="https:\/\/seatgeek\.com/, label + ': no purchase address on the page');
    assert.equal(r.q('#ev-ctas a'), null, label + ': no hero link');
    assert.equal(r.q('.cta-tix'), null, label);
    assert.ok(r.ld(), label + ': the Event node is still written'); assert.equal(r.ld().offers, undefined, label + ': no Offer');
    assert.match(r.ld().eventStatus, /EventCancelled/, label);
    r.done();
  }
});

test('an ended event: no source link anywhere and no Offer, external or own with tiers', async () => {
  for (const [label, row, tiers] of [['external', ROW({ starts_at: PAST }), []], ['own with tiers', OWN({ starts_at: PAST }), [TIER()]]]) {
    const r = await run({ row, tiers });
    assert.equal(r.q('#ev-about a.seller'), null, label);
    assert.doesNotMatch(r.w.document.documentElement.innerHTML, /href="https:\/\/seatgeek\.com/, label);
    assert.equal(r.q('.cta-tix'), null, label); assert.equal(r.q('.cta-vip'), null, label);
    assert.equal(r.ld().offers, undefined, label + ': no Offer');
    r.done();
  }
});

test('control: the same events, upcoming and not cancelled, DO keep the link and the Offer', async () => {
  const ext = await run({ row: ROW() }); assert.ok(ext.q('.cta-tix')); assert.ok(ext.ld().offers); ext.done();
  const own = await run({ row: OWN(), tiers: [TIER()] }); assert.ok(own.ld().offers && own.ld().offers.length === 1); own.done();
});

// The tiers card sells nothing on an ended or cancelled event, even when a tier's own window or stock is still open (create-checkout refuses it server side too).
test('an ended own event with an open tier: 0 open rows, every row says Event ended, the Buy foot is hidden, no hero Buy', async () => {
  const r = await run({ row: OWN({ starts_at: PAST }), tiers: [TIER(), TIER({ id: 12, name: 'VIP', price_cents: 9000 })], wait: 200 });
  assert.equal(r.q('#ev-tickets .tixrow:not(.closed)'), null, '0 open rows');
  assert.equal(r.w.document.querySelectorAll('#ev-tickets .tixrow.closed').length, 2);
  assert.match(r.q('#ev-tickets').textContent, /Event ended/);
  assert.equal(r.q('#ev-tickets .plus'), null, 'no stepper to add a ticket');
  assert.equal(r.q('#ev-tixfoot').style.display, 'none', 'foot hidden');
  assert.equal(r.q('.cta-tix'), null);
  r.done();
});

test('a cancelled own event with an open tier: rows closed, foot hidden; an upcoming one keeps open rows and the foot', async () => {
  const c = await run({ row: OWN({ status: 'cancelled' }), tiers: [TIER()], wait: 200 });
  assert.equal(c.q('#ev-tickets .tixrow:not(.closed)'), null); assert.equal(c.q('#ev-tixfoot').style.display, 'none'); c.done();
  const u = await run({ row: OWN(), tiers: [TIER()], wait: 200 });
  assert.ok(u.q('#ev-tickets .tixrow:not(.closed)')); assert.equal(u.q('#ev-tixfoot').style.display, 'flex'); u.done();
});
