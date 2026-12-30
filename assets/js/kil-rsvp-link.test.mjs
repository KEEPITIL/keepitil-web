// RSVP by link, no account (Joe 12-30, feature A): first name + email or phone, "show my first name", the going names line, honeypot, and the organizer list's phone.
// Run: node --test assets/js/kil-rsvp-link.test.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const R = require('./kil-rsvp.js');
const C = require('./kil-creator.js');
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = new Date('2026-11-25T20:00:00Z');
const EV = { slug: '80s-night-1', id: 4242, startsAt: '2026-11-28T05:00:00Z' };
const tick = () => new Promise((r) => setTimeout(r, 0));
function setup({ names = null, namesLate = false, badge = null } = {}) {
  const dom = new JSDOM('<!doctype html><body><div id="ev-rsvp"></div><span id="ev-going"></span></body>');
  const doc = dom.window.document, host = doc.getElementById('ev-rsvp'), going = doc.getElementById('ev-going');
  if (badge != null) going.setAttribute('data-n', String(badge));
  const calls = [], rpcs = []; let resolveNames = null;
  const sb = { from: (t) => ({ insert: (rec) => { calls.push([t, rec]); return Promise.resolve({ error: null }); } }),
    rpc: (fn, args) => { rpcs.push([fn, args]); if (fn !== 'get_event_going_names') return Promise.resolve({ data: null }); return namesLate ? new Promise((r) => { resolveNames = () => r({ data: names }); }) : Promise.resolve({ data: names }); } };
  const mem = {}; const store = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  const api = { dom, doc, host, calls, rpcs, mem, late: () => resolveNames && resolveNames(), mount: () => R.mount(host, { ev: EV, sb, store, now: NOW, going }) };
  return api;
}
const fire = (s, el, type) => el.dispatchEvent(new s.dom.window.Event(type, { bubbles: true, cancelable: true }));
async function going(s) { s.mount(); fire(s, s.host.querySelector('.rsvp-tap'), 'click'); await tick(); s.calls.length = 0; }
const fill = (s, v) => { const q = (sel) => s.host.querySelector(sel); if ('name' in v) q('#rsvp-name').value = v.name; if ('email' in v) q('#rsvp-email').value = v.email; if ('phone' in v) q('#rsvp-phone').value = v.phone; if (v.show) q('#rsvp-show').checked = true; if ('hp' in v) q('input.rsvp-hp').value = v.hp; };
const submit = async (s) => { fire(s, s.host.querySelector('form.rsvp-mail'), 'submit'); await tick(); };
const err = (s) => s.host.querySelector('.rsvp-err').textContent;

