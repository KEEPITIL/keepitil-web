// R12: the buyer's ticket confirmation email (supabase/functions/stripe-webhook/ticket-email.mjs) and where webhook.mjs sends it. No network, no Stripe,
// no database: a fake fetch and fake webhook deps. Each rule has a NEGATIVE CONTROL.   node --test tests/ticket-email.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildTicketEmail, ticketPayload, qrTable, makeTicketEmailSender, FROM } from '../supabase/functions/stripe-webhook/ticket-email.mjs';
import { handle } from '../supabase/functions/stripe-webhook/webhook.mjs';
import qrcode from '../supabase/functions/stripe-webhook/qrcode.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const require = createRequire(import.meta.url);
const KilTicketQr = require('../assets/js/kil-ticket-qr.js');
const T1 = '0123456789abcdef0123456789abcdef', T2 = 'fedcba9876543210fedcba9876543210';
const EV = { title: 'Night <Owl> & Friends', slug: 'night-owl', starts_at: '2026-12-13T04:00:00Z', tz: 'America/Los_Angeles', venue: 'The Hall', city: 'Oakland' };
const TIX = [{ qr_token: T1, qty: 2, tier_name: 'GA' }, { qr_token: T2, qty: 1, tier_name: 'VIP' }];

// read the QR back out of the email's table: the dark cells must be exactly the generator's matrix for the door payload
function matrixOf(html) {
  const rows = html.split('<tr>').slice(1).map((r) => (r.match(/bgcolor="#(000000|ffffff)"/g) || []).map((c) => c.includes('000000')));
  return rows.slice(4, rows.length - 4).map((r) => r.slice(4, r.length - 4));
}

test('the QR in the email encodes the same door payload /tickets shows (KilTicketQr.payload with prefix), module for module', () => {
  for (const t of [T1, T2.toUpperCase()]) assert.equal(ticketPayload(t), KilTicketQr.payload(t, { prefix: true }));
  for (const bad of ['', null, 'abc', T1 + '0', 'g'.repeat(32), '1234']) assert.equal(ticketPayload(bad), '', 'CONTROL: ' + bad);
  const q = qrcode(0, 'M'); q.addData('KIL-' + T1); q.make(); const n = q.getModuleCount();
  const m = matrixOf(qrTable('KIL-' + T1));
  assert.equal(m.length, n); assert.ok(m.every((r) => r.length === n));
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) assert.equal(m[r][c], q.isDark(r, c), r + ',' + c);
  const other = matrixOf(qrTable('KIL-' + T2)); assert.notDeepEqual(other, m, 'CONTROL: another token draws another QR');
  assert.doesNotMatch(qrTable('KIL-' + T1), /<img|<svg|data:|https?:/, 'no image, no SVG, no third-party QR host');
});

test('buildTicketEmail: subject, date in the event time zone, place, every ticket with its tier, admits count, QR and code; title escaped; link to /tickets', () => {
  const m = buildTicketEmail({ to: 'buyer@x.test', event: EV, tickets: TIX });
  assert.equal(m.to, 'buyer@x.test'); assert.equal(m.subject, 'Your tickets: Night <Owl> & Friends');
  assert.match(m.html, /Night &lt;Owl&gt; &amp; Friends/); assert.doesNotMatch(m.html, /<Owl>/, 'title is escaped in the HTML');
  assert.match(m.text, /Sat, Dec 12, 2026, 8:00\s?PM PST/, 'the start in the event time zone (04:00 UTC = 8 PM the day before in LA)');
  assert.match(m.text, /The Hall, Oakland/);
  assert.match(m.text, /Ticket 1 of 2: GA · Admits 2\nKIL-0123456789abcdef0123456789abcdef/); assert.match(m.text, /Ticket 2 of 2: VIP · Admits 1\nKIL-fedcba9876543210fedcba9876543210/);
  assert.equal((m.html.match(/role="img" aria-label="Ticket QR code"/g) || []).length, 2, 'one QR per ticket row');
  assert.match(m.html, /href="https:\/\/keepitil\.com\/tickets\?e=night-owl"/); assert.match(m.text, /View your tickets: https:\/\/keepitil\.com\/tickets\?e=night-owl/);
  const one = buildTicketEmail({ to: 'b@x.test', event: EV, tickets: [TIX[1]] }); assert.doesNotMatch(one.text, /Ticket 1 of/); assert.match(one.text, /^VIP · Admits 1$/m);
});

