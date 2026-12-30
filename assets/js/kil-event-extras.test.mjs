// Event page extras (assets/js/kil-rsvp.js, KilEventExtras) + signed-in one-tap RSVP identity. Run: node --test assets/js/kil-event-extras.test.mjs
import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const R = require('./kil-rsvp.js');
const X = R.extras;
const tick = (n = 5) => new Promise((r) => setTimeout(r, n));

test('timeLabel: start time and zone in the EVENT zone, never the viewer', () => {
  assert.equal(X.timeLabel('2027-03-05T05:00:00Z', 'America/New_York'), '12:00 AM EST'.replace('12:00 AM EST', ''), 'midnight sharp = date only, no time is claimed');
  assert.equal(X.timeLabel('2026-12-13T05:00:00Z', 'America/Los_Angeles'), '9:00 PM PST');
  assert.equal(X.timeLabel('2026-12-13T02:30:00Z', 'America/New_York'), '9:30 PM EST');
  assert.equal(X.timeLabel('2026-07-04T03:00:00Z', 'America/Los_Angeles'), '8:00 PM PDT', 'daylight time');
  assert.equal(X.timeLabel('2026-12-13T05:00:00Z'), '9:00 PM PST', 'no zone stored: the platform default, like the date');
  assert.equal(X.timeLabel('2026-12-13T12:00:00Z', 'America/Los_Angeles'), '4:00 AM PST');
  assert.equal(X.timeLabel('', 'America/New_York'), ''); assert.equal(X.timeLabel('not a date', 'America/New_York'), ''); assert.equal(X.timeLabel('2026-12-13T05:00:00Z', 'Mars/Phobos'), '', 'a bad zone never throws');
  assert.notEqual(X.timeLabel('2026-12-13T00:00:00Z', 'America/Los_Angeles'), '', 'control: a real evening time is shown');
});
test('time(): appends " · 9:00 PM PST" to the date once, and does nothing without a start', () => {
  const dom = new JSDOM('<div id="ev-date">Sat, Dec 12, 2026</div>'); const d = dom.window.document;
  X.time({ startsAt: '2026-12-13T05:00:00Z', tz: 'America/Los_Angeles' }, d);
  assert.equal(d.getElementById('ev-date').textContent, 'Sat, Dec 12, 2026 · 9:00 PM PST');
  X.time({ startsAt: '2026-12-13T05:00:00Z', tz: 'America/Los_Angeles' }, d);
  assert.equal(d.getElementById('ev-date').textContent, 'Sat, Dec 12, 2026 · 9:00 PM PST', 'idempotent');
  const e = new JSDOM('<div id="ev-date">Sat, Dec 12, 2026</div>').window.document; X.time({}, e); assert.equal(e.getElementById('ev-date').textContent, 'Sat, Dec 12, 2026');
});
function tiersDom(rsvp = true) {
  const dom = new JSDOM('<div id="ev-rsvp">' + (rsvp ? '<button class="rsvp-tap">I\'m going</button>' : '') + '</div><div id="sec-tickets"><div id="ev-tixfoot"><span id="tf-sub">$0</span><span id="tf-tax">Service fee 5% + $0.50 per order</span><button id="tf-buy">Buy</button></div></div>');
  const d = dom.window.document; return { d, parts: { sec: d.getElementById('sec-tickets'), foot: d.getElementById('ev-tixfoot'), buy: d.getElementById('tf-buy'), anyPaid: false } };
}
test('tiers(): an all-free event with the one-tap button drops the empty ticket card (no fee, no Buy)', () => {
  const { d, parts } = tiersDom(); assert.equal(X.tiers({ reg: [] }, parts), 'hidden'); assert.equal(d.getElementById('sec-tickets').style.display, 'none');
});
test('tiers(): with registration questions the card stays, says RSVP, and hides the fee and the total', () => {
  const { d, parts } = tiersDom(); assert.equal(X.tiers({ reg: [{ label: 'Age' }] }, parts), 'rsvp');
  assert.equal(d.getElementById('tf-buy').textContent, 'RSVP'); assert.equal(d.getElementById('tf-tax').style.display, 'none'); assert.equal(d.getElementById('tf-sub').style.display, 'none'); assert.notEqual(d.getElementById('sec-tickets').style.display, 'none');
});
test('tiers(): a PAID event is untouched (fee and Buy stay); no one-tap button on the page: the card stays as the RSVP path; cancelled: not hidden', () => {
  const p = tiersDom(); p.parts.anyPaid = true; assert.equal(X.tiers({ reg: [] }, p.parts), 'paid');
  assert.equal(p.d.getElementById('tf-buy').textContent, 'Buy'); assert.notEqual(p.d.getElementById('tf-tax').style.display, 'none');
  const n = tiersDom(false); assert.equal(X.tiers({ reg: [] }, n.parts), 'rsvp'); assert.notEqual(n.d.getElementById('sec-tickets').style.display, 'none');
  const c = tiersDom(); assert.equal(X.tiers({ reg: [], cancelled: true }, c.parts), 'rsvp');
});
function heartSetup({ session = true, already = false, fail = false } = {}) {
  const dom = new JSDOM('<div id="wrap"><div id="ev-going"></div><div id="ev-rsvp"></div></div>', { url: 'https://keepitil.com/event?e=my-show' });
  const d = dom.window.document, calls = []; let saved = already;
  const q = (tbl) => ({
    select: () => ({ eq: () => ({ eq: () => ({ limit: () => Promise.resolve({ data: saved ? [{ event_slug: 'my-show' }] : [] }) }) }) }),
    insert: (row) => { calls.push(['insert', tbl, row]); if (fail) return Promise.resolve({ error: { message: 'x' } }); saved = true; return Promise.resolve({ error: null }); },
    delete: () => ({ eq: () => ({ eq: (c2, v2) => { calls.push(['delete', tbl, v2]); if (fail) return Promise.resolve({ error: { message: 'x' } }); saved = false; return Promise.resolve({ error: null }); } }) }),
  });
  const sb = { from: q, auth: { getSession: () => Promise.resolve({ data: { session: session ? { user: { id: 'u1', email: 'a@b.co' } } : null } }) } };
  const b = X.heart(sb, { slug: 'my-show', title: 'My Show' }, d);
  return { d, b, calls, dom };
}
test('heart(): one button next to "going"; signed in, a click saves a row for the member and the label flips; a second click removes it', async () => {
  const { d, b, calls } = heartSetup(); await tick(); assert.ok(b); assert.equal(d.querySelectorAll('#ev-save').length, 1); assert.equal(b.getAttribute('aria-pressed'), 'false'); assert.match(b.textContent, /Save/);
  b.click(); await tick(); assert.deepEqual(calls[0], ['insert', 'saved_events', { user_id: 'u1', event_slug: 'my-show', event_title: 'My Show' }]);
  assert.equal(b.getAttribute('aria-pressed'), 'true'); assert.match(b.textContent, /Saved/); assert.match(d.querySelector('.ev-save-note').textContent, /Saved to your profile/);
  b.click(); await tick(); assert.deepEqual(calls[1], ['delete', 'saved_events', 'my-show']); assert.equal(b.getAttribute('aria-pressed'), 'false');
});
test('heart(): an already-saved event shows saved on load; a failed write rolls the button back and says so (it never pretends)', async () => {
  const a = heartSetup({ already: true }); await tick(); assert.equal(a.b.getAttribute('aria-pressed'), 'true');
  const f = heartSetup({ fail: true }); await tick(); f.b.click(); await tick(); assert.equal(f.b.getAttribute('aria-pressed'), 'false'); assert.match(f.d.querySelector('.ev-save-note').textContent, /Couldn't save/);
});
test('heart(): signed out, the click goes to sign in with a way back and writes nothing; no second heart on a repeat call; no slug / no client: none', async () => {
  const { dom, b, calls, d } = heartSetup({ session: false }); await tick(); b.click(); await tick(); assert.equal(calls.length, 0);
  assert.equal(X.heart({ from() {}, auth: {} }, { slug: 'my-show' }, d), null, 'already there');
  assert.equal(X.heart(null, { slug: 'x' }, d), null); assert.equal(X.heart({ from() {} }, {}, d), null);
});
// one-tap RSVP identity
const NOW = new Date('2026-11-25T20:00:00Z'), EV = { slug: '80s-night-1', id: 4242, startsAt: '2026-11-28T05:00:00Z', title: 'Eighties' };
function rsvpSetup(user) {
  const dom = new JSDOM('<!doctype html><body><div id="ev-rsvp" style="display:none"></div></body>'); const host = dom.window.document.getElementById('ev-rsvp'); const rows = [];
  const sb = { from: (t) => ({ insert: (rec) => { rows.push(rec); return Promise.resolve({ error: null }); } }), auth: user === undefined ? undefined : { getSession: () => Promise.resolve({ data: { session: user ? { user } : null } }) } };
  const mem = {}; const store = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  R.mount(host, { ev: EV, sb, store, now: NOW }); return { host, rows, mem };
}
test('one-tap RSVP, signed in: the row carries the account email and a display name, and the confirmation says the host sees them', async () => {
  const s = rsvpSetup({ id: 'u1', email: 'Jane@Example.com', user_metadata: { full_name: 'Jane Doe' } });
  s.host.querySelector('.rsvp-tap').click(); await tick(20);
  assert.equal(s.rows.length, 1); assert.equal(s.rows[0].buyer_email, 'Jane@Example.com'); assert.equal(s.rows[0].buyer_name, 'Jane Doe'); assert.equal(s.rows[0].answers.source, 'one_tap'); assert.ok(s.rows[0].answers.device);
  assert.match(s.host.textContent, /The host sees your name and email\./);
});
test('one-tap RSVP, signed in with no profile name: the name is the part of the email before the @', async () => {
  const s = rsvpSetup({ id: 'u1', email: 'jane.doe@example.com' }); s.host.querySelector('.rsvp-tap').click(); await tick(20); assert.equal(s.rows[0].buyer_name, 'jane.doe');
});
test('one-tap RSVP, signed OUT (or no auth client): still a bare tap with no name and no email, and no "host sees your name and email" line (negative control; the optional RSVP-by-link form may say the host sees only what the guest adds)', async () => {
  for (const u of [null, undefined]) { const s = rsvpSetup(u); s.host.querySelector('.rsvp-tap').click(); await tick(20); assert.equal(s.rows.length, 1); assert.equal('buyer_email' in s.rows[0], false); assert.equal('buyer_name' in s.rows[0], false); assert.doesNotMatch(s.host.textContent, /host sees your name/i); }
});
test('signed in: the host-sees note is under the button BEFORE the tap; signed out it is never shown; nothing says verified', async () => {
  const a = rsvpSetup({ id: 'u1', email: 'jane@example.com' }); await tick(20);
  assert.ok(a.host.querySelector('.rsvp-tap')); assert.equal(a.host.querySelector('.rsvp-pre').textContent, 'The host sees your name and email.');
  assert.doesNotMatch(a.host.textContent, /verif/i);
  for (const u of [null, undefined]) { const s = rsvpSetup(u); await tick(20); assert.equal(s.host.querySelector('.rsvp-pre').textContent, ''); }
  a.host.querySelector('.rsvp-tap').click(); await tick(20); assert.equal(a.host.querySelectorAll('.rsvp-ok').length, 1, 'one line after the tap, not two');
});

/* ---- paid checkout (KilEventExtras.checkout): the buyer's own session token, never the public key ---- */
const ANON = 'anon.public.key';
function ckSetup(session, reply) {
  const calls = [];
  const sb = { auth: { getSession: async () => ({ data: { session } }) } };
  const f = async (url, init) => { calls.push({ url, init }); if (reply instanceof Error) throw reply; return { status: reply.status, json: async () => { if (reply.body === undefined) throw new Error('not json'); return reply.body; } }; };
  return { calls, run: (extra = {}) => X.checkout({ sb, url: 'https://proj.supabase.co', key: ANON, items: [{ tier_id: '7', quantity: 2 }], fetch: f, ...extra }) };
}
const CK_OK = { status: 200, body: { url: 'https://checkout.stripe.com/c/pay/cs_live_abc' } };
const CK_SESS = { access_token: 'user.jwt.token', user: { id: 'u1', email: 'a@b.co' } };

test("checkout(): sends the signed-in member's access token as the bearer, never the public key", async () => {
  const s = ckSetup(CK_SESS, CK_OK);
  assert.deepEqual(await s.run(), { url: 'https://checkout.stripe.com/c/pay/cs_live_abc' });
  assert.equal(s.calls.length, 1);
  const c = s.calls[0];
  assert.equal(c.url, 'https://proj.supabase.co/functions/v1/create-checkout');
  assert.equal(c.init.method, 'POST');
  assert.equal(c.init.headers.Authorization, 'Bearer user.jwt.token');
  assert.equal(c.init.headers.apikey, ANON);
  assert.notEqual(c.init.headers.Authorization, 'Bearer ' + ANON);
  assert.deepEqual(JSON.parse(c.init.body), { items: [{ tier_id: '7', quantity: 2 }], return_base: 'v31' });
});
test('checkout(): no session, an anonymous session, or a "session" that is only the public key: log in first, and nothing is sent', async () => {
  for (const sess of [null, undefined, {}, { access_token: '' }, { access_token: 'anon.jwt', user: { id: 'u9', is_anonymous: true } }, { access_token: ANON, user: { id: 'x' } }]) {
    const s = ckSetup(sess, CK_OK); assert.deepEqual(await s.run(), { needsAccount: true }); assert.equal(s.calls.length, 0);
  }
  const broken = X.checkout({ sb: { auth: { getSession: async () => { throw new Error('storage'); } } }, url: 'https://proj.supabase.co', key: ANON, items: [{ tier_id: '7', quantity: 1 }], fetch: async () => { throw new Error('must not be called'); } });
  assert.deepEqual(await broken, { error: '' }, 'a session read that throws is an error, not a login redirect, and still sends nothing');
});
test("checkout(): the function's answers: 401 or needs_account -> log in; a refusal passes its message; a 500 hides its text; 503 paused keeps its message", async () => {
  assert.deepEqual(await ckSetup(CK_SESS, { status: 401, body: { error: 'Create a free KEEPITIL account to buy tickets.', needs_account: true } }).run(), { needsAccount: true });
  assert.deepEqual(await ckSetup(CK_SESS, { status: 401, body: { message: 'Invalid JWT' } }).run(), { needsAccount: true });
  assert.deepEqual(await ckSetup(CK_SESS, { status: 400, body: { error: 'Only 2 left for “GA”.' } }).run(), { error: 'Only 2 left for “GA”.' });
  assert.deepEqual(await ckSetup(CK_SESS, { status: 503, body: { error: 'Ticket sales are temporarily paused.' } }).run(), { error: 'Ticket sales are temporarily paused.' });
  assert.deepEqual(await ckSetup(CK_SESS, { status: 500, body: { error: "Error: No such destination: 'acct_123'" } }).run(), { error: '' });
  assert.deepEqual(await ckSetup(CK_SESS, { status: 502 }).run(), { error: '' }, 'a body that is not JSON');
  assert.deepEqual(await ckSetup(CK_SESS, new Error('offline')).run(), { error: '' }, 'a network failure never rejects');
  assert.equal((await ckSetup(CK_SESS, { status: 400, body: { error: 'x'.repeat(500) } }).run()).error.length, 200);
});
test("checkout(): only Stripe's own https checkout host is accepted as the place to send the buyer", async () => {
  for (const bad of ['http://checkout.stripe.com/c/pay/x', 'https://checkout.stripe.com.evil.example/c', 'https://evil.example/?checkout.stripe.com', 'https://evilstripe.com/c', 'javascript:alert(1)', '//checkout.stripe.com/x', '', 42, null]) {
    const r = await ckSetup(CK_SESS, { status: 200, body: { url: bad } }).run(); assert.equal('url' in r, false, String(bad));
  }
  assert.deepEqual(await ckSetup(CK_SESS, { status: 200, body: { url: 'https://checkout.stripe.com/c/pay/cs_test_1' } }).run(), { url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
});
test('checkout(): nothing to buy, or no client: no call', async () => {
  const s = ckSetup(CK_SESS, CK_OK);
  assert.deepEqual(await s.run({ items: [] }), { error: '' }); assert.deepEqual(await s.run({ sb: null }), { error: '' }); assert.deepEqual(await s.run({ key: '' }), { error: '' }); assert.equal(s.calls.length, 0);
});
test('event-page.js starts checkout through KilEventExtras.checkout and no longer sends the public key as the bearer', () => {
  const src = require('node:fs').readFileSync(new URL('./event-page.js', import.meta.url), 'utf8');
  const anonBearer = (s) => /create-checkout'[^;]{0,200}'Authorization'\s*:\s*'Bearer '\s*\+\s*KEY/.test(s);
  assert.equal(anonBearer(src), false);
  assert.match(src, /KilEventExtras\.checkout\(\{sb:sb,url:URL,key:KEY,items:paid\}\)/);
  assert.doesNotMatch(src, /fetch\(URL\+'\/functions\/v1\/create-checkout'/);
  // negative control: the line that shipped before this change trips the same probe
  assert.equal(anonBearer("fetch(URL+'/functions/v1/create-checkout',{method:'POST',headers:{'Content-Type':'application/json','apikey':KEY,'Authorization':'Bearer '+KEY},body:JSON.stringify({items:paid})})"), true);
});
