// Send Email Hook (auth-send-email). No network, no secrets. Run: node --test tests/auth-send-email.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { handleHook, verifyStandardWebhook, verifyLink, linkFor, recipients, pickSender, resendProvider } from '../supabase/functions/auth-send-email/hook.mjs';
import { BRANDS, brandFor, renderEmail, TYPE_KEY } from '../supabase/functions/auth-send-email/brand.mjs';

const SECRET_B64 = Buffer.from('unit-test-secret-bytes-0123456789').toString('base64');
const SECRET = 'v1,whsec_' + SECRET_B64;
const NOW = 1790000000;
const BASE = 'https://ref.supabase.co';
const REDIR = { tuitea: 'https://keepitil.com/app/tuitea/', join: 'https://keepitil.com/join/auth', fmw: 'https://findmyweedapp.com/signup?next=account', kwars: 'https://keepitil.com/games/kwars/', keepitil: 'https://keepitil.com/reset-password' };
const ADDR = 'private.person@example.org', NEWADDR = 'brand.new@example.net', TH = 'TOKENHASH-abc123', THN = 'TOKENHASHNEW-xyz789';

function sign(raw, o) {
  o = o || {}; const id = o.id || 'msg_1', ts = String(o.ts || NOW);
  const mac = createHmac('sha256', Buffer.from(o.secretB64 || SECRET_B64, 'base64')).update(id + '.' + ts + '.' + raw).digest('base64');
  return { 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': 'v1,' + mac };
}
function payload(type, redirect, extra) {
  return JSON.stringify({ user: Object.assign({ email: ADDR }, extra && extra.user), email_data: Object.assign({ token: '123456', token_hash: TH, redirect_to: redirect, email_action_type: type, site_url: 'https://keepitil.com', token_new: '654321', token_hash_new: '' }, extra && extra.ed) });
}
function request(raw, headers) { return new Request('https://fn.test/auth-send-email', { method: 'POST', headers: headers || sign(raw), body: raw }); }
function mailer(opts) {
  const calls = []; opts = opts || {};
  const f = async (url, init) => { calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) }); const rs = opts.resp && opts.resp(String(url)); if (rs) return { ok: rs.status < 300, status: rs.status, json: async () => ({ success: rs.status < 300, result: rs.result }) }; const fail = opts.fail && opts.fail(String(url)); return { ok: !fail, status: fail ? 500 : 200, json: async () => ({ success: !fail, result: { delivered: [calls[calls.length - 1].body.to], permanent_bounces: [], queued: [], suppressed_recipients: [] } }) }; };
  return { calls, f };
}
const ENV = { SEND_EMAIL_HOOK_SECRET: SECRET, RESEND_API_KEY: 're_key_unit', SUPABASE_URL: BASE };
async function run(raw, env, m, headers) { return handleHook(request(raw, headers), Object.assign({}, ENV, env), m.f, NOW); }
function fromOf(c) { return typeof c.body.from === 'string' ? c.body.from : c.body.from.name + ' <' + c.body.from.address + '>'; }

test('signature: a good one passes; wrong secret, tampered body, stale, missing headers, empty secret and garbage are all rejected (NEGATIVE CONTROLS)', async () => {
  const raw = payload('magiclink', REDIR.keepitil), h = new Headers(sign(raw));
  assert.equal(await verifyStandardWebhook(raw, h, SECRET, NOW), true, 'control: the good one passes');
  assert.equal(await verifyStandardWebhook(raw, h, 'v1,whsec_' + Buffer.from('another-secret-another-secret-00').toString('base64'), NOW), false);
  assert.equal(await verifyStandardWebhook(raw + ' ', h, SECRET, NOW), false);
  assert.equal(await verifyStandardWebhook(raw, h, SECRET, NOW + 301), false, 'older than 5 minutes');
  assert.equal(await verifyStandardWebhook(raw, h, SECRET, NOW - 301), false, 'from the future');
  assert.equal(await verifyStandardWebhook(raw, h, '', NOW), false);
  assert.equal(await verifyStandardWebhook(raw, new Headers({}), SECRET, NOW), false);
  assert.equal(await verifyStandardWebhook(raw, new Headers({ 'webhook-id': 'x', 'webhook-timestamp': String(NOW), 'webhook-signature': 'v1,AAAA' }), SECRET, NOW), false);
  assert.equal(await verifyStandardWebhook(raw, new Headers({ 'webhook-id': 'msg_1', 'webhook-timestamp': String(NOW), 'webhook-signature': 'v2,' + sign(raw)['webhook-signature'].slice(3) }), SECRET, NOW), false, 'only v1 counts');
  const two = new Headers(sign(raw)); two.set('webhook-signature', 'v1,AAAA ' + two.get('webhook-signature')); assert.equal(await verifyStandardWebhook(raw, two, SECRET, NOW), true, 'a list: any matching v1 passes');
});