test('NEGATIVE CONTROLS: no address, a bad address, or no valid ticket token builds nothing; a bad token is left out, not printed', () => {
  for (const to of ['', null, 'nope', 'a@b', 'x <y@z.test>']) assert.equal(buildTicketEmail({ to, event: EV, tickets: TIX }), null, String(to));
  assert.equal(buildTicketEmail({ to: 'b@x.test', event: EV, tickets: [{ qr_token: 'bad' }] }), null);
  assert.equal(buildTicketEmail({ to: 'b@x.test', event: EV, tickets: [] }), null);
  const m = buildTicketEmail({ to: 'b@x.test', event: EV, tickets: [{ qr_token: 'zz' + T1.slice(2) }, TIX[0]] });
  assert.doesNotMatch(m.text, /zz/); assert.doesNotMatch(m.text, /Ticket 1 of/, 'only the one valid ticket');
  const noDate = buildTicketEmail({ to: 'b@x.test', event: { title: 'X' }, tickets: [TIX[0]] }); assert.match(noDate.html, /tickets"/, 'no slug: plain /tickets link'); assert.ok(noDate);
});

function fetchSpy(status = 200) { const calls = []; const f = async (url, init) => { calls.push({ url, init }); return new Response('{"id":"em_1"}', { status }); }; return { calls, f }; }
const load = async (eventId, tokens) => ({ event: EV, tickets: TIX.filter((t) => tokens.indexOf(t.qr_token) >= 0) });
const CTX = { session: 'cs_1', event_id: 42, to: 'buyer@x.test', qr_tokens: [T1, T2] };

test('sender: OFF unless TICKET_EMAIL_ENABLED is exactly "true"; needs RESEND_API_KEY; sends ONE Resend email from noreply@keepitil.com with an idempotency key', async () => {
  for (const v of [undefined, '', 'false', 'TRUE', '1']) { const s = fetchSpy(); assert.equal(await makeTicketEmailSender({ TICKET_EMAIL_ENABLED: v, RESEND_API_KEY: 're_x' }, s.f, load)(CTX), 'off', String(v)); assert.equal(s.calls.length, 0); }
  let s = fetchSpy(); assert.equal(await makeTicketEmailSender({ TICKET_EMAIL_ENABLED: 'true' }, s.f, load)(CTX), 'not_configured'); assert.equal(s.calls.length, 0);
  s = fetchSpy(); assert.equal(await makeTicketEmailSender({ TICKET_EMAIL_ENABLED: 'true', RESEND_API_KEY: 're_x' }, s.f, load)(CTX), 'sent');
  assert.equal(s.calls.length, 1); assert.equal(s.calls[0].url, 'https://api.resend.com/emails');
  const h = s.calls[0].init.headers, b = JSON.parse(s.calls[0].init.body);
  assert.equal(h.authorization, 'Bearer re_x'); assert.equal(h['idempotency-key'], 'kil-tickets-cs_1-' + [T1, T2].sort().join('').slice(0, 64));
  assert.equal(b.from, 'KEEPITIL Tickets <noreply@keepitil.com>'); assert.equal(FROM.address, 'noreply@keepitil.com'); assert.deepEqual(b.to, ['buyer@x.test']); assert.match(b.text, /KIL-0123/);
});

test('sender: a Resend error, a throwing fetch or loader answer "failed"; nothing valid to send answers "nothing_to_send"; it never throws', async () => {
  const on = { TICKET_EMAIL_ENABLED: 'true', RESEND_API_KEY: 're_x' };
  assert.equal(await makeTicketEmailSender(on, fetchSpy(422).f, load)(CTX), 'failed');
  assert.equal(await makeTicketEmailSender(on, async () => { throw new Error('net'); }, load)(CTX), 'failed');
  assert.equal(await makeTicketEmailSender(on, fetchSpy().f, async () => { throw new Error('db'); })(CTX), 'failed');
  for (const c of [Object.assign({}, CTX, { to: null }), Object.assign({}, CTX, { qr_tokens: ['bad'] }), Object.assign({}, CTX, { qr_tokens: [] })]) { const s = fetchSpy(); assert.equal(await makeTicketEmailSender(on, s.f, load)(c), 'nothing_to_send'); assert.equal(s.calls.length, 0); }
  const s = fetchSpy(); assert.equal(await makeTicketEmailSender(on, s.f, async () => ({ event: EV, tickets: [] }))(CTX), 'nothing_to_send'); assert.equal(s.calls.length, 0);
});

// webhook.mjs: when the email is asked for
function deps(fulfil, email) {
  const calls = [], led = [], logs = [], sent = [];
  return { calls, led, logs, sent,
    rpc: async (name, args) => { calls.push([name, args]); if (name === 'fulfill_ticket_order') return { data: fulfil }; return { data: { ok: true } }; },
    paymentIntent: async () => ({ application_fee_amount: 300, transfer_data: { destination: 'acct_host' } }), listRefunds: async () => [], tiers: async () => [],
    ledger: async (e, outcome, detail) => { led.push([outcome, detail]); }, log: (m) => logs.push(m),
    ticketEmail: email === undefined ? async (ctx) => { sent.push(ctx); return 'sent'; } : email };
}
const paidSession = { id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', payment_intent: 'pi_1', customer_details: { email: 'buyer@x.test' }, metadata: { event_id: '42', items: '[{"t":7,"q":2,"u":2500}]' } } } };

test('webhook: a paid checkout that inserted rows emails the buyer once with the new tokens; the outcome is in the ledger', async () => {
  const d = deps({ ok: true, inserted: 2, skipped_duplicate: 0, event_status: 'published', qr_tokens: [T1, T2] });
  const r = await handle(paidSession, d); assert.equal(r.status, 200);
  assert.deepEqual(d.sent, [{ session: 'cs_1', event_id: 42, to: 'buyer@x.test', qr_tokens: [T1, T2] }]);
  assert.equal(d.led.at(-1)[0], 'fulfilled'); assert.equal(d.led.at(-1)[1].email, 'sent');
});

test('NEGATIVE CONTROLS (webhook): a Stripe RETRY (rows skipped as duplicates) sends nothing; no tokens sends nothing; no sender (OFF) sends nothing; unpaid sends nothing', async () => {
  let d = deps({ ok: true, inserted: 0, skipped_duplicate: 2, event_status: 'published', qr_tokens: [] }); await handle(paidSession, d); assert.equal(d.sent.length, 0); assert.equal(d.led.at(-1)[1].email, undefined);
  d = deps({ ok: true, inserted: 1, skipped_duplicate: 0, event_status: 'published' }); await handle(paidSession, d); assert.equal(d.sent.length, 0, 'older SQL without qr_tokens');
  d = deps({ ok: true, inserted: 1, qr_tokens: [T1], event_status: 'published' }, null); const r = await handle(paidSession, d); assert.equal(r.status, 200); assert.equal(d.led.at(-1)[1].email, undefined);
  d = deps({ ok: true, inserted: 1, qr_tokens: [T1] }); await handle({ ...paidSession, data: { object: { ...paidSession.data.object, payment_status: 'unpaid' } } }, d); assert.equal(d.sent.length, 0);
  const noFix = rd('supabase/functions/stripe-webhook/webhook.mjs').replace('data.inserted > 0 && Array.isArray(data.qr_tokens)', 'Array.isArray(data.qr_tokens)');
  assert.notEqual(noFix, rd('supabase/functions/stripe-webhook/webhook.mjs'));
  const H = (await import('data:text/javascript,' + encodeURIComponent(noFix))).handle;
  d = deps({ ok: true, inserted: 0, skipped_duplicate: 2, event_status: 'published', qr_tokens: [T1] }); await H(paidSession, d);
  assert.equal(d.sent.length, 1, 'CONTROL: without the insert-only rule a Stripe retry would email the buyer again');
});

test('webhook: an email that throws or fails never fails the order (200, ledger "fulfilled", email "failed")', async () => {
  let d = deps({ ok: true, inserted: 1, qr_tokens: [T1], event_status: 'published' }, async () => { throw new Error('boom'); });
  let r = await handle(paidSession, d); assert.equal(r.status, 200); assert.equal(d.led.at(-1)[0], 'fulfilled'); assert.equal(d.led.at(-1)[1].email, 'failed'); assert.deepEqual(d.logs, ['ticket email failed']);
  d = deps({ ok: true, inserted: 1, qr_tokens: [T1], event_status: 'published' }, async () => 'failed'); r = await handle(paidSession, d); assert.equal(r.status, 200); assert.equal(d.led.at(-1)[1].email, 'failed');
});

test('wiring: index.ts passes the sender gated by TICKET_EMAIL_ENABLED + RESEND_API_KEY and reads only event, order and tier fields; qrcode.mjs is the vendor file byte for byte', () => {
  const idx = rd('supabase/functions/stripe-webhook/index.ts');
  assert.match(idx, /import \{ makeTicketEmailSender \} from "\.\/ticket-email\.mjs";/);
  assert.match(idx, /TICKET_EMAIL_ENABLED: Deno\.env\.get\("TICKET_EMAIL_ENABLED"\) \|\| ""/);
  assert.match(idx, /from\("events"\)\.select\("title,slug,starts_at,tz,venue,city"\)/); assert.match(idx, /from\("event_orders"\)\.select\("qr_token,qty,tier_id"\)\.eq\("event_id", eventId\)\.in\("qr_token", tokens\)/);
  const vendor = rd('assets/js/vendor/qrcode.js'), copy = rd('supabase/functions/stripe-webhook/qrcode.mjs');
  const body = copy.split('\n').slice(2).join('\n'); assert.equal(body, vendor + '\nexport default qrcode;\n', 'regenerate qrcode.mjs from the vendor file');
});
