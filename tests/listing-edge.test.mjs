// node --test tests/listing-edge.test.mjs : DRAFT edge-function logic for venue/brand listings (nothing deployed, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { handleCheckout, priceKey } from '../supabase/functions/listing-checkout/checkout.mjs';
import { handlePrimeCheckout } from '../supabase/functions/listing-checkout/prime-checkout.mjs';
import { handleVerify, tokenMatches } from '../supabase/functions/verify-listing-site/verify.mjs';
import { listingRpc, priceMapFromEnv, primeSlotRpc } from '../supabase/functions/stripe-webhook/listing-billing.mjs';
import { render, drain } from '../supabase/functions/listing-outbox-drain/drain.mjs';
import { readFileSync } from 'node:fs';

const ENV = { SUPABASE_URL: 'https://s', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_VENUE_MONTHLY: 'price_vm', STRIPE_PRICE_VENUE_YEARLY: 'price_vy' };
const U = 'u-1', C = 'c-1';
const mk = (routes) => async (url, init = {}) => { const hit = routes.find(([re]) => re.test(url)); if (!hit) throw new Error('unexpected ' + url); const v = typeof hit[1] === 'function' ? hit[1](url, init) : hit[1]; return { ok: v.ok !== false, status: v.status || 200, json: async () => v.json, text: async () => v.text || '' }; };
const body = { claim_id: C, kind: 'venue', slug: 'hall', plan: 'monthly' };

test('checkout: bad input, no token, no price configured', async () => {
  assert.equal((await handleCheckout({ body: { ...body, plan: 'weekly' }, token: 't' }, ENV, mk([]))).status, 400);
  assert.equal((await handleCheckout({ body, token: '' }, ENV, mk([]))).status, 401);
  assert.equal((await handleCheckout({ body, token: 't' }, { ...ENV, STRIPE_PRICE_VENUE_MONTHLY: '' }, mk([]))).status, 503, 'no price secret = not available, nothing invented');
});
test('checkout: only the claimant with proof_ok, only a listing nobody has paid for', async () => {
  const route = (claims, subs) => mk([[/auth\/v1\/user/, { json: { id: U, email: 'a@b.co' } }], [/listing_claims/, { json: claims }], [/listing_subscriptions/, { json: subs }]]);
  assert.equal((await handleCheckout({ body, token: 't' }, ENV, route([], []))).status, 403);
  assert.equal((await handleCheckout({ body, token: 't' }, ENV, route([{ id: C, status: 'pending' }], []))).status, 409);
  assert.equal((await handleCheckout({ body, token: 't' }, ENV, route([{ id: C, status: 'proof_ok' }], [{ status: 'active' }]))).status, 409);
});
test('checkout: creates a subscription-mode session with the claim in metadata; price comes from the secret', async () => {
  let sent;
  const f = mk([[/auth\/v1\/user/, { json: { id: U, email: 'a@b.co' } }], [/listing_claims/, { json: [{ id: C, status: 'proof_ok' }] }], [/listing_subscriptions/, { json: [] }],
    [/api\.stripe\.com/, (u, i) => { sent = i; return { json: { url: 'https://checkout.stripe.com/c/pay/x' } }; }]]);
  const r = await handleCheckout({ body, token: 't' }, ENV, f);
  assert.equal(r.status, 200); assert.equal(r.body.url, 'https://checkout.stripe.com/c/pay/x');
  const p = new URLSearchParams(sent.body);
  assert.equal(p.get('mode'), 'subscription'); assert.equal(p.get('line_items[0][price]'), 'price_vm');
  for (const k of ['claim_id', 'kind', 'slug', 'user_id']) assert.ok(p.get('metadata[' + k + ']') && p.get('subscription_data[metadata][' + k + ']'), k);
  assert.equal(p.get('metadata[user_id]'), U); assert.match(sent.headers['idempotency-key'], /^listing-c-1-general-monthly$/);
  assert.doesNotMatch(sent.body, /unit_amount|amount=|1000|10000/, 'no amount in code');
  assert.equal(priceKey('brand', 'yearly'), 'STRIPE_PRICE_BRAND_YEARLY');
});

