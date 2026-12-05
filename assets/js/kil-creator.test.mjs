// Creator promote panel. Run: node --test assets/js/kil-creator.test.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const C = require('./kil-creator.js');
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const mk = () => new JSDOM('<!doctype html><div id="creator-tools"></div>').window.document;
const EV = { event_id: 9, slug: 'big-night', title: 'Big Night' };

test('public and promoter links stay on keepitil and encode the promoter', () => {
  assert.equal(C.publicUrl('big-night'), 'https://keepitil.com/event?e=big-night');
  const u = new URL(C.trackingUrl('big-night', { source: 'ig', medium: 'social', campaign: 'fri', promoter: 'ray' }));
  assert.equal(u.origin + u.pathname, 'https://keepitil.com/event');
  assert.equal(u.searchParams.get('e'), 'big-night');
  assert.equal(u.searchParams.get('utm_content'), 'ray');
  assert.equal(u.searchParams.get('utm_source'), 'ig');
  assert.equal(C.trackingUrl('big-night', { promoter: 'a<b>' }).includes('<'), false);
});

test('render: title, link, and code fields are text; a hostile title is not HTML', () => {
  const doc = mk();
  const n = C.render(doc, [Object.assign({}, EV, { title: '<img src=x onerror=alert(1)>' })]);
  assert.equal(n.querySelector('img'), null);
  assert.ok(n.querySelector('.cr-title').textContent.includes('<img'));
  assert.equal(n.querySelector('.cr-link').getAttribute('href'), 'https://keepitil.com/event?e=big-night');
  assert.equal(n.querySelectorAll('button').length >= 2, true);
  const src = readFileSync(join(root, 'assets/js/kil-creator.js'), 'utf8');
  assert.doesNotMatch(src, /innerHTML|onclick|onchange|onsubmit/);
});

test('render: a bad slug gets no link', () => {
  const doc = mk();
  const n = C.render(doc, [{ event_id: 1, slug: '../x', title: 'Nope' }]);
  assert.equal(n.querySelector('a'), null);
  assert.match(n.querySelector('.cr-note').textContent, /no public link/);
});

test('code shape: letters, numbers, underscore, hyphen; 2 to 24', () => {
  assert.equal(C.codeOk('EARLY'), true);
  assert.equal(C.codeOk('A'), false);
  assert.equal(C.codeOk('has space'), false);
  assert.equal(C.codeOk('<script>'), false);
});

test('dashboard mounts the promote panel inside the events tab', () => {
  const h = readFileSync(join(root, 'dashboard.html'), 'utf8');
  assert.match(h, /id="creator-tools"/);
  assert.match(h, /kil-creator\.js/);
  assert.match(h, /KilCreator\.mount\(document\.getElementById\('creator-tools'\), supa\)/);
});

