'use strict';
// KEEPITIL plan / service checkout: server-side allowlist matches the /services menu, the client never sends a price, the webhook marks plan_orders paid, the front end is flag-gated OFF.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const load = (f) => import(path.join(__dirname, '..', f));
const fn = R('supabase/functions/kil-plan-checkout/index.ts'), js = R('assets/js/kil-payments.js');

test('allowlist: General monthly/yearly plus every one-time /services menu item at the menu price; no Prime, no custom quote', async () => {
  const { ITEMS } = await load('supabase/functions/kil-plan-checkout/items.mjs');
  assert.deepEqual([ITEMS.general_monthly.cents, ITEMS.general_monthly.mode, ITEMS.general_yearly.cents, ITEMS.general_yearly.mode], [1000, 'subscription', 10000, 'subscription']);
  const menu = R('services/index.html'); const m = menu.slice(menu.indexOf('id="menu-offers"'), menu.indexOf('id="current-packages"'));
  let n = 0;
  for (const c of m.split('<article').slice(1)) {
    const key = /data-menu="([^"]+)"/.exec(c)[1], price = /<p class="price">\$(\d+)<\/p>/.exec(c);
    if (!price) { assert.ok(!ITEMS[key], key + ' is not a fixed one-time price, so it is not sold here'); continue; }
    n++; assert.equal(ITEMS[key].cents, Number(price[1]) * 100, key); assert.equal(ITEMS[key].mode, 'payment'); assert.match(c, new RegExp('data-pay-item="' + key + '"'));
  }
  assert.equal(n, 11);
  assert.ok(!Object.keys(ITEMS).some((k) => /prime/i.test(k)));
});
test('pick(): only own allowlist keys and valid slugs; the client price is ignored; prototype keys are refused', async () => {
  const { pick } = await load('supabase/functions/kil-plan-checkout/items.mjs');
  assert.deepEqual(pick({ profile_slug: 'groove-trooper', item: 'logo-design', cents: 1 }), { slug: 'groove-trooper', key: 'logo-design', name: 'Logo design', cents: 4900, mode: 'payment' });
  for (const bad of [null, {}, { profile_slug: 'a', item: 'prime_county' }, { profile_slug: 'a', item: 'constructor' }, { profile_slug: 'a', item: '__proto__' }, { profile_slug: 'A B', item: 'logo-design' }, { profile_slug: 'a', item: ['logo-design'] }]) assert.equal(pick(bad), null, JSON.stringify(bad));
});
test('function: owner check on profile_owners, pending row first, metadata, success/cancel urls, price_data (never a client price)', () => {
  assert.match(fn, /from\("profile_owners"\)[\s\S]*eq\("owner_id", u\.user\.id\)/);
  assert.ok(fn.indexOf('"plan_orders").insert') < fn.indexOf('checkout.sessions.create'));
  assert.match(fn, /metadata: meta/); assert.match(fn, /plan_order_id: String\(order\.id\), item: it\.key, profile_slug: it\.slug/);
  assert.match(fn, /\/profile\?slug=\$\{encodeURIComponent\(it\.slug\)\}&plan=paid/); assert.match(fn, /&plan=cancel/);
  assert.match(fn, /unit_amount: it\.cents/); assert.ok(!/body\.(cents|price|amount)|\.price_cents/.test(fn));
  assert.ok(!/cannabis|weed/i.test(fn + js));
});
test('webhook: a paid session with plan_order_id marks the row paid once; unpaid waits; amount mismatch or a retry goes to review', async () => {
  const { handlePlanOrder, planOrderId } = await load('supabase/functions/stripe-webhook/plan-order.mjs');
  const ev = (o, t) => ({ type: t || 'checkout.session.completed', data: { object: Object.assign({ id: 'cs_1', payment_status: 'paid', amount_total: 1000, metadata: { plan_order_id: '7', item: 'general_monthly', profile_slug: 'a' } }, o) } });
  assert.equal(planOrderId(ev({ metadata: { event_id: '3' } })), null); assert.equal(planOrderId(ev({ metadata: { plan_order_id: '7; drop' } })), null); assert.equal(planOrderId(ev({}, 'charge.refunded')), null);
  const calls = []; const db = { markPaid: async (id, amt, sid) => { calls.push([id, amt, sid]); return 1; } };   // no setTier: services never need one
  assert.equal((await handlePlanOrder(ev({}), db)).outcome, 'plan_order_paid'); assert.deepEqual(calls, [[7, 1000, 'cs_1']]);
  assert.equal((await handlePlanOrder(ev({ payment_status: 'unpaid' }), db)).outcome, 'plan_order_awaiting_payment'); assert.equal(calls.length, 1);
  assert.equal((await handlePlanOrder(ev({}), { markPaid: async () => 0 })).outcome, 'needs_review');
  const tiers = []; await handlePlanOrder(ev({}), { markPaid: async () => 1, periodEnd: async () => 2000000000, setTier: async (slug, until) => { tiers.push([slug, until]); } }); assert.deepEqual(tiers, [['a', '2033-05-18T03:33:20.000Z']]);
  await handlePlanOrder(ev({ metadata: { plan_order_id: '7', item: 'logo-design', profile_slug: 'a' } }), { markPaid: async () => 1, setTier: async (s, u) => { tiers.push([s, u]); } }); assert.equal(tiers.length, 1, 'a service never sets a tier');
  const idx = R('supabase/functions/stripe-webhook/index.ts'); assert.match(idx, /planOrderId\(event\) != null/); assert.match(R('supabase/functions/stripe-webhook/plan-db.mjs'), /\.in\('status', \['pending', 'paid'\]\)\.eq\('cents'/);
  assert.ok(idx.indexOf('planOrderId(event)') < idx.indexOf('if (kind === "remove_ads")'));
});
test('front end: flag payments defaults ON; an explicit false touches nothing; it posts only {profile_slug,item}; buttons keep their email fallback', () => {
  const run = (flags) => { const listeners = []; const w = { KIL_FLAGS: flags }; vm.runInNewContext(js, { window: w, document: { addEventListener: (e, f) => listeners.push(f) }, localStorage: { getItem: () => null }, location: { search: '' }, fetch: () => { throw new Error('no fetch'); } }); return { w, listeners }; };
  assert.equal(run(undefined).w.KIL_FLAGS.payments, true); assert.equal(run(undefined).listeners.length, 1);
  const off = run({ payments: false }); assert.equal(off.w.KIL_FLAGS.payments, false); assert.equal(off.listeners.length, 0);
  assert.match(js, /post\(t,\{profile_slug:slug,item:item,client_request_id:rid\}\)/); assert.match(js, /JSON\.stringify\(body\)/); assert.match(js, /checkout\\\.stripe\\\.com/);
  const svc = R('services/index.html'), pr = R('pricing/index.html');
  assert.ok(/kil-payments\.js/.test(svc) && /kil-payments\.js/.test(pr));
  assert.match(pr, /data-pay-item="general_monthly" href="mailto:/); assert.match(pr, /data-pay-item="general_yearly" href="mailto:/);
  assert.ok(!/data-pay-item="[^"]*prime/i.test(pr + svc));
});
