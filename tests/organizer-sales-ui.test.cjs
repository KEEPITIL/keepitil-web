'use strict';
// Organizer dashboard SALES (finish plan 2026-12-05: "sales graph, gross / net, views -> saves -> purchases funnel"; KODE: "gross/net, orders").
// kil-sales.js renders kil_event_sales (DRAFT SQL 20261205180000) inside each event card of kil-creator.js. Before the SQL the RPC is missing:
// load() is null, the slot stays hidden and the dashboard is exactly as today.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const S = require(path.join(ROOT, 'assets', 'js', 'kil-sales.js'));
const CREATOR = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'kil-creator.js'), 'utf8');
const DASH = fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8');
const MISSING = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.kil_event_sales' } };
const D = {
  slug: 'show', tz: 'America/Los_Angeles', gross_cents: 1700000, refunds_cents: 3000, net_cents: 1697000, buyer_fees_cents: 925,
  orders: 3, tickets: 6, checked_in: 5, refunded_orders: 1,
  by_day: [{ day: '2026-12-01', tickets: 3, cents: 9000 }, { day: '2026-12-03', tickets: 4, cents: 8000 }],
  funnel: { views: 40, saves: 2, orders: 3, rsvps: 1 },
  orders_list: [
    { at: '2026-12-03T21:00:00Z', buyer: 'cee', email: 'c@example.test', tier: 'GA', qty: 3, amount_cents: 6000, status: 'checked_in', checked_in: true, refunded_cents: 1000 },
    { at: '2026-12-03T20:00:00Z', buyer: '', email: '=HYPERLINK("http://x")', tier: '<b>GA</b>', qty: 1, amount_cents: 2000, status: 'refunded', checked_in: false, refunded_cents: 2000 }]
};
const sb = (answer) => ({ calls: [], rpc(n, a) { this.calls.push([n, a]); return typeof answer === 'function' ? answer() : Promise.resolve(answer); } });

test('load(): null before the SQL (missing function, error answer, throw, rejection); the data once the RPC answers', async () => {
  assert.equal(await S.load(sb(MISSING), 'show'), null);
  assert.equal(await S.load(sb({ data: { error: 'forbidden' }, error: null }), 'show'), null);
  assert.equal(await S.load({ rpc() { throw new Error('x'); } }, 'show'), null);
  assert.equal(await S.load(sb(() => Promise.reject(new Error('net'))), 'show'), null);
  const s = sb({ data: D, error: null });
  assert.equal(await S.load(s, 'show'), D);
  assert.deepEqual(s.calls, [['kil_event_sales', { p_slug: 'show' }]]);
});

test('money words: gross, refunded, net, counts; the buyer fee is shown apart and said not to come out of sales', () => {
  const { document } = new JSDOM('').window;
  const box = S.render(document, D);
  const nums = [...box.querySelectorAll('.sl-n')].map((n) => n.querySelector('span').textContent + '=' + n.querySelector('b').textContent);
  assert.deepEqual(nums, ['Gross ticket sales=$17,000.00', 'Refunded=$30.00', 'Net ticket sales=$16,970.00', 'Orders=3', 'Tickets=6', 'Checked in=5']);
  assert.match(box.querySelector('.sl-fee').textContent, /Buyers also paid \$9\.25 in KEEPITIL fees on top of the ticket price\. That fee is not taken from your sales\./);
  assert.equal(S.money(-5), '-$0.05'); assert.equal(S.money(null), '$0.00');
});

test('graph: one bar per day from the first sale to the last (gaps are zero), labelled for screen readers; no sales = a sentence, no graph', () => {
  assert.deepEqual(S.series(D.by_day).map((p) => [p.day, p.tickets]), [['2026-12-01', 3], ['2026-12-02', 0], ['2026-12-03', 4]]);
  const long = Array.from({ length: 90 }, (_, i) => ({ day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), tickets: 1, cents: 100 }));
  assert.equal(S.series(long).length, 60, 'at most the last 60 days');
  assert.deepEqual(S.series([{ day: 'nope', tickets: 9 }, null]), []);
  const { document } = new JSDOM('').window;
  const svg = S.render(document, D).querySelector('svg.sl-graph');
  assert.equal(svg.querySelectorAll('rect').length, 3);
  assert.equal(svg.getAttribute('aria-label'), 'Tickets sold per day: 7 over 3 days, from 2026-12-01 to 2026-12-03');
  assert.equal(svg.querySelectorAll('rect')[1].getAttribute('height'), '0');
  assert.equal(svg.querySelector('title').textContent, '2026-12-01: 3 tickets, $90.00');
  const none = S.render(document, Object.assign({}, D, { by_day: [], orders_list: [] }));
  assert.equal(none.querySelector('svg'), null); assert.match(none.textContent, /No ticket sales yet\./); assert.match(none.textContent, /No orders yet\./);
});

