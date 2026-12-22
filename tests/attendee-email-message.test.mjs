// G15: supabase/functions/attendee-email/message.mjs (pure). One email per attendee, text + HTML, escaped, signed one-click unsubscribe.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readInput, buildEmail, unsubUrl, unsubToken, verifyUnsub, chunks, b64url, unb64url, MAX_BATCH } from '../supabase/functions/attendee-email/message.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const SECRET = 'test-secret';
const EV = { slug: 'night-ab12c', title: 'Night <Show>', owner_handle: 'alice' };
const BASE = 'https://example.supabase.co/functions/v1/attendee-email';

test('readInput: trims, refuses bad slug / short or long subject / short or long body, folds a multi-line subject', () => {
  assert.deepEqual(readInput({ slug: 'night', subject: '  Doors at 9 ', body: ' See you tonight!! \r\n' }), { slug: 'night', subject: 'Doors at 9', body: 'See you tonight!!' });
  assert.equal(readInput(null).error, 'bad_request');
  assert.equal(readInput({ slug: 'Bad Slug', subject: 'Doors', body: 'See you tonight' }).error, 'bad_slug');
  assert.equal(readInput({ slug: 'n', subject: 'Hi', body: 'See you tonight' }).error, 'bad_subject');
  assert.equal(readInput({ slug: 'n', subject: 'x'.repeat(121), body: 'See you tonight' }).error, 'bad_subject');
  assert.equal(readInput({ slug: 'n', subject: 'Doors', body: 'short' }).error, 'bad_body');
  assert.equal(readInput({ slug: 'n', subject: 'Doors\nBcc: evil@x.y', body: 'See you tonight' }).subject, 'Doors Bcc: evil@x.y');
});

test('buildEmail: one recipient, escaped HTML, plain text, why-you-got-this, unsubscribe link + RFC 8058 headers', async () => {
  const u = await unsubUrl(BASE, SECRET, 'Pat@X.test', 'alice');
  const m = buildEmail({ from: 'KEEPITIL Events <events@keepitil.com>', replyTo: 'book@alice.test', to: 'pat@x.test', subject: 'Doors\r\nat 9', body: 'Bring <ID> & ticket', event: EV, unsubscribe: u });
  assert.deepEqual(m.to, ['pat@x.test']); assert.equal(m.reply_to, 'book@alice.test'); assert.equal(m.subject, 'Doors at 9');
  assert.match(m.html, /Bring &lt;ID&gt; &amp; ticket/); assert.doesNotMatch(m.html, /<ID>|<Show>/);
  assert.match(m.text, /Bring <ID> & ticket/); assert.match(m.text, /Stop emails from alice: https:\/\//);
  assert.match(m.text, /ticket or RSVP for Night <Show> on KEEPITIL/);
  assert.equal(m.headers['List-Unsubscribe'], '<' + u + '>'); assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.match(m.html, /https:\/\/keepitil\.com\/event\?e=night-ab12c/);
  assert.equal(buildEmail({ from: 'f', to: 'a@b.c', subject: 's', body: 'b', event: EV, unsubscribe: u }).reply_to, undefined, 'no reply_to without a booking address');
});

test('unsubscribe link: verifies for the same address + organizer; editing the address, the organizer or the token fails', async () => {
  const u = new URL(await unsubUrl(BASE, SECRET, 'Pat@X.test', 'alice'));
  assert.deepEqual(await verifyUnsub(SECRET, u.searchParams), { email: 'pat@x.test', owner: 'alice' });
  const other = new URL(u); other.searchParams.set('e', b64url('sam@x.test'));
  assert.equal(await verifyUnsub(SECRET, other.searchParams), null);
  const org = new URL(u); org.searchParams.set('o', 'bob');
  assert.equal(await verifyUnsub(SECRET, org.searchParams), null);
  const tok = new URL(u); tok.searchParams.set('t', '0'.repeat(32));
  assert.equal(await verifyUnsub(SECRET, tok.searchParams), null);
  assert.equal(await verifyUnsub('another-secret', u.searchParams), null);
  assert.equal(await verifyUnsub(SECRET, new URLSearchParams('u=1&e=%%%&o=alice&t=x')), null);
  assert.equal(unb64url(b64url('é@x.test')), 'é@x.test');
  await assert.rejects(unsubToken('', 'a@b.c', 'alice'));
});

test('chunks: Resend batches of at most 100', () => {
  const list = Array.from({ length: 250 }, (_, i) => i + '@x.test');
  assert.deepEqual(chunks(list).map((c) => c.length), [100, 100, 50]); assert.equal(MAX_BATCH, 100); assert.deepEqual(chunks([]), []);
});

test('index.ts: off unless ATTENDEE_EMAIL_ENABLED=1; send path uses the caller JWT for the RPC; unsubscribe works while off; never sends to more than one address per email', () => {
  const src = fs.readFileSync(path.join(here, '..', 'supabase', 'functions', 'attendee-email', 'index.ts'), 'utf8');
  assert.match(src, /const ENABLED = Deno\.env\.get\("ATTENDEE_EMAIL_ENABLED"\) === "1";/);
  assert.ok(src.indexOf('url.searchParams.get("u") === "1"') < src.indexOf('if (!ENABLED)'), 'unsubscribe is handled before the enabled check');
  assert.match(src, /createClient\(SB_URL, ANON, \{ global: \{ headers: \{ Authorization: auth \} \}/);
  assert.match(src, /asUser\.rpc\("kil_attendee_email_prepare"/);
  assert.doesNotMatch(src, /admin\.rpc\("kil_attendee_email_prepare"/, 'prepare must never run as the service role (it would skip the ownership check)');
  assert.match(src, /group\.map\(async \(to\) => buildEmail\(/);
});
