// connect-webhook: signature check, payouts_enabled rule, the one PATCH it makes, and what it ignores. No network, no Stripe.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handleWebhook, verifyStripeSignature } from '../supabase/functions/connect-webhook/webhook.mjs';
const SECRET = 'whsec_test_123';
const sign = (raw, t) => 't=' + t + ',v1=' + crypto.createHmac('sha256', SECRET).update(t + '.' + raw).digest('hex');
const now = () => Math.floor(Date.now() / 1000);
const env = { STRIPE_WEBHOOK_SECRET: SECRET, SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv' };
const req = (raw, header, method = 'POST') => new Request('https://x/f', { method, body: method === 'POST' ? raw : undefined, headers: header ? { 'stripe-signature': header } : {} });
const acct = (o) => JSON.stringify({ type: 'account.updated', data: { object: Object.assign({ id: 'acct_1', charges_enabled: true, payouts_enabled: true, details_submitted: true }, o || {}) } });
const rec = () => { const calls = []; return { calls, f: async (url, init) => { calls.push({ url, init }); return new Response(null, { status: 204 }); } }; };
test('signature: valid passes; wrong secret, tampered body, stale timestamp, missing header, garbage all fail', async () => {
  const raw = acct(), t = now();
  assert.equal(await verifyStripeSignature(raw, sign(raw, t), SECRET), true);
  assert.equal(await verifyStripeSignature(raw, sign(raw, t), 'other'), false); assert.equal(await verifyStripeSignature(raw + ' ', sign(raw, t), SECRET), false);
  assert.equal(await verifyStripeSignature(raw, sign(raw, t - 400), SECRET), false); assert.equal(await verifyStripeSignature(raw, '', SECRET), false); assert.equal(await verifyStripeSignature(raw, 't=abc,v1=zz', SECRET), false);
});
test('account.updated with everything enabled PATCHes only that account row with payouts_enabled true', async () => {
  const r = rec(), raw = acct(); const res = await handleWebhook(req(raw, sign(raw, now())), env, r.f); assert.equal(res.status, 200); assert.equal((await res.json()).payouts_enabled, true);
  assert.equal(r.calls.length, 1); assert.equal(r.calls[0].url, 'https://x.supabase.co/rest/v1/app_users?stripe_account_id=eq.acct_1'); assert.equal(r.calls[0].init.method, 'PATCH'); assert.deepEqual(JSON.parse(r.calls[0].init.body), { payouts_enabled: true });
});
test('any missing capability (charges, payouts or details) writes false', async () => {
  for (const o of [{ charges_enabled: false }, { payouts_enabled: false }, { details_submitted: false }]) {
    const r = rec(), raw = acct(o); await handleWebhook(req(raw, sign(raw, now())), env, r.f); assert.deepEqual(JSON.parse(r.calls[0].init.body), { payouts_enabled: false }, JSON.stringify(o));
  }
});
test('the account id is URL-encoded so it cannot widen the filter', async () => {
  const r = rec(), raw = acct({ id: 'acct_1&stripe_account_id=neq.x' }); await handleWebhook(req(raw, sign(raw, now())), env, r.f); assert.ok(!r.calls[0].url.includes('&stripe'), r.calls[0].url);
});
test('refusals: bad signature 400 and no write; GET 405; secret not configured 503; other event types ignored with no write; bad JSON 400', async () => {
  let r = rec(); let res = await handleWebhook(req(acct(), 't=1,v1=00'), env, r.f); assert.equal(res.status, 400); assert.equal(r.calls.length, 0);
  assert.equal((await handleWebhook(req('', '', 'GET'), env, r.f)).status, 405);
  assert.equal((await handleWebhook(req(acct(), sign(acct(), now())), Object.assign({}, env, { STRIPE_WEBHOOK_SECRET: '' }), r.f)).status, 503);
  const other = JSON.stringify({ type: 'charge.succeeded', data: { object: { id: 'ch_1' } } }); res = await handleWebhook(req(other, sign(other, now())), env, r.f); assert.equal((await res.json()).ignored, true); assert.equal(r.calls.length, 0);
  const bad = '{nope'; assert.equal((await handleWebhook(req(bad, sign(bad, now())), env, r.f)).status, 400);
});
test('a failed or unreachable database write answers 500 so Stripe retries', async () => {
  const raw = acct();
  let res = await handleWebhook(req(raw, sign(raw, now())), env, async () => new Response('x', { status: 401 })); assert.equal(res.status, 500);
  res = await handleWebhook(req(raw, sign(raw, now())), env, async () => { throw new Error('down'); }); assert.equal(res.status, 500);
});
test('account.application.deauthorized switches payouts off for that account', async () => {
  const r = rec(), raw = JSON.stringify({ type: 'account.application.deauthorized', account: 'acct_9', data: { object: { id: 'ca_1' } } });
  const res = await handleWebhook(req(raw, sign(raw, now())), env, r.f); assert.equal(res.status, 200);
  assert.equal(r.calls[0].url, 'https://x.supabase.co/rest/v1/app_users?stripe_account_id=eq.acct_9'); assert.deepEqual(JSON.parse(r.calls[0].init.body), { payouts_enabled: false });
});