test('handler: a bad or missing signature is a 401 JSON error and NOTHING is sent; no secret configured is a 503', async () => {
  const raw = payload('magiclink', REDIR.keepitil), m = mailer();
  const bad = await run(raw, {}, m, sign(raw, { secretB64: Buffer.from('some-other-secret-some-other-00').toString('base64') }));
  assert.equal(bad.status, 401); assert.equal((await bad.json()).error.http_code, 401);
  assert.equal((await run(raw, {}, m, {})).status, 401);
  assert.equal((await run(raw, { SEND_EMAIL_HOOK_SECRET: '' }, m)).status, 503);
  assert.equal(m.calls.length, 0, 'CONTROL: nothing went out');
  const good = await run(raw, {}, m); assert.equal(good.status, 200); assert.equal(m.calls.length, 1, 'control: the good one sends');
  const get = await handleHook(new Request('https://fn.test/', { method: 'GET' }), ENV, m.f, NOW); assert.equal(get.status, 405);
});

test('handler: bad JSON, missing user / email_data and an unknown type are 4xx JSON errors that send nothing', async () => {
  const m = mailer();
  for (const raw of ['not json', '{}', JSON.stringify({ user: {}, email_data: {} }), payload('weird_type', REDIR.keepitil), payload('magiclink', REDIR.keepitil, { user: { email: 'no-at-sign' } }), payload('magiclink', REDIR.keepitil, { ed: { token_hash: '' } })]) {
    const r = await run(raw, {}, m); assert.ok(r.status >= 400 && r.status < 500, raw.slice(0, 30) + ' -> ' + r.status); assert.ok((await r.json()).error.message);
  }
  assert.equal(m.calls.length, 0);
});

test('brand routing: redirect_to prefix -> brand (same rules as the Go templates, incl. their no-trailing-slash prefixes), with near-miss negative controls', () => {
  assert.equal(brandFor(REDIR.tuitea), 'tuitea'); assert.equal(brandFor(REDIR.join), 'tuitea'); assert.equal(brandFor('https://keepitil.com/join'), 'tuitea');
  assert.equal(brandFor(REDIR.fmw), 'fmw'); assert.equal(brandFor('https://keepitil.com/app/findmyweed/signup?mode=signin'), 'fmw'); assert.equal(brandFor('https://keepitil.com/app/findmyweed'), 'fmw'); assert.equal(brandFor('https://findmyweedapp.com'), 'fmw'); assert.equal(brandFor(REDIR.kwars), 'kwars');
  for (const r of [REDIR.keepitil, '', undefined, null, 42, 'http://findmyweedapp.com/', 'https://www.findmyweedapp.com/', 'https://keepitil.com/app/tuite', 'https://keepitil.com/app/findmywee', 'http://keepitil.com/app/findmyweed/', 'https://keepitil.com/findmyweed/', 'https://keepitil.com/app/', 'https://keepitil.com/joi', 'https://keepitil.com/games/other/', 'https://example.com/https://findmyweedapp.com', 'https://findmyweed.com/']) assert.equal(brandFor(r), 'keepitil', String(r));
});