test('attendees are text, searchable, and the csv neutralizes formula cells', async () => {
  const doc = mk();
  const rows = [
    { name: '=cmd|calc', email: 'a@b.co', tier: 'GA', quantity: 2, checked_in: true, at: '2026-12-01T00:00:00Z' },
    { name: '<img src=x onerror=alert(1)>', email: 'c@d.co', tier: 'VIP', quantity: 1, checked_in: false, at: '2026-12-02T00:00:00Z' },
  ];
  const n = C.render(doc, [EV], { loadCustomers: function () { return Promise.resolve(rows); } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(n.querySelector('img'), null);
  assert.equal(n.querySelectorAll('.cr-att-row').length, 2);
  n.querySelector('.cr-find').value = 'vip';
  n.querySelector('.cr-find').dispatchEvent(new doc.defaultView.Event('input', { bubbles: true }));
  assert.equal(n.querySelectorAll('.cr-att-row').length, 1);
  assert.match(n.querySelector('.cr-att-row').textContent, /<img/);
  const csv = C.toCsv(rows);
  assert.match(csv, /'=cmd\|calc/);
  assert.match(csv, /<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(readFileSync(join(root, 'assets/js/kil-creator.js'), 'utf8'), /innerHTML|onclick=/);
});

test('attendees RPC is owner-only', () => {
  const sql = readFileSync(join(root, 'supabase/migrations/20261127172000_owner_attendees.sql'), 'utf8');
  assert.match(sql, /not public\.kil_row_owned\(v_id\)/);
  assert.match(sql, /from public\.event_registrations r where r\.event_id = v_id/);
  assert.match(sql, /where o\.event_id = v_id and o\.status = 'paid'/);
  assert.match(sql, /revoke all on function public\.kil_event_customers\(text\) from public, anon/);
  assert.match(sql, /grant execute on function public\.kil_event_customers\(text\) to authenticated/);
  assert.doesNotMatch(sql, /to anon/);
});

test('promo migration is owner-only and the hit beacon is not a reader', () => {
  const sql = readFileSync(join(root, 'supabase/migrations/20261127171000_creator_promo.sql'), 'utf8');
  assert.match(sql, /kil_row_owned\(p_event_id\)/);
  assert.match(sql, /kil_row_owned\(v_id\)/);
  assert.doesNotMatch(sql, /revoke all on public\.event_promo_codes/, 'the existing promo table keeps its grants');
  assert.match(sql, /revoke all on public\.event_link_hits from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.kil_record_event_hit\(text, text, text, text, text, text\) to anon, authenticated/);
  assert.doesNotMatch(sql, /grant select on public\.event_promo_codes/);
  assert.doesNotMatch(sql, /grant select on public\.event_link_hits/);
});

test('G15 email attendees: hidden until the server counts; confirm tap; sends subject + body for THIS slug; maps errors', async () => {
  const doc = mk();
  const sent = [];
  let answer = { ok: true, sent: 2, failed: 0 };
  let count = { error: 'x' };
  const n = C.render(doc, [EV], {
    countRecipients: (slug) => Promise.resolve(slug === 'big-night' ? count : {}),
    emailAttendees: (p) => { sent.push(p); return Promise.resolve(answer); },
  });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  await tick();
  const box = n.querySelector('.cr-mail');
  assert.equal(box.hidden, true, 'no migration yet (count RPC errors) -> the form stays hidden');
  count = { ok: true, recipients: 2 };
  const n2 = C.render(doc, [EV], { countRecipients: () => Promise.resolve(count), emailAttendees: (p) => { sent.push(p); return Promise.resolve(answer); } });
  await tick();
  const b2 = n2.querySelector('.cr-mail');
  assert.equal(b2.hidden, false); assert.match(b2.querySelector('.cr-note').textContent, /^2 attendees with an email address/);
  const subj = b2.querySelector('.cr-mail-subj'), body = b2.querySelector('.cr-mail-body'), btn = b2.querySelector('button'), msg = b2.querySelector('.cr-msg');
  btn.click(); assert.match(msg.textContent, /subject of 3 to 120/); assert.equal(sent.length, 0);
  subj.value = 'Doors at 9'; body.value = '<b>Bring</b> your ticket';
  btn.click(); assert.equal(sent.length, 0, 'first tap only arms'); assert.equal(btn.textContent, 'Tap again to send');
  btn.click(); await tick(); await tick();
  assert.deepEqual(sent, [{ slug: 'big-night', subject: 'Doors at 9', body: '<b>Bring</b> your ticket' }]);
  assert.equal(msg.textContent, 'Sent to 2 people.'); assert.equal(subj.value, '');
  assert.equal(b2.querySelector('b'), null, 'the message never becomes HTML in the dashboard');
  answer = { error: 'rate_limited', message: 'x' };
  subj.value = 'Doors at 9'; body.value = 'Bring your ticket please'; btn.click(); btn.click(); await tick(); await tick();
  assert.match(msg.textContent, /today's limit/);
  answer = { error: 'weird' }; btn.click(); btn.click(); await tick(); await tick();
  assert.equal(msg.textContent, 'Could not send. Please try again.');
});

test('G15 sendAttendeeEmail: POSTs JSON with the user token to the attendee-email function only; failures become { error }', async () => {
  const calls = [];
  const f = (u, o) => { calls.push([u, o]); return Promise.resolve({ json: () => Promise.resolve({ ok: true, sent: 1 }) }); };
  assert.deepEqual(await C.sendAttendeeEmail(f, 'tok', { slug: 's', subject: 'Hey you', body: 'b'.repeat(10) }), { ok: true, sent: 1 });
  assert.equal(calls[0][0], 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/functions/v1/attendee-email');
  assert.equal(calls[0][1].headers.Authorization, 'Bearer tok'); assert.deepEqual(JSON.parse(calls[0][1].body), { slug: 's', subject: 'Hey you', body: 'bbbbbbbbbb' });
  assert.deepEqual(await C.sendAttendeeEmail(f, '', {}), { error: 'not_authenticated' });
  assert.deepEqual(await C.sendAttendeeEmail(() => Promise.resolve({ json: () => Promise.reject(new Error('html')) }), 't', {}), { error: 'server' });
  assert.equal(C.emailCheck('Hi', 'long enough body'), 'bad_subject'); assert.equal(C.emailCheck('Hello', 'short'), 'bad_body'); assert.equal(C.emailCheck('Hello', 'long enough body'), '');
});

test('NEGATIVE CONTROL: without an emailAttendees handler there is no email form at all', () => {
  const n = C.render(mk(), [EV], {});
  assert.equal(n.querySelector('.cr-mail'), null);
});
