// SeatGeek API terms compliance: attribution link on cards + detail page, noindex + no sitemap entry for SeatGeek-sourced event pages.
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
test('detail page script adds the SeatGeek link + client noindex; home card carries the attribution link', () => {
  const js = R('assets/js/event-page.js');
  assert.match(js, /class="sg-badge" href="https:\/\/seatgeek\.com"/); assert.match(js, /src="\/assets\/images\/seatgeek-logo-knockout\.png" alt="SeatGeek"/); assert.match(js, /setAttribute\('content','noindex,follow'\)/);
  const home = R('index.html');
  assert.match(home, /e\.sg\?'<a class="evx-sg" href="https:\/\/seatgeek\.com"/); assert.match(home, /evx-sg[^\n]*seatgeek-logo-knockout\.png" alt="SeatGeek"/);
  assert.match(home, /sg:\/\^seatgeek\$\/i\.test\(String\(e\.source/);
});
test('every committed prerendered SeatGeek page is noindex and absent from the sitemap', () => {
  const dir = path.join(__dirname, '..', 'event'); const sm = R('sitemap-events.xml'); let n = 0;
  for (const d of fs.readdirSync(dir)) { const f = path.join(dir, d, 'index.html'); if (!fs.existsSync(f)) continue; const h = fs.readFileSync(f, 'utf8');
    if (/seatgeek\.com/i.test((h.match(/"url":"[^"]*"/g) || []).join('')) || /ld-event[^>]*>[^<]*seatgeek/i.test(h)) { n++; assert.match(h, /content="noindex,follow"/, d); assert.ok(!sm.includes('/event/' + d + '/'), d); } }
  assert.ok(n >= 0);
});

test('the logo is SeatGeek\'s official Knockout PNG, byte for byte (seatgeek.com/press SeatGeek_Logos.zip), not recoloured or resized', () => {
  const b = fs.readFileSync(path.join(__dirname, '..', 'assets/images/seatgeek-logo-knockout.png'));
  assert.equal(require('crypto').createHash('sha256').update(b).digest('hex'), '052383dc848dd07e82f3245d5bbcdb2ac7e24e74952d2eaa1a7ad02e4f1400b8');
  assert.equal(b.readUInt32BE(16), 1352); assert.equal(b.readUInt32BE(20), 960);   // the file as shipped, scaled only by CSS height
});