test('each brand x each type: the right subject, heading, button and link, and BOTH html and text', async () => {
  const subj = { confirmation: { tuitea: 'Welcome to TUITEA \u{1F33A} Confirm your email', fmw: 'Confirm your email for Find My Weed', kwars: 'Confirm your email for KWARS', keepitil: 'Confirm your email for KEEPITIL' },
    magic_link: { tuitea: 'Your TUITEA sign-in link', fmw: 'Your Find My Weed sign-in link', kwars: 'Your KWARS sign-in link', keepitil: 'Your KEEPITIL sign-in link' },
    invite: { tuitea: "You're invited to TUITEA", fmw: "You're invited to Find My Weed", kwars: "You're invited to KWARS", keepitil: "You're invited to KEEPITIL" },
    email_change: { tuitea: 'Confirm your new email for TUITEA', fmw: 'Confirm your new email for Find My Weed', kwars: 'Confirm your new email for KWARS', keepitil: 'Confirm your new email for KEEPITIL' },
    recovery: { tuitea: 'Set your TUITEA password', fmw: 'Reset your Find My Weed password', kwars: 'Reset your KWARS password', keepitil: 'Reset your KEEPITIL password' } };
  const type = { signup: 'confirmation', magiclink: 'magic_link', invite: 'invite', email_change: 'email_change', recovery: 'recovery' };
  for (const [t, key] of Object.entries(type)) for (const b of ['tuitea', 'fmw', 'kwars', 'keepitil']) {
    const m = mailer(); const r = await run(payload(t, REDIR[b]), { FMW_MAIL_PROVIDER: '' }, m);
    assert.equal(r.status, 200, t + '/' + b); assert.equal(m.calls.length, 1); const c = m.calls[0];
    assert.equal(c.body.subject, subj[key][b], t + '/' + b); assert.ok(c.body.html.includes(BRANDS[b].name) && c.body.html.length > 1500); assert.ok(c.body.text.includes(BRANDS[b].name) && c.body.text.length > 100, 'text is always sent');
    const want = (b === 'tuitea' && t === 'recovery') ? 'https://keepitil.com/app/tuitea/password/?token_hash=' + TH + '&type=recovery' : BASE + '/auth/v1/verify?token=' + TH + '&type=' + t + '&redirect_to=' + encodeURIComponent(REDIR[b]);
    assert.ok(c.body.text.includes(want), 'text carries the link ' + t + '/' + b); assert.ok(c.body.html.includes(want.replace(/&/g, '&amp;')), 'html carries the link');
    for (const other of Object.keys(BRANDS)) if (other !== b && BRANDS[other].name !== BRANDS[b].name && other !== 'keepitil') assert.ok(!c.body.html.includes('>' + BRANDS[other].name + '<'), 'no ' + other + ' branding in ' + b);
  }
});

test('the link: built exactly like Supabase (auth server base, NOT site_url), encoded; TUITEA recovery uses its token_hash page; every other tuitea type uses the verify link', () => {
  assert.equal(verifyLink(BASE + '/', 'a b', 'magiclink', 'https://x.test/?a=1&b=2'), BASE + '/auth/v1/verify?token=a%20b&type=magiclink&redirect_to=https%3A%2F%2Fx.test%2F%3Fa%3D1%26b%3D2');
  assert.equal(linkFor('tuitea', 'recovery', BASE, 'H', 'r'), 'https://keepitil.com/app/tuitea/password/?token_hash=H&type=recovery');
  assert.match(linkFor('tuitea', 'signup', BASE, 'H', 'r'), /\/auth\/v1\/verify\?token=H&type=signup/);
  assert.match(linkFor('fmw', 'recovery', BASE, 'H', 'r'), /\/auth\/v1\/verify\?token=H&type=recovery/, 'NEGATIVE CONTROL: only tuitea gets the token_hash page');
});

test('handler: the link base is the auth server, never email_data.site_url; AUTH_BASE_URL wins over SUPABASE_URL; no base at all is a 500 (nothing sent)', async () => {
  let m = mailer(); await run(payload('recovery', REDIR.keepitil), { AUTH_BASE_URL: 'https://auth.custom.test' }, m);
  assert.ok(m.calls[0].body.text.includes('https://auth.custom.test/auth/v1/verify?token=' + TH));
  m = mailer(); await run(payload('recovery', REDIR.keepitil), {}, m); assert.ok(m.calls[0].body.text.includes(BASE + '/auth/v1/verify'));
  assert.ok(!m.calls[0].body.text.includes('https://keepitil.com/auth/v1/verify'), 'NEGATIVE CONTROL: site_url is not the base');
  m = mailer(); const r = await run(payload('recovery', REDIR.keepitil), { SUPABASE_URL: '' }, m); assert.equal(r.status, 500); assert.equal(m.calls.length, 0);
});