test('the details form: first name, email, phone, "show my first name", a honeypot, and a plain line on who sees what', async () => {
  const s = setup(); await going(s);
  const f = s.host.querySelector('form.rsvp-mail');
  for (const sel of ['#rsvp-name[autocomplete=given-name]', '#rsvp-email', '#rsvp-phone[type=tel]', '#rsvp-show[type=checkbox]']) assert.ok(f.querySelector(sel), sel);
  const hp = f.querySelector('input.rsvp-hp'); assert.ok(hp); assert.equal(hp.tabIndex, -1); assert.equal(hp.getAttribute('aria-hidden'), 'true'); assert.equal(f.querySelector('#rsvp-show').checked, false, 'showing the name is opt-in, off by default');
  assert.match(f.querySelector('.rsvp-priv').textContent, /Only your first name is ever shown to other guests, and only if you tick the box/);
  assert.equal(s.host.querySelector('.rsvp-tap'), null); assert.match(s.host.querySelector('.rsvp-done').textContent, /you're in/i);
});
test('no account needed: name + email sends ONE row with the first name, the email, source link_rsvp and the same device id as the tap', async () => {
  const s = setup(); s.mount(); fire(s, s.host.querySelector('.rsvp-tap'), 'click'); await tick(); const tapDevice = s.calls[0][1].answers.device; s.calls.length = 0;
  fill(s, { name: '  Maya Lopez ', email: 'maya@example.com', show: true }); await submit(s);
  assert.equal(s.calls.length, 1);
  assert.deepEqual(s.calls[0][1], { event_slug: EV.slug, event_id: 4242, buyer_email: 'maya@example.com', buyer_name: 'Maya', answers: { rsvp: true, source: 'link_rsvp', device: tapDevice, show_name: 'true' } });
  assert.equal(s.host.querySelector('form'), null); assert.equal(s.host.querySelector('.rsvp-ok').textContent, R.COPY.emailOk);
});
test('phone instead of email works; name unticked sends show_name false; a bad phone or no contact at all is refused with no insert', async () => {
  const s = setup(); await going(s);
  fill(s, { name: 'Jo' }); await submit(s); assert.equal(err(s), R.COPY.contactBad); assert.equal(s.calls.length, 0);
  fill(s, { name: 'Jo', phone: '12-34' }); await submit(s); assert.equal(err(s), R.COPY.phoneBad); assert.equal(s.calls.length, 0);
  fill(s, { phone: '555abc0000' }); await submit(s); assert.equal(err(s), R.COPY.phoneBad);
  fill(s, { name: 'Jo', phone: '+1 (555) 010-2000' }); await submit(s);
  assert.equal(s.calls.length, 1); const rec = s.calls[0][1];
  assert.equal(rec.buyer_email, undefined); assert.equal(rec.buyer_name, 'Jo'); assert.deepEqual([rec.answers.phone, rec.answers.show_name, rec.answers.source], ['+1 (555) 010-2000', 'false', 'link_rsvp']);
});
test('"show my first name" needs a first name; the name is cut to ONE plain word (no surname, no markup, no links)', async () => {
  const s = setup(); await going(s);
  fill(s, { email: 'a@example.com', show: true }); await submit(s); assert.equal(err(s), R.COPY.nameNeeded); assert.equal(s.calls.length, 0);
  fill(s, { name: '<b>x</b>', email: 'a@example.com', show: true }); await submit(s); assert.equal(err(s), R.COPY.nameNeeded);
  fill(s, { name: 'http://evil.example', email: 'a@example.com', show: true }); await submit(s); assert.equal(err(s), R.COPY.nameNeeded);
  assert.equal(R.firstName('Mary Jane Watson'), 'Mary'); assert.equal(R.firstName("O'Neil-Smith Jr"), "O'Neil-Smith"); assert.equal(R.firstName('Zoë'), 'Zoë'); assert.equal(R.firstName('1234'), ''); assert.equal(R.firstName('A'.repeat(40)), 'A'.repeat(24));
  fill(s, { name: 'Mary Jane', email: 'a@example.com', show: true }); await submit(s); assert.equal(s.calls[0][1].buyer_name, 'Mary');
});
test('anti-spam: a filled honeypot looks done but sends nothing and stores nothing', async () => {
  const s = setup(); await going(s);
  fill(s, { name: 'Bot', email: 'bot@example.com', hp: 'http://spam.example' }); await submit(s);
  assert.equal(s.calls.length, 0); assert.equal(s.host.querySelector('form'), null); assert.ok(!JSON.stringify(s.mem).includes('bot@example.com'));
});
test('an email-only details form is still exactly the old row (no name, phone or show_name keys)', async () => {
  const s = setup(); await going(s); fill(s, { email: 'fan@example.com' }); await submit(s);
  assert.deepEqual(Object.keys(s.calls[0][1].answers).sort(), ['device', 'rsvp', 'source']); assert.equal(s.calls[0][1].answers.source, 'one_tap_followup'); assert.equal('buyer_name' in s.calls[0][1], false);
});
test('going names: first names from the public RPC as text, "N more" from the count badge; nothing when nobody opted in', async () => {
  const s = setup({ names: ['Maya', 'Jo', '<img src=x onerror=alert(1)>', 'x@evil.example'], badge: 9 }); s.mount(); await tick(); await tick();
  const line = s.host.querySelector('.rsvp-names'); assert.ok(line); assert.equal(line.textContent, 'Maya, Jo and 7 more going');
  assert.equal(s.host.querySelector('img'), null); assert.deepEqual(s.rpcs[0], ['get_event_going_names', { p_slug: EV.slug }]);
  const none = setup({ names: [] }); none.mount(); await tick(); await tick(); assert.equal(none.host.querySelector('.rsvp-names'), null);
  const fail = setup({ names: null }); fail.mount(); await tick(); await tick(); assert.equal(fail.host.querySelector('.rsvp-names'), null);
});
test('names that arrive late are added in place: a form someone is typing in is not rebuilt', async () => {
  const s = setup({ names: ['Maya'], namesLate: true }); s.mount(); fire(s, s.host.querySelector('.rsvp-tap'), 'click'); await tick();
  fill(s, { name: 'Sam', email: 'sam@example.com' }); const before = s.host.querySelector('#rsvp-email');
  s.late(); await tick(); await tick();
  assert.equal(s.host.querySelector('#rsvp-email'), before, 'same element'); assert.equal(s.host.querySelector('#rsvp-email').value, 'sam@example.com'); assert.equal(s.host.querySelector('.rsvp-names').textContent, 'Maya going');
});
test('your own first name appears in the line once you tick "show", and only then; nothing personal is written to storage', async () => {
  const s = setup({ names: [] }); await going(s);
  fill(s, { name: 'Sam', phone: '555-010-2000' }); await submit(s); assert.equal(s.host.querySelector('.rsvp-names'), null, 'not ticked: not shown');
  const t = setup({ names: [] }); await going(t); fill(t, { name: 'Sam', phone: '555-010-2000', show: true }); await submit(t);
  assert.equal(t.host.querySelector('.rsvp-names').textContent, 'Sam going');
  assert.ok(!/Sam|555-010/.test(JSON.stringify(t.mem)), 'only flags and the random device id are stored');
});
test('organizer list: the phone shows in the row, is searchable and exports as its own CSV column only when someone left one', () => {
  const rows = [{ name: 'Maya', email: 'maya@example.com', phone: '555-010-2000', tier: 'RSVP', quantity: 1, checked_in: false, at: '2026-12-13T05:04:00Z' }, { name: '', email: '', phone: '555-010-3000', tier: 'RSVP', quantity: 1, checked_in: false, at: '2026-12-13T06:00:00Z' }];
  const csv = C.toCsv(rows, 'America/Los_Angeles').split('\n');
  assert.equal(csv[0], 'name,email,phone,tier,quantity,checked_in,at'); assert.match(csv[1], /^Maya,maya@example.com,555-010-2000,RSVP,1,no,/); assert.match(csv[2], /^,,555-010-3000,RSVP/, 'a phone-only guest is not labelled "not signed in"');
  assert.equal(C.toCsv([{ name: 'A', email: 'a@x.co', tier: 'GA', quantity: 1, at: '' }]).split('\n')[0], 'name,email,tier,quantity,checked_in,at');
});
test('source guards: no HTML sinks, no third-party calls, the honeypot and the phone check are in the shipped file', () => {
  const src = readFileSync(join(root, 'assets/js/kil-rsvp.js'), 'utf8');
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/); assert.doesNotMatch(src, /turnstile|recaptcha|hcaptcha/i, 'the repo has no CAPTCHA, none is invented here');
  assert.match(src, /rsvp-hp/); assert.match(src, /get_event_going_names/);
});