const TOK = 'kil-' + 'ab12'.repeat(8), HASH = createHash('sha256').update(TOK).digest('hex');
test('site proof: a token on the listed site matches the stored hash; the wrong token or no token does not', async () => {
  assert.equal(await tokenMatches('hello <!-- ' + TOK + ' --> bye', HASH), true);
  assert.equal(await tokenMatches('hello kil-' + '00'.repeat(16), HASH), false);
  assert.equal(await tokenMatches('', HASH), false); assert.equal(await tokenMatches(TOK, null), false);
});
test('site proof: fetches only the claim\'s stored site, marks proof only on a match', async () => {
  const claim = [{ id: C, target: 'https://www.hallevents.com/rent', code_hash: HASH, expires_at: new Date(Date.now() + 1e6).toISOString() }];
  const seen = []; let marked = 0;
  const f = (page) => mk([[/auth\/v1\/user/, { json: { id: U } }], [/listing_claims/, { json: claim }], [/mark_listing_site_proof/, () => { marked++; return { json: true }; }],
    [/hallevents/, (u) => { seen.push(u); return { text: page }; }]]);
  const ok = await handleVerify({ body: { claim_id: C }, token: 't' }, ENV, f('x ' + TOK));
  assert.deepEqual([ok.status, ok.body.ok, marked], [200, true, 1]); assert.ok(seen.every((u) => u.startsWith('https://www.hallevents.com/')));
  marked = 0; const no = await handleVerify({ body: { claim_id: C }, token: 't' }, ENV, f('nothing here'));
  assert.deepEqual([no.body.ok, marked], [false, 0]);
  const bad = await handleVerify({ body: { claim_id: C }, token: 't' }, ENV, mk([[/auth\/v1\/user/, { json: { id: U } }], [/listing_claims/, { json: [{ ...claim[0], target: 'http://10.0.0.5/' }] }]]));
  assert.equal(bad.status, 409, 'plain http / private address is never fetched');
});

const md = { claim_id: C, kind: 'venue', slug: 'hall', user_id: U, plan: 'yearly' };
test('webhook mapping: only listing subscription events map; everything else falls through', () => {
  const ev = (type, o) => ({ id: 'evt_1', type, data: { object: o } });
  const a = listingRpc(ev('checkout.session.completed', { mode: 'subscription', payment_status: 'paid', customer: 'cus_1', subscription: 'sub_1', metadata: md }));
  assert.equal(a.fn, 'activate_listing_subscription'); assert.deepEqual([a.args.p_subscription, a.args.p_plan, a.args.p_status, a.args.p_user], ['sub_1', 'yearly', 'active', U]);
  assert.equal(listingRpc(ev('checkout.session.completed', { mode: 'payment', metadata: md })), null, 'a ticket payment is not a listing');
  assert.equal(listingRpc(ev('checkout.session.completed', { mode: 'subscription', payment_status: 'unpaid', metadata: md })), null);
  assert.equal(listingRpc(ev('checkout.session.completed', { mode: 'subscription', payment_status: 'paid', metadata: {} })), null);
  const u = listingRpc(ev('customer.subscription.updated', { id: 'sub_1', customer: 'cus_1', status: 'past_due', current_period_end: 1800000000, cancel_at_period_end: false, metadata: md }));
  assert.deepEqual([u.args.p_status, u.args.p_period_end], ['past_due', '2027-01-15T08:00:00.000Z']);
  const d = listingRpc(ev('customer.subscription.deleted', { id: 'sub_1', status: 'active', metadata: md }));
  assert.equal(d.args.p_status, 'canceled', 'a deleted subscription is always canceled, whatever the object still says');
  assert.equal(listingRpc(ev('invoice.paid', { subscription: 'sub_1' })), null);
  assert.equal(listingRpc(ev('charge.refunded', {})), null);
});