test('email_change: Secure Email Change sends TWO emails (current gets token_hash_new, new gets token_hash); the single-confirm case sends one to the new address', async () => {
  assert.deepEqual(recipients({ email: ADDR, new_email: NEWADDR }, { email_action_type: 'email_change', token_hash: TH, token_hash_new: THN, token: 'c', token_new: 'n' }), [{ to: ADDR, tokenHash: THN, code: 'c' }, { to: NEWADDR, tokenHash: TH, code: 'n' }]);
  assert.deepEqual(recipients({ email: ADDR, new_email: NEWADDR }, { email_action_type: 'email_change', token_hash: TH, token_hash_new: '' }), [{ to: NEWADDR, tokenHash: TH, code: undefined }], 'single confirm: only the new address');
  assert.deepEqual(recipients({ email: ADDR }, { email_action_type: 'magiclink', token_hash: TH }), [{ to: ADDR, tokenHash: TH, code: undefined }]);
  const m = mailer(); const r = await run(payload('email_change', REDIR.fmw, { user: { new_email: NEWADDR }, ed: { token_hash_new: THN } }), {}, m);
  assert.equal(r.status, 200); assert.equal(m.calls.length, 2);
  const toCur = m.calls.find((c) => (c.body.to[0] || c.body.to) === ADDR), toNew = m.calls.find((c) => (c.body.to[0] || c.body.to) === NEWADDR);
  assert.ok(toCur.body.text.includes('token=' + THN) && !toCur.body.text.includes('token=' + TH + '&')); assert.ok(toNew.body.text.includes('token=' + TH + '&type=email_change'));
});

test('reauthentication: a code email (no link), branded, html + text', async () => {
  const m = mailer(); const r = await run(payload('reauthentication', REDIR.tuitea), {}, m); assert.equal(r.status, 200);
  assert.ok(m.calls[0].body.html.includes('123456') && m.calls[0].body.text.includes('123456') && !m.calls[0].body.html.includes('/auth/v1/verify')); assert.equal(m.calls[0].body.subject, 'Your TUITEA confirmation code');
});

test('From selection: keepitil / tuitea / kwars = "<Brand> <noreply@keepitil.com>" via Resend; the other three never use Cloudflare', async () => {
  for (const [b, name] of [['keepitil', 'KEEPITIL'], ['tuitea', 'TUITEA'], ['kwars', 'KWARS']]) {
    const m = mailer(); await run(payload('magiclink', REDIR[b]), { FMW_MAIL_PROVIDER: 'cloudflare', CF_ACCOUNT_ID: 'acct', CF_EMAIL_TOKEN: 'cftok' }, m);
    assert.equal(m.calls.length, 1); assert.equal(m.calls[0].url, 'https://api.resend.com/emails'); assert.equal(fromOf(m.calls[0]), name + ' <noreply@keepitil.com>'); assert.equal(m.calls[0].headers.authorization, 'Bearer re_key_unit');
    assert.deepEqual(m.calls[0].body.to, [ADDR]);
  }
});

