// node --test tests/listing-edge.test.mjs : DRAFT edge-function logic for venue/brand listings (nothing deployed, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { handleCheckout, priceKey } from '../supabase/functions/listing-checkout/checkout.mjs';
import { handleVerify, tokenMatches } from '../supabase/functions/verify-listing-site/verify.mjs';
import { listingRpc, priceMapFromEnv } from '../supabase/functions/stripe-webhook/listing-billing.mjs';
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

test('tiers: general uses the existing price secrets, prime has its own and is refused while unset', async () => {
  assert.equal(priceKey('venue', 'monthly'), 'STRIPE_PRICE_VENUE_MONTHLY'); assert.equal(priceKey('brand', 'yearly', 'prime'), 'STRIPE_PRICE_BRAND_PRIME_YEARLY');
  assert.equal((await handleCheckout({ body: { ...body, tier: 'gold' }, token: 't' }, ENV, mk([]))).status, 400);
  assert.equal((await handleCheckout({ body: { ...body, tier: 'prime' }, token: 't' }, ENV, mk([]))).status, 503, 'prime price unset = checkout refused, nothing invented');
  let sent;
  const f = mk([[/auth\/v1\/user/, { json: { id: U, email: 'a@b.co' } }], [/listing_claims/, { json: [{ id: C, status: 'proof_ok' }] }], [/listing_subscriptions/, { json: [] }],
    [/api\.stripe\.com/, (u, i) => { sent = i; return { json: { url: 'https://checkout.stripe.com/c/pay/x' } }; }]]);
  const r = await handleCheckout({ body: { ...body, tier: 'prime' }, token: 't' }, { ...ENV, STRIPE_PRICE_VENUE_PRIME_MONTHLY: 'price_pm' }, f);
  assert.equal(r.status, 200); assert.match(sent.body, /price_pm/); assert.match(sent.body, /metadata%5Btier%5D=prime/);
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

test('tiers: General and Prime prices on the SAME product are told apart by price id (the live ids)', () => {
  const env = { STRIPE_PRICE_VENUE_MONTHLY: 'price_1UmPhtGwnCpc8mdOGENvm', STRIPE_PRICE_VENUE_PRIME_MONTHLY: 'price_1UmTgUGwnCpc8mdOlndZfni4', STRIPE_PRICE_VENUE_PRIME_YEARLY: 'price_1UmTgwGwnCpc8mdOjFdAw7Nb',
    STRIPE_PRICE_BRAND_PRIME_MONTHLY: 'price_1UmThhGwnCpc8mdOGPdzzR5Z', STRIPE_PRICE_BRAND_PRIME_YEARLY: 'price_1UmTi3GwnCpc8mdOT8dnDe35' };
  const pm = priceMapFromEnv(env);
  assert.equal(Object.keys(pm).length, 5, 'one entry per price id, none collapsed by product');
  assert.deepEqual(pm.price_1UmTgwGwnCpc8mdOjFdAw7Nb, { tier: 'prime', plan: 'yearly' });
  assert.deepEqual(pm.price_1UmThhGwnCpc8mdOGPdzzR5Z, { tier: 'prime', plan: 'monthly' });
  const sub = (price) => ({ id: 'sub_1', customer: 'cus_1', status: 'active', items: { data: [{ price: { id: price, product: 'prod_Vo1lfoyCaGJ1mr' } }] }, metadata: md });
  const ev = (o) => ({ id: 'evt_p', type: 'customer.subscription.updated', data: { object: o } });
  assert.equal(listingRpc(ev(sub('price_1UmTgUGwnCpc8mdOlndZfni4')), null, pm).args.p_tier, 'prime');
  assert.equal(listingRpc(ev(sub('price_1UmPhtGwnCpc8mdOGENvm')), null, pm).args.p_tier, 'general');
});

test('billing path never touches listing owners: no edge/webhook draft mentions listing_owners', () => {
  for (const f of ['listing-checkout/checkout.mjs', 'listing-checkout/index.ts', 'stripe-webhook/listing-billing.mjs', 'verify-listing-site/verify.mjs', 'listing-outbox-drain/drain.mjs'])
    assert.doesNotMatch(readFileSync(new URL('../supabase/functions/' + f, import.meta.url), 'utf8'), /listing_owners/, f);
  const { args } = listingRpc({ id: 'e', type: 'customer.subscription.updated', data: { object: { id: 's', status: 'active', metadata: md } } });
  assert.ok(!Object.keys(args).some((k) => /owner/i.test(k)), 'the RPC arguments carry no owner/role field, only entitlements');
});