test('outbox: renders claim codes and quote requests (escaped), email only, retries then fails', async () => {
  assert.match(render({ topic: 'claim_code', payload: { code: '123456', name: 'Hall' } }).text, /123456/);
  const q = render({ topic: 'booking_request', payload: { venue: 'Hall', name: '<b>Ann</b>', email: 'ann@x.com', notes: 'hi' } });
  assert.match(q.html, /&lt;b&gt;Ann/); assert.doesNotMatch(q.html, /<b>Ann/); assert.equal(q.reply_to, 'ann@x.com');
  const b = render({ topic: 'brand_request', payload: { brand: 'Acme', name: 'Ann', email: 'ann@x.com', notes: '<i>hi</i>' } });
  assert.match(b.subject, /Acme/); assert.match(b.html, /&lt;i&gt;hi/); assert.doesNotMatch(b.html, /<i>hi/); assert.equal(b.reply_to, 'ann@x.com');
  const log = []; const mark = async (id, p) => log.push([id, p.status, p.attempts]);
  const rows = [{ id: 1, channel: 'email', topic: 'claim_code', to_addr: 'a@hall.com', payload: { code: '1' } }, { id: 2, channel: 'sms', topic: 'claim_code', to_addr: '714', payload: {} },
    { id: 3, channel: 'email', topic: 'claim_code', to_addr: 'bad', payload: {} }, { id: 4, channel: 'email', topic: 'claim_code', to_addr: 'b@hall.com', payload: { code: '2' }, attempts: 4 }];
  const r = await drain(rows, async (m) => { if (m.to === 'b@hall.com') throw new Error('smtp down'); }, mark);
  assert.deepEqual(r, { sent: 1, failed: 2, skipped: 1 });
  assert.deepEqual(log, [[1, 'sent', 1], [3, 'failed', 1], [4, 'failed', 5]]);
});
test('drafts: nothing here carries a live key, a hard-coded price, or cannabis wording; index.ts files are thin glue', () => {
  for (const p of ['listing-checkout/checkout.mjs', 'listing-checkout/index.ts', 'verify-listing-site/verify.mjs', 'stripe-webhook/listing-billing.mjs', 'listing-outbox-drain/drain.mjs', 'listing-outbox-drain/index.ts']) {
    const t = readFileSync(new URL('../supabase/functions/' + p, import.meta.url), 'utf8');
    assert.doesNotMatch(t, /sk_live|whsec_|price_[A-Za-z0-9]{6,}|cannabis|dispensar|weed/i, p);
  }
});

test('General checkout: existing price secrets only; a flat Prime tier is retired (Prime = ranked slots, see prime-checkout)', async () => {
  assert.equal(priceKey('venue', 'monthly'), 'STRIPE_PRICE_VENUE_MONTHLY');
  assert.equal((await handleCheckout({ body: { ...body, tier: 'prime' }, token: 't' }, ENV, mk([]))).status, 400, 'tier=prime on the general checkout is refused');
  assert.equal((await handleCheckout({ body: { ...body, tier: 'gold' }, token: 't' }, ENV, mk([]))).status, 400);
});
test('tiers: the webhook reads the tier from the subscription price, so a portal switch Prime -> General changes it', () => {
  const pm = priceMapFromEnv({ STRIPE_PRICE_VENUE_MONTHLY: 'price_vm', STRIPE_PRICE_VENUE_PRIME_MONTHLY: 'price_pm', STRIPE_PRICE_BRAND_YEARLY: 'price_by' });
  assert.deepEqual(pm, { price_vm: { tier: 'general', plan: 'monthly' }, price_pm: { tier: 'prime', plan: 'monthly' }, price_by: { tier: 'general', plan: 'yearly' } });
  const ev = (o) => ({ id: 'evt_9', type: 'customer.subscription.updated', data: { object: o } });
  const sub = (price) => ({ id: 'sub_1', customer: 'cus_1', status: 'active', items: { data: [{ price: { id: price } }] }, metadata: { ...md, tier: 'prime', plan: 'monthly' } });
  assert.deepEqual([listingRpc(ev(sub('price_pm')), null, pm).args.p_tier, listingRpc(ev(sub('price_vm')), null, pm).args.p_tier], ['prime', 'general']);
  assert.equal(listingRpc(ev(sub('price_unknown')), null, pm).args.p_tier, 'prime', 'unknown price falls back to the checkout metadata');
  assert.equal(listingRpc(ev({ ...sub('x'), metadata: md }), null, {}).args.p_tier, 'general', 'no tier anywhere = general');
});