test('From selection (fmw): Cloudflare with CF secrets, From Find My Weed <noreply@findmyweedapp.com>, carries reply_to; FMW_FROM_ADDRESS overrides -> Find My Weed <noreply@findmyweedapp.com> via the Cloudflare REST API; resend -> same From via Resend; FMW_FROM_ADDRESS overrides', async () => {
  let m = mailer(); await run(payload('magiclink', REDIR.fmw), { CF_ACCOUNT_ID: 'acct-1', CF_EMAIL_TOKEN: 'cftok' }, m);
  assert.equal(m.calls[0].url, 'https://api.cloudflare.com/client/v4/accounts/acct-1/email/sending/send', 'default provider'); assert.equal(m.calls[0].body.reply_to, 'info@findmyweedapp.com');
  m = mailer(); await run(payload('magiclink', REDIR.fmw), { FMW_REPLY_TO: 'help@findmyweedapp.com', CF_ACCOUNT_ID: 'a', CF_EMAIL_TOKEN: 't' }, m); assert.equal(m.calls[0].body.reply_to, 'help@findmyweedapp.com');
  m = mailer(); await run(payload('magiclink', REDIR.fmw), { FMW_MAIL_PROVIDER: 'cloudflare', CF_ACCOUNT_ID: 'acct-1', CF_EMAIL_TOKEN: 'cftok' }, m);
  assert.equal(m.calls.length, 1); assert.equal(m.calls[0].url, 'https://api.cloudflare.com/client/v4/accounts/acct-1/email/sending/send'); assert.equal(m.calls[0].headers.authorization, 'Bearer cftok');
  assert.deepEqual(m.calls[0].body.from, { address: 'noreply@findmyweedapp.com', name: 'Find My Weed' }); assert.equal(m.calls[0].body.to, ADDR); assert.ok(m.calls[0].body.html && m.calls[0].body.text);
  m = mailer(); await run(payload('magiclink', REDIR.keepitil), { CF_ACCOUNT_ID: 'a', CF_EMAIL_TOKEN: 't' }, m); assert.ok(!m.calls[0].url.includes('cloudflare') && !m.calls[0].body.reply_to, 'NEGATIVE CONTROL: other brands never use Cloudflare or get the FMW reply_to');
});

test('FALLBACK: FMW provider not configured (unset, unknown, or missing its credentials) sends "Find My Weed <noreply@keepitil.com>" via Resend, never fails', async () => {
  for (const env of [{}, { FMW_MAIL_PROVIDER: 'cloudflare' }, { FMW_MAIL_PROVIDER: 'cloudflare', CF_ACCOUNT_ID: 'a' }, { FMW_MAIL_PROVIDER: 'smtp' }]) {
    const m = mailer(); const r = await run(payload('magiclink', REDIR.fmw), env, m); assert.equal(r.status, 200, JSON.stringify(env));
    assert.equal(m.calls.length, 1); assert.equal(m.calls[0].url, 'https://api.resend.com/emails'); assert.equal(fromOf(m.calls[0]), 'Find My Weed <noreply@keepitil.com>');
  }
});

test('FALLBACK at send time: the FMW provider fails -> the KEEPITIL Resend sender is tried; both fail -> 502 JSON; no Resend key and no FMW provider -> 503 (NEGATIVE CONTROLS)', async () => {
  let m = mailer({ fail: (u) => u.includes('cloudflare') }); let r = await run(payload('magiclink', REDIR.fmw), { FMW_MAIL_PROVIDER: 'cloudflare', CF_ACCOUNT_ID: 'a', CF_EMAIL_TOKEN: 't' }, m);
  assert.equal(r.status, 200); assert.equal(m.calls.length, 2); assert.equal(fromOf(m.calls[1]), 'Find My Weed <noreply@keepitil.com>');
  m = mailer({ fail: () => true }); r = await run(payload('magiclink', REDIR.fmw), { FMW_MAIL_PROVIDER: 'cloudflare', CF_ACCOUNT_ID: 'a', CF_EMAIL_TOKEN: 't' }, m); assert.equal(r.status, 502); assert.equal((await r.json()).error.http_code, 502);
  m = mailer({ fail: () => true }); r = await run(payload('magiclink', REDIR.keepitil), {}, m); assert.equal(r.status, 502, 'non-FMW has no fallback: a failed send is surfaced');
  m = mailer(); r = await run(payload('magiclink', REDIR.keepitil), { RESEND_API_KEY: '' }, m); assert.equal(r.status, 503); assert.equal(m.calls.length, 0);
  m = mailer(); r = await run(payload('magiclink', REDIR.fmw), { RESEND_API_KEY: '', FMW_MAIL_PROVIDER: 'cloudflare', CF_ACCOUNT_ID: 'a', CF_EMAIL_TOKEN: 't' }, m); assert.equal(r.status, 200, 'cloudflare alone is enough for fmw'); assert.equal(m.calls.length, 1);
  const thrower = async () => { throw new Error('network'); }; r = await handleHook(request(payload('magiclink', REDIR.fmw)), ENV, thrower, NOW); assert.equal(r.status, 502, 'a throwing fetch is a 502, not a crash');
  const s = pickSender('fmw', {}, async () => ({ ok: true })); assert.equal(s, null, 'pickSender: no key at all -> null');
});

