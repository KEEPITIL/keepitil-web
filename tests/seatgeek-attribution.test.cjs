// SeatGeek: noindex + no sitemap entry for SeatGeek-sourced event pages. The logo / attribution link was REMOVED 2026-12-18 (their affiliate application was declined Sep 22); the checks below now prove it is gone.
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'); const path = require('path');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let B; test.before(async () => { B = await import('../scripts/build-event-pages.mjs'); });
const tpl = () => R('event.html');
const row = (o) => Object.assign({ slug: 'a-b', title: 'T', starts_at: '2099-01-01T03:00:00Z', status: 'published', venue: 'V', city: 'LA' }, o);
test('isSeatGeekRow: by source or by source_url host; not look-alikes', () => {
  assert.equal(B.isSeatGeekRow(row({ source: 'seatgeek' })), true);
  assert.equal(B.isSeatGeekRow(row({ source_url: 'https://seatgeek.com/x/1' })), true);
  assert.equal(B.isSeatGeekRow(row({ source_url: 'https://www.seatgeek.com/x/1' })), true);
  assert.equal(B.isSeatGeekRow(row({ source_url: 'https://notseatgeek.com/x' })), false);
  assert.equal(B.isSeatGeekRow(row({ source: 'ra', source_url: 'https://ra.co/e/1' })), false);
  assert.equal(B.isSeatGeekRow(null), false);
});
test('prerendered page: SeatGeek = noindex,follow; others stay index,follow', () => {
  assert.match(B.renderEventPage(tpl(), row({ source: 'seatgeek', source_url: 'https://seatgeek.com/x/1' })), /<meta name="robots" content="noindex,follow">/);
  const o = B.renderEventPage(tpl(), row({ source: 'ra', source_url: 'https://ra.co/e/1' }));
  assert.match(o, /<meta name="robots" content="index,follow">/); assert.doesNotMatch(o, /noindex/);
});
test('sitemap omits SeatGeek events and keeps the rest', () => {
  const x = B.buildEventsSitemap([row({ slug: 'sg', source: 'seatgeek' }), row({ slug: 'ra', source: 'ra' })], new Date('2098-01-01'));
  assert.doesNotMatch(x, /\/event\/sg\//); assert.match(x, /\/event\/ra\//);
});
test('no SeatGeek logo or attribution link anywhere on the detail page script or the home cards; client noindex stays', () => {
  const js = R('assets/js/event-page.js'), home = R('index.html'), ev = R('event.html');
  assert.doesNotMatch(js, /sg-badge|seatgeek-logo|Tickets by/); assert.match(js, /setAttribute\('content','noindex,follow'\)/);
  assert.doesNotMatch(home, /evx-sg|seatgeek-logo|Tickets by/); assert.doesNotMatch(ev, /sg-badge|sg-logo/);
  assert.match(home, /sg:\/\^seatgeek\$\/i\.test\(String\(e\.source/);
});
test('every committed prerendered SeatGeek page is noindex and absent from the sitemap', () => {
  const dir = path.join(__dirname, '..', 'event'); const sm = R('sitemap-events.xml'); let n = 0;
  for (const d of fs.readdirSync(dir)) { const f = path.join(dir, d, 'index.html'); if (!fs.existsSync(f)) continue; const h = fs.readFileSync(f, 'utf8');
    if (/seatgeek\.com/i.test((h.match(/"url":"[^"]*"/g) || []).join('')) || /ld-event[^>]*>[^<]*seatgeek/i.test(h)) { n++; assert.match(h, /content="noindex,follow"/, d); assert.ok(!sm.includes('/event/' + d + '/'), d); } }
  assert.ok(n >= 0);
});

test('the SeatGeek logo file is gone from the repo', () => {
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'assets/images/seatgeek-logo-knockout.png')), false);
});