test('billing path never touches listing owners: no edge/webhook draft mentions listing_owners', () => {
  for (const f of ['listing-checkout/checkout.mjs', 'listing-checkout/index.ts', 'stripe-webhook/listing-billing.mjs', 'verify-listing-site/verify.mjs', 'listing-outbox-drain/drain.mjs'])
    assert.doesNotMatch(readFileSync(new URL('../supabase/functions/' + f, import.meta.url), 'utf8'), /listing_owners/, f);
  const { args } = listingRpc({ id: 'e', type: 'customer.subscription.updated', data: { object: { id: 's', status: 'active', metadata: md } } });
  assert.ok(!Object.keys(args).some((k) => /owner/i.test(k)), 'the RPC arguments carry no owner/role field, only entitlements');
});

// ---- Prime slots (ranked placement per county/city; grid in the DB, Stripe price_data, slot in subscription metadata)
const PB = { kind: 'venue', slug: 'hall', area_type: 'county', area_key: 'CA:Orange', rank: 1, plan: 'monthly' };
const PENV = { ...ENV, STRIPE_PRODUCT_VENUE: 'prod_v', STRIPE_PRODUCT_BRAND: 'prod_b' };
const primeRoutes = (o = {}) => [[/auth\/v1\/user/, { json: { id: U, email: 'a@b.co' } }], [/listing_owners/, { json: o.owners ?? [{ user_id: U }] }], [/rpc\/listing_prime_area_ok/, { json: 'area' in o ? o.area : true }], [/rpc\/listing_prime_amount/, { json: 'amount' in o ? o.amount : 25000 }],
  [/listing_prime_slots/, { json: o.taken ?? [] }], [/api\.stripe\.com/, (u, i) => { o.sent = i; return { json: { url: 'https://checkout.stripe.com/c/pay/p' } }; }]];