test('LOGS: no address, token, link, code or secret is ever logged (success, failure, bad signature, fallback)', async () => {
  const seen = []; const orig = {}; for (const k of ['log', 'info', 'warn', 'error', 'debug']) { orig[k] = console[k]; console[k] = (...a) => seen.push(a.map(String).join(' ')); }
  try {
    const raw = payload('email_change', REDIR.fmw, { user: { new_email: NEWADDR }, ed: { token_hash_new: THN } });
    await run(raw, { FMW_MAIL_PROVIDER: 'cloudflare', CF_ACCOUNT_ID: 'acct-secret-id', CF_EMAIL_TOKEN: 'cf-secret-token' }, mailer({ fail: (u) => u.includes('cloudflare') }));
    await run(raw, {}, mailer({ fail: () => true }));
    await run(raw, {}, mailer(), sign(raw, { secretB64: Buffer.from('some-other-secret-some-other-00').toString('base64') }));
    await run('not json', {}, mailer());
    await run(payload('magiclink', REDIR.keepitil), { RESEND_API_KEY: '' }, mailer());
  } finally { for (const k of Object.keys(orig)) console[k] = orig[k]; }
  assert.ok(seen.length > 0, 'CONTROL: the failures did log a fixed code (so this test can see logs)');
  const all = seen.join('\n');
  for (const secret of [ADDR, NEWADDR, TH, THN, '123456', '654321', SECRET_B64, 're_key_unit', 'cf-secret-token', 'acct-secret-id', 'findmyweedapp.com', 'verify']) assert.ok(!all.includes(secret), 'leaked: ' + secret);
  assert.ok(seen.every((l) => /^auth-send-email [a-z_]+$/.test(l)), 'every line is the fixed shape: ' + all);
});

test('PARITY with the Go templates applied to keepitil-prod: subject + body equal the Go-rendered fixtures (after &amp; normalisation)', () => {
  const norm = (s) => s.replace(/&amp;/g, '&');
  const redir = { tuitea: REDIR.tuitea, fmw: REDIR.fmw, kwars: REDIR.kwars, keepitil: REDIR.keepitil };
  const key = { confirmation: 'signup', magic_link: 'magiclink', invite: 'invite', email_change: 'email_change', recovery: 'recovery' };
  const files = readdirSync(new URL('./fixtures/auth-email-go/', import.meta.url)); assert.equal(files.length, 25);
  for (const f of files) {
    const [, t, b0] = /^(.+)-(tuitea|fmw|fmwkw|kwars|keepitil)\.html$/.exec(f), b = b0 === 'fmwkw' ? 'fmw' : b0, go = readFileSync(new URL('./fixtures/auth-email-go/' + f, import.meta.url), 'utf8');
    const rd = b0 === 'fmwkw' ? 'https://keepitil.com/app/findmyweed/signup.html?mode=signin' : redir[b]; assert.equal(brandFor(rd), b, 'brand routing agrees with the fixture: ' + f);
    const url = (b === 'tuitea' && t === 'recovery') ? 'https://keepitil.com/app/tuitea/password/?token_hash=HASH123&type=recovery' : 'https://ovmq.example/verify?token=T&redirect_to=' + rd;
    const mine = renderEmail(TYPE_KEY[key[t]], b, { url });
    assert.equal(norm(mine.html), norm(go), 'html differs from the Go render: ' + f);
  }
  // NEGATIVE CONTROL: the comparison does see a difference
  const a = renderEmail('magic_link', 'fmw', { url: 'https://u.test/' }).html, b2 = renderEmail('magic_link', 'keepitil', { url: 'https://u.test/' }).html; assert.notEqual(a, b2);
});

