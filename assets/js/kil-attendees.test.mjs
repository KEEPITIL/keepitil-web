// Attendee list + CSV (assets/js/kil-creator.js): who and when, in the event's own zone. Run: node --test assets/js/kil-attendees.test.mjs
import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const C = require('./kil-creator.js');
const tick = () => new Promise((r) => setTimeout(r, 0));
const ROWS = [
  { name: 'Jane Doe', email: 'jane@example.com', tier: 'RSVP', quantity: 1, checked_in: false, at: '2026-12-13T05:04:00Z' },
  { name: '', email: '', tier: 'RSVP', quantity: 1, checked_in: false, at: '2026-12-13T06:00:00Z' },
  { name: '', email: 'only@mail.co', tier: 'GA', quantity: 2, checked_in: true, at: '2026-07-04T03:30:00Z' },
];
test('atLabel: the time in the EVENT zone with its abbreviation, never raw UTC', () => {
  assert.equal(C.atLabel('2026-12-13T05:04:00Z', 'America/Los_Angeles'), 'Dec 12, 2026, 9:04 PM PST');
  assert.equal(C.atLabel('2026-12-13T05:04:00Z', 'America/New_York'), 'Dec 13, 2026, 12:04 AM EST');
  assert.equal(C.atLabel('2026-07-04T03:30:00Z', 'America/Los_Angeles'), 'Jul 3, 2026, 8:30 PM PDT');
  assert.equal(C.atLabel('', 'America/New_York'), ''); assert.equal(C.atLabel('garbage', 'America/New_York'), '');
  assert.doesNotMatch(C.atLabel('2026-12-13T05:04:00Z', 'America/Los_Angeles'), /T05:04|Z$/, 'control: not the raw timestamp');
});
test('toCsv with a zone: name, email and the zone time; a bare anonymous RSVP is labelled instead of blank; without a zone the old raw value is kept', () => {
  const csv = C.toCsv(ROWS, 'America/Los_Angeles').split('\n');
  assert.equal(csv[0], 'name,email,tier,quantity,checked_in,at');
  assert.equal(csv[1], 'Jane Doe,jane@example.com,RSVP,1,no,"Dec 12, 2026, 9:04 PM PST"');
  assert.match(csv[2], /^"Guest \(RSVP, not signed in\)",,RSVP,1,no,/);
  assert.match(csv[3], /^,only@mail\.co,GA,2,yes,"Jul 3, 2026, 8:30 PM PDT"$/, 'an email without a name stays a blank name (the email says who)');
  assert.match(C.toCsv(ROWS)[0] + C.toCsv(ROWS).split('\n')[1], /2026-12-13T05:04:00Z/, 'no zone given: unchanged');
});
test('the on-screen list uses the event zone and the guest label', async () => {
  const doc = new JSDOM('<div id="h"></div>').window.document;
  const n = C.render(doc, [{ event_id: 1, slug: 'my-show', title: 'My Show', tz: 'America/New_York' }], { loadCustomers: () => Promise.resolve(ROWS) }); await tick();
  const rows = [...n.querySelectorAll('.cr-att-row')].map((r) => r.textContent);
  assert.equal(rows[0], 'Jane Doe · jane@example.com · RSVP · 1 · Not checked in · Dec 13, 2026, 12:04 AM EST');
  assert.match(rows[1], /^Guest \(RSVP, not signed in\) · — · RSVP · 1 · Not checked in · Dec 13, 2026, 1:00 AM EST$/);
});
test('the export button writes the same zone times', async () => {
  const doc = new JSDOM('<div></div>').window.document; let out = null;
  const n = C.render(doc, [{ event_id: 1, slug: 'my-show', title: 'My Show', tz: 'America/Los_Angeles' }], { loadCustomers: () => Promise.resolve(ROWS), exportCsv: (slug, text) => { out = [slug, text]; } }); await tick();
  n.querySelector('.cr-people .cr-btn').click(); assert.equal(out[0], 'my-show'); assert.match(out[1], /"Dec 12, 2026, 9:04 PM PST"/);
});
test('CSV neutralises spreadsheet formulas: a cell starting with = + - @, a tab or a CR gets a leading single quote (name AND email columns)', () => {
  const evil = ['=HYPERLINK("http://evil.example","click")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd', '\rcmd'];
  for (const v of evil) { const c = C.csvCell(v); assert.ok(c.replace(/^"/, '').startsWith("'"), JSON.stringify(v) + ' -> ' + c); }
  const csv = C.toCsv([{ name: '=HYPERLINK("http://evil.example","click")', email: '+a@b.co', tier: 'RSVP', quantity: 1, checked_in: false, at: '2026-12-13T05:04:00Z' }], 'America/Los_Angeles');
  assert.match(csv, /\n"'=HYPERLINK\(""http:\/\/evil\.example"",""click""\)",'\+a@b\.co,RSVP/);
  assert.equal(C.csvCell('plain'), 'plain'); assert.equal(C.csvCell('a-b'), 'a-b', 'control: only a LEADING trigger is quoted');
  assert.equal(C.csvCell('=1').startsWith('='), false, 'control: the unprotected value would start with =');
});