test('funnel: views -> saves -> orders with the share of views; zero views shows a dash, not NaN', () => {
  const { document } = new JSDOM('').window;
  const li = [...S.render(document, D).querySelectorAll('.sl-funnel li')].map((x) => x.textContent);
  assert.deepEqual(li, ['40 Page views', '2 Saves · 5% of views', '3 Orders · 7.5% of views']);
  const z = [...S.render(document, Object.assign({}, D, { funnel: { views: 0, saves: 0, orders: 0 } })).querySelectorAll('.sl-funnel li')].map((x) => x.textContent);
  assert.deepEqual(z, ['0 Page views', '0 Saves · — of views', '0 Orders · — of views']);
});

test('orders: text only (no markup from data), refunds per line, and a formula-safe CSV export', () => {
  const { document } = new JSDOM('').window;
  let got = null;
  const box = S.render(document, D, (name, text) => { got = { name, text }; });
  const lines = [...box.querySelectorAll('.sl-orders li')].map((x) => x.textContent);
  assert.match(lines[0], /@cee · 3 × GA · \$60\.00 · Checked in · \$10\.00 refunded$/);
  assert.match(lines[1], /=HYPERLINK\("http:\/\/x"\) · 1 × <b>GA<\/b> · \$20\.00 · Refunded$/);
  assert.ok([...box.querySelectorAll('b')].every((b) => !/GA/.test(b.textContent)), 'the tier name stayed text: no <b> element came from data');
  assert.equal(box.querySelector('.sl-orders').querySelectorAll('*').length, 2, 'two <li>, nothing parsed inside them');
  box.querySelector('button').click();
  assert.equal(got.name, 'show-orders.csv');
  const rows = got.text.split('\n');
  assert.equal(rows[0], 'time,buyer,email,tier,quantity,amount,status,checked_in,refunded');
  assert.match(rows[2], /,"'=HYPERLINK\(""http:\/\/x""\)",<b>GA<\/b>,1,\$20\.00,Refunded,no,\$20\.00$/);
});

test('mount(): before the SQL the slot stays hidden and empty; after, it fills', async () => {
  const { document } = new JSDOM('<div id="s" hidden></div>').window;
  const slot = document.getElementById('s');
  assert.equal(await S.mount(slot, sb(MISSING), 'show'), false);
  assert.equal(slot.hidden, true); assert.equal(slot.childNodes.length, 0);
  assert.equal(await S.mount(slot, sb({ data: D, error: null }), 'show'), true);
  assert.equal(slot.hidden, false); assert.ok(slot.querySelector('section.sl'));
});

test('wiring: the dashboard loads kil-sales.js before kil-creator.js; each event card gets a hidden sales slot fed by kil_event_sales', () => {
  const a = DASH.search(/<script src="\/assets\/js\/kil-sales\.js\?v=h[0-9a-f]{8}"><\/script>/), b = DASH.indexOf('/assets/js/kil-creator.js');
  assert.ok(a > 0 && a < b);
  assert.match(CREATOR, /if \(hnd\.mountSales\) \{ var sales = el\(doc, 'div', 'cr-sales'\); sales\.hidden = true; card\.appendChild\(sales\); hnd\.mountSales\(sales, slug\); \}/);
  assert.match(CREATOR, /mountSales: function \(slot, slug\) \{ return root\.KilSales && root\.KilSales\.mount \? root\.KilSales\.mount\(slot, supa, slug\) : Promise\.resolve\(false\); \}/);
  assert.match(DASH, /\.sl-nums\{display:grid/);
});

test('NEGATIVE CONTROL: a naive CSV (no formula guard) would hand a spreadsheet a live formula; a slot that is not hidden would show before the SQL', () => {
  const naive = '=HYPERLINK("http://x")';
  assert.match(naive, /^=/);
  assert.match(S.csvCell(naive), /^"'=/);
  const shown = CREATOR.replace("sales.hidden = true; ", '');
  assert.doesNotMatch(shown, /sales\.hidden = true;/);
});