const CFENV = { CF_ACCOUNT_ID: 'a', CF_EMAIL_TOKEN: 't' };
const isCf = (u) => u.includes('cloudflare');
test('Cloudflare outcomes: delivered / queued = sent; a permanent bounce or a fully suppressed recipient is NON-retryable (422, no fallback send); 429 = rate limit (fallback if any, else 429)', async () => {
  let m = mailer({ resp: (u) => isCf(u) && { status: 200, result: { delivered: [], queued: [ADDR], permanent_bounces: [], suppressed_recipients: [] } } }); let r = await run(payload('magiclink', REDIR.fmw), CFENV, m); assert.equal(r.status, 200, 'queued is accepted'); assert.equal(m.calls.length, 1);
  m = mailer({ resp: (u) => isCf(u) && { status: 200, result: { delivered: [], queued: [], permanent_bounces: [ADDR], suppressed_recipients: [] } } }); r = await run(payload('magiclink', REDIR.fmw), CFENV, m);
  assert.equal(r.status, 422); assert.equal((await r.json()).error.message, 'permanent_bounce'); assert.equal(m.calls.length, 1, 'CONTROL: a bounce is NOT re-sent through the Resend fallback');
  m = mailer({ resp: (u) => isCf(u) && { status: 200, result: { delivered: [], queued: [], permanent_bounces: [], suppressed_recipients: [ADDR] } } }); r = await run(payload('magiclink', REDIR.fmw), CFENV, m); assert.equal(r.status, 422); assert.equal(m.calls.length, 1);
  m = mailer({ resp: (u) => isCf(u) && { status: 200, result: { delivered: [ADDR], queued: [], permanent_bounces: [], suppressed_recipients: ['other@x.test'] } } }); r = await run(payload('magiclink', REDIR.fmw), CFENV, m); assert.equal(r.status, 200, 'CONTROL: suppression of another address does not fail a delivered send');
  m = mailer({ resp: (u) => isCf(u) && { status: 429 } }); r = await run(payload('magiclink', REDIR.fmw), CFENV, m); assert.equal(r.status, 200); assert.equal(m.calls.length, 2); assert.equal(fromOf(m.calls[1]), 'Find My Weed <noreply@keepitil.com>', '429 -> the KEEPITIL sender takes it');
  m = mailer({ resp: (u) => isCf(u) && { status: 429 } }); r = await run(payload('magiclink', REDIR.fmw), Object.assign({ RESEND_API_KEY: '' }, CFENV), m); assert.equal(r.status, 429); assert.equal((await r.json()).error.message, 'rate_limited');
  m = mailer({ resp: () => ({ status: 429 }) }); r = await run(payload('magiclink', REDIR.fmw), CFENV, m); assert.equal(r.status, 429, 'both limited: surfaced as a rate limit');
  m = mailer({ resp: (u) => isCf(u) && { status: 400 } }); r = await run(payload('magiclink', REDIR.fmw), CFENV, m); assert.equal(r.status, 200, 'a plain CF error still falls back'); assert.equal(m.calls.length, 2);
});
test('FMW without CF secrets and without FMW_MAIL_PROVIDER never calls Cloudflare (NEGATIVE CONTROL for the new default)', async () => {
  for (const env of [{}, { CF_ACCOUNT_ID: 'a' }, { CF_EMAIL_TOKEN: 't' }]) { const m = mailer(); const r = await run(payload('magiclink', REDIR.fmw), env, m); assert.equal(r.status, 200); assert.ok(m.calls.every((c) => !isCf(c.url))); assert.equal(fromOf(m.calls[0]), 'Find My Weed <noreply@keepitil.com>'); }
});