test('prime checkout: input, sign-in, product config; statewide and rank 6 are refused before anything is called', async () => {
  for (const bad of [{ area_type: 'state' }, { rank: 6 }, { rank: 0 }, { rank: 'x' }, { plan: 'weekly' }, { area_key: 'orange' }, { kind: 'shop' }]) assert.equal((await handlePrimeCheckout({ body: { ...PB, ...bad }, token: 't' }, PENV, mk([]))).status, 400, JSON.stringify(bad));
  assert.equal((await handlePrimeCheckout({ body: PB, token: '' }, PENV, mk([]))).status, 401);
  assert.equal((await handlePrimeCheckout({ body: PB, token: 't' }, { ...ENV }, mk([]))).status, 503, 'no product configured = not available');
});
test('prime checkout: only an ACTIVE OWNER; the amount comes from the DB grid; a taken rank is refused; no price id, no amount in code', async () => {
  assert.equal((await handlePrimeCheckout({ body: PB, token: 't' }, PENV, mk(primeRoutes({ owners: [] })))).status, 403, 'a non-owner cannot buy a placement');
  assert.equal((await handlePrimeCheckout({ body: PB, token: 't' }, PENV, mk(primeRoutes({ area: false })))).status, 400, 'an area not on the admin list is refused');
  assert.equal((await handlePrimeCheckout({ body: PB, token: 't' }, PENV, mk(primeRoutes({ amount: null })))).status, 503, 'no grid price = not for sale');
  assert.equal((await handlePrimeCheckout({ body: PB, token: 't' }, PENV, mk(primeRoutes({ taken: [{ id: 1 }] })))).status, 409);
  const o = {}; const r = await handlePrimeCheckout({ body: PB, token: 't' }, PENV, mk(primeRoutes(o)));
  assert.equal(r.status, 200);
  const p = new URLSearchParams(o.sent.body);
  assert.equal(p.get('mode'), 'subscription'); assert.equal(p.get('line_items[0][price_data][product]'), 'prod_v'); assert.equal(p.get('line_items[0][price_data][unit_amount]'), '25000');
  assert.equal(p.get('line_items[0][price_data][recurring][interval]'), 'month'); assert.equal(p.get('line_items[0][price]'), null, 'no stored Stripe price id');
  assert.equal(p.get('subscription_data[metadata][prime_slot]'), '1'); assert.equal(p.get('subscription_data[metadata][area_key]'), 'ca:orange'); assert.equal(p.get('subscription_data[metadata][rank]'), '1'); assert.equal(p.get('subscription_data[metadata][user_id]'), U);
  const y = {}; await handlePrimeCheckout({ body: { ...PB, plan: 'yearly' }, token: 't' }, PENV, mk(primeRoutes({ ...y, amount: 250000, sent: undefined })));
  assert.doesNotMatch(readFileSync(new URL('../supabase/functions/listing-checkout/prime-checkout.mjs', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''), /\b(25000|12500|250000)\b|price_[A-Za-z0-9]{8}/, 'no amounts or price ids in code');
});
test('prime webhook: the slot is read from subscription metadata + the charged amount; it carries no owner field and ignores everything else', () => {
  const md = { prime_slot: '1', kind: 'venue', slug: 'hall', user_id: U, area_type: 'county', area_key: 'ca:orange', rank: '2', plan: 'yearly' };
  const sub = { id: 'sub_p', status: 'active', current_period_end: 1800000000, cancel_at_period_end: false, metadata: md, items: { data: [{ price: { unit_amount: 200000 } }] } };
  const r = primeSlotRpc({ id: 'evt_p', type: 'customer.subscription.updated', data: { object: sub } });
  assert.equal(r.fn, 'activate_listing_prime_slot');
  assert.deepEqual([r.args.p_kind, r.args.p_slug, r.args.p_user, r.args.p_area_type, r.args.p_area_key, r.args.p_rank, r.args.p_plan, r.args.p_amount_cents, r.args.p_status], ['venue', 'hall', U, 'county', 'ca:orange', 2, 'yearly', 200000, 'active']);
  assert.ok(!Object.keys(r.args).some((k) => /^p_(role|owner|claim)/.test(k)), 'the RPC arguments grant no ownership: only entitlements');
  assert.equal(primeSlotRpc({ id: 'e', type: 'customer.subscription.deleted', data: { object: sub } }).args.p_status, 'canceled');
  assert.equal(primeSlotRpc({ id: 'e', type: 'checkout.session.completed', data: { object: { mode: 'subscription', payment_status: 'paid', metadata: md, subscription: 'sub_p' } } }, sub).args.p_subscription, 'sub_p');
  assert.equal(primeSlotRpc({ id: 'e', type: 'invoice.paid', data: { object: { metadata: md } } }), null);
  assert.equal(primeSlotRpc({ id: 'e', type: 'customer.subscription.updated', data: { object: { ...sub, metadata: { ...md, prime_slot: undefined } } } }), null, 'a listing/ticket subscription is not a Prime slot');
  assert.equal(listingRpc({ id: 'e', type: 'customer.subscription.updated', data: { object: sub } }), null, 'the General path never reads a Prime slot subscription');
  assert.equal(primeSlotRpc({ id: 'e', type: 'customer.subscription.updated', data: { object: { ...sub, items: { data: [] } } } }).args.p_amount_cents, null, 'no amount = the database refuses it');
});
test('prime checkout only READS listing_owners (a GET to check the buyer owns the listing); nothing here can write ownership', () => {
  const src = readFileSync(new URL('../supabase/functions/listing-checkout/prime-checkout.mjs', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.equal((src.match(/listing_owners/g) || []).length, 1, 'one mention: the ownership read');
  assert.doesNotMatch(src, /method:\s*'(PATCH|PUT|DELETE)'/, 'no write verbs');
  assert.deepEqual([...src.matchAll(/method:\s*'(\w+)'/g)].map((m) => m[1]).sort(), ['POST', 'POST', 'POST'], 'POSTs only to the two lookup RPCs and Stripe');
});
