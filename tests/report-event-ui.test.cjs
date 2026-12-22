'use strict';
// Report an event (finish plan 2026-12-05, attendee side: "report-event button"). kil-report-event.js mounts under Share on the event page.
// Signed in + SQL applied: the report goes to kil_report_event (DRAFT SQL 20261205200000). Signed out, before the SQL, or on a network error:
// the form ends in an email to info@keepitil.com with everything filled in. /event-reports is the KEEPITIL team queue.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const R = require(path.join(ROOT, 'assets', 'js', 'kil-report-event.js'));
const EVENT = fs.readFileSync(path.join(ROOT, 'event.html'), 'utf8');
const PAGE = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'event-page.js'), 'utf8');
const TEAM = fs.readFileSync(path.join(ROOT, 'event-reports.html'), 'utf8');
const EV = { slug: 'show', title: 'Show <b>night</b>' };
const MISSING = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.kil_report_event' } };
function sb({ session = { user: { id: 'u' } }, answer = { data: { ok: true }, error: null } } = {}) {
  return { calls: [], auth: { getSession: () => Promise.resolve({ data: { session } }) },
    rpc(n, a) { this.calls.push([n, a]); return typeof answer === 'function' ? answer(n, a) : Promise.resolve(answer); } };
}
function page(client) {
  const { document } = new JSDOM('<section id="sec-share"><div class="ev-share" id="ev-share"></div></section>').window;
  const wrap = R.mount(document.getElementById('sec-share'), { ev: EV, sb: client });
  return { document, wrap, btn: wrap.querySelector('.ev-report-btn'), form: wrap.querySelector('form') };
}
async function submit(p, reason, detail) {
  if (reason) p.form.querySelector(`input[value="${reason}"]`).checked = true;
  if (detail != null) p.form.querySelector('textarea').value = detail;
  const ev = new p.document.defaultView.Event('submit', { cancelable: true });
  p.form.dispatchEvent(ev);
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  return p.form.querySelector('.ev-report-msg');
}

test('the button opens and closes a labelled form with the five reasons; it mounts once', () => {
  const p = page(sb());
  assert.equal(p.btn.textContent, '⚑ Report this event');
  assert.equal(p.form.hidden, true); assert.equal(p.btn.getAttribute('aria-expanded'), 'false');
  assert.equal(p.btn.getAttribute('aria-controls'), p.form.id);
  p.btn.click(); assert.equal(p.form.hidden, false); assert.equal(p.btn.getAttribute('aria-expanded'), 'true');
  assert.deepEqual([...p.form.querySelectorAll('.ev-report-reason')].map((l) => l.textContent.trim()),
    ['Fake event or scam', 'Wrong date, place or price', 'Hateful, violent or offensive', 'Illegal or prohibited', 'Something else']);
  assert.equal(p.form.querySelector('legend').textContent, 'What is wrong with this event?');
  assert.equal(p.form.querySelector('textarea').maxLength, 1000);
  assert.equal(p.form.querySelector('.ev-report-msg').getAttribute('role'), 'status');
  p.form.querySelector('.ev-report-cancel').click(); assert.equal(p.form.hidden, true);
  assert.equal(R.mount(p.document.getElementById('sec-share'), { ev: EV, sb: sb() }), null, 'no second button');
  assert.equal(R.mount(p.document.getElementById('sec-share'), { ev: {}, sb: sb() }), null, 'no slug, no button');
});

test('signed in + SQL applied: the report is sent to kil_report_event and the form thanks the member', async () => {
  const c = sb();
  const p = page(c); p.btn.click();
  const msg = await submit(p, 'wrong_details', '  Venue moved  ');
  assert.deepEqual(c.calls, [['kil_report_event', { p_slug: 'show', p_reason: 'wrong_details', p_detail: 'Venue moved' }]]);
  assert.equal(msg.textContent, 'Thanks. KEEPITIL will review this event.');
  assert.equal(p.form.querySelector('.ev-report-send').hidden, true);
});

test('the server refusal sentence is shown as text (rate limit); a missing reason or an empty "Something else" never calls the server', async () => {
  const c = sb({ answer: { data: { error: 'report_limit', message: 'You can send up to 10 reports a day. <b>x</b>' }, error: null } });
  const p = page(c); p.btn.click();
  assert.equal((await submit(p)).textContent, 'Choose a reason.');
  assert.equal((await submit(p, 'other', '   ')).textContent, 'Tell us what is wrong.');
  assert.equal(c.calls.length, 0);
  const msg = await submit(p, 'offensive');
  assert.equal(msg.textContent, 'You can send up to 10 reports a day. <b>x</b>');
  assert.equal(msg.querySelector('b'), null);
});