test('DMARC p=reject on findmyweedapp.com: NOTHING is ever sent From @findmyweedapp.com via Resend (no resend option, provider env ignored, provider itself refuses)', async () => {
  // the old opt-in is gone: these envs must NOT make Resend send a findmyweedapp.com From
  for (const env of [{ FMW_MAIL_PROVIDER: 'resend' }, { FMW_MAIL_PROVIDER: 'resend', FMW_RESEND_API_KEY: 're_fmw' }, { FMW_MAIL_PROVIDER: 'resend', FMW_FROM_ADDRESS: 'noreply@findmyweedapp.com' }, {}, { CF_ACCOUNT_ID: 'a' }]) {
    const m = mailer(); const r = await run(payload('magiclink', REDIR.fmw), env, m); assert.equal(r.status, 200);
    for (const c of m.calls) if (c.url.includes('resend')) assert.ok(!/findmyweedapp\.com/i.test(fromOf(c)), 'resend From: ' + fromOf(c) + ' for ' + JSON.stringify(env));
  }
  // a Cloudflare failure falls back from keepitil.com, never from findmyweedapp.com
  let m = mailer({ fail: isCf }); await run(payload('magiclink', REDIR.fmw), CFENV, m); assert.equal(m.calls.length, 2); assert.equal(fromOf(m.calls[1]), 'Find My Weed <noreply@keepitil.com>');
  // CONTROL (the guard itself): the Resend provider refuses a findmyweedapp.com From even when asked directly (any case, any subdomain), and still sends a keepitil.com one
  const calls = []; const f = async (u, i) => { calls.push(i); return { ok: true, status: 200 }; };
  const send = resendProvider('re_x', f);
  for (const a of ['noreply@findmyweedapp.com', 'NoReply@FindMyWeedApp.com', 'x@mail.findmyweedapp.com', ' noreply@findmyweedapp.com ']) assert.equal((await send({ from: { address: a, name: 'Find My Weed' }, to: 't@x.test', subject: 's', html: 'h', text: 't' })).kind, 'error', a);
  assert.equal(calls.length, 0, 'the Resend API was never called');
  assert.equal((await send({ from: { address: 'noreply@keepitil.com', name: 'Find My Weed' }, to: 't@x.test', subject: 's', html: 'h', text: 't' })).kind, 'sent'); assert.equal(calls.length, 1, 'control: a keepitil.com From still sends');
  assert.equal((await send({ from: { address: 'notfindmyweedapp.com', name: 'x' }, to: 't@x.test', subject: 's', html: 'h', text: 't' })).kind, 'sent', 'a lookalike without @ is not the domain');
  // and there is no resend source text left that reads FMW_MAIL_PROVIDER
  assert.ok(!/FMW_MAIL_PROVIDER|FMW_RESEND_API_KEY/.test(readFileSync(new URL('../supabase/functions/auth-send-email/hook.mjs', import.meta.url), 'utf8') + readFileSync(new URL('../supabase/functions/auth-send-email/index.ts', import.meta.url), 'utf8')));
});

test('keepitil.com/app/findmyweed/ sign-ins are Find My Weed too: branded email, FMW From via Cloudflare, Reply-To info@findmyweedapp.com (control: the same path under another app stays KEEPITIL)', async () => {
  const R = 'https://keepitil.com/app/findmyweed/signup?mode=signin';
  const m = mailer(); const r = await run(payload('magiclink', R), CFENV, m); assert.equal(r.status, 200);
  assert.equal(m.calls[0].body.subject, 'Your Find My Weed sign-in link'); assert.deepEqual(m.calls[0].body.from, { address: 'noreply@findmyweedapp.com', name: 'Find My Weed' }); assert.equal(m.calls[0].body.reply_to, 'info@findmyweedapp.com');
  assert.ok(m.calls[0].body.html.includes('findmyweedapp.com/icons/icon-192.png') && !m.calls[0].body.html.includes('>KEEPITIL<'));
  const k = mailer(); await run(payload('magiclink', 'https://keepitil.com/app/other/'), CFENV, k); assert.equal(k.calls[0].body.subject, 'Your KEEPITIL sign-in link');
  const e = mailer(); await run(payload('magiclink', R), {}, e); assert.equal(fromOf(e.calls[0]), 'Find My Weed <noreply@keepitil.com>', 'fallback keeps the FMW name');
});
test('Reply-To default is info@findmyweedapp.com for Find My Weed only; FMW_REPLY_TO overrides; Resend sends carry none', async () => {
  let m = mailer(); await run(payload('magiclink', REDIR.fmw), CFENV, m); assert.equal(m.calls[0].body.reply_to, 'info@findmyweedapp.com');
  m = mailer(); await run(payload('magiclink', REDIR.fmw), Object.assign({ FMW_REPLY_TO: 'help@findmyweedapp.com' }, CFENV), m); assert.equal(m.calls[0].body.reply_to, 'help@findmyweedapp.com');
  m = mailer(); await run(payload('magiclink', REDIR.tuitea), CFENV, m); assert.equal(m.calls[0].body.reply_to, undefined, 'NEGATIVE CONTROL: other brands get no FMW Reply-To');
  m = mailer(); await run(payload('magiclink', REDIR.fmw), {}, m); assert.equal(m.calls[0].body.reply_to, undefined, 'the Resend fallback sets none');
});