test('before the SQL, signed out, or on a network error: the form ends in a filled-in email to info@keepitil.com', async () => {
  for (const c of [sb({ answer: MISSING }), sb({ session: null }), sb({ answer: () => Promise.reject(new Error('net')) }),
    sb({ answer: { data: { error: 'not_authenticated', message: 'Log in' }, error: null } })]) {
    const p = page(c); p.btn.click();
    const msg = await submit(p, 'fake_or_scam', 'Same flyer as last year');
    const a = msg.querySelector('a.ev-report-mail');
    assert.ok(a, 'email link shown');
    assert.equal(a.textContent, 'Email info@keepitil.com');
    const u = new URL(a.href);
    assert.equal(u.protocol, 'mailto:'); assert.equal(u.pathname, 'info@keepitil.com');
    assert.equal(u.searchParams.get('subject'), 'Report event: Show <b>night</b>');
    assert.equal(u.searchParams.get('body'), 'Event: Show <b>night</b>\nhttps://keepitil.com/event?e=show\n\nReason: Fake event or scam\n\nSame flyer as last year');
  }
  assert.equal(sb({ session: null }).calls.length, 0);
});

test('team page: non-admins see "team only"; before the SQL it says reports go to email; admins list and close reports', async () => {
  const { document } = new JSDOM('<div id="q"></div>').window;
  const box = document.getElementById('q');
  const no = sb({ answer: { data: false, error: null } });
  assert.equal(await R.mountQueue(box, no, document), 'not_admin');
  assert.match(box.textContent, /KEEPITIL team only/);
  const pre = sb({ answer: (n) => Promise.resolve(n === 'is_admin' ? { data: true, error: null } : MISSING) });
  assert.equal(await R.mountQueue(box, pre, document), 'not_ready');
  assert.match(box.textContent, /not switched on yet .*Reports arrive at info@keepitil\.com/);
  const rows = [{ id: 7, slug: 'show', title: '<i>Show</i>', host: 'host', event_status: 'published', reason: 'offensive', detail: 'Bad\nwords', status: 'open', reporter: 'amy', reports_for_event: 2 }];
  const handled = [];
  const adm = sb({ answer: (n, a) => {
    if (n === 'is_admin') return Promise.resolve({ data: true, error: null });
    if (n === 'kil_admin_event_reports') return Promise.resolve({ data: a.p_status === 'open' ? rows : [], error: null });
    handled.push(a); return Promise.resolve({ data: { ok: true }, error: null });
  } });
  assert.equal(await R.mountQueue(box, adm, document), 1);
  const row = box.querySelector('.er-row');
  assert.equal(row.querySelector('.er-title').textContent, '<i>Show</i>');
  assert.equal(row.querySelector('.er-title').getAttribute('rel'), 'noopener noreferrer');
  assert.equal(row.querySelector('i'), null);
  assert.equal(row.querySelector('.er-meta').textContent, 'Hateful, violent or offensive · by @amy · host @host · event published');
  assert.equal(row.querySelector('.er-count').textContent, '2 open for this event');
  row.querySelector('.er-dismissed').click();
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(handled, [{ p_id: 7, p_status: 'dismissed' }]);
});

test('wiring: event.html loads kil-report-event.js before event-page.js; event-page mounts it under Share; the team page is noindex and unlinked', () => {
  const a = EVENT.search(/<script src="\/assets\/js\/kil-report-event\.js\?v=h[0-9a-f]{8}"><\/script>/), b = EVENT.indexOf('/assets/js/event-page.js');
  assert.ok(a > 0 && a < b);
  assert.match(PAGE, /try\{ if\(window\.KilReportEvent\) KilReportEvent\.mount\(document\.getElementById\('sec-share'\),\{ev:ev,sb:sb\}\); \}catch\(_rp\)\{\}/);
  assert.match(EVENT, /\.ev-report-btn\{/);
  assert.match(TEAM, /<meta name="robots" content="noindex,nofollow"\/>/);
  assert.match(TEAM, /KilReportEvent\.mountQueue\(box, supa, document, 'open'\)/);
  for (const f of ['index.html', 'event.html', 'dashboard.html', 'profile.html']) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /href="\/event-reports/, f + ' does not link the team page');
  }
});

test('NEGATIVE CONTROL: building the mailto by hand without encoding would break the address line on a title with "&" or "?"', () => {
  const ev = { slug: 's', title: 'Rock & Roll? Yes' };
  const naive = 'mailto:info@keepitil.com?subject=Report event: ' + ev.title;
  assert.notEqual(new URL(naive).searchParams.get('subject'), 'Report event: Rock & Roll? Yes');
  assert.equal(new URL(R.mailto(ev, 'other', 'x')).searchParams.get('subject'), 'Report event: Rock & Roll? Yes');
});
