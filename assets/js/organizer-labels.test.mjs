// Fixture-walk defects 5 and 6 and sweep D16 (get-featured tap targets). Run: node --test assets/js/organizer-labels.test.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const here = dirname(fileURLToPath(import.meta.url));
const tick = () => new Promise((r) => setTimeout(r, 20));

/* ── defect 5: a refused Publish keeps the button and says what to fix, beside it ── */
const O = require('./kil-organizer.js');
const EV = { id: 2, slug: 'dr', title: 'Draft', starts_at: '2099-01-01T00:00:00Z', status: 'draft', source: 'organizer', rsvp_count: 0, paid_tickets: 0 };
async function publishWith(answer) {
  const dom = new JSDOM('<!doctype html><div id="tab-events"><div id="org-view"></div></div>'); const host = dom.window.document.getElementById('org-view');
  const s = { auth: { getSession: () => Promise.resolve({ data: { session: {} } }) }, rpc(n) {
    if (n === 'is_admin') return Promise.resolve({ data: false });
    if (n === 'kil_publish_draft') return typeof answer === 'function' ? answer() : Promise.resolve(answer);
    return Promise.resolve({ data: { events: [EV] } }); } };
  await O.mount(host, s); const b = host.querySelector('.org-publish'); b.click(); await tick();
  return { b, msg: host.querySelector('.org-publish-msg'), fix: host.querySelector('.org-publish-fix') };
}
test('payouts_required: button stays "Publish"; the sentence shows beside it with a Set up payouts link', async () => {
  const { b, msg, fix } = await publishWith({ data: { error: 'payouts_required', message: 'Set up payouts before you sell paid tickets. Free tickets need no setup.' } });
  assert.equal(b.textContent, 'Publish'); assert.equal(b.disabled, false);
  assert.equal(msg.getAttribute('role'), 'alert'); assert.match(msg.textContent, /^Set up payouts before you sell paid tickets\./);
  assert.equal(fix.textContent, 'Set up payouts'); assert.equal(fix.getAttribute('href'), '/create-event');
});
for (const code of ['bad_price', 'bad_quantity', 'too_many_tiers']) {
  test(`${code}: the link goes to this event's ticket editor`, async () => {
    const { b, fix } = await publishWith({ data: { error: code, message: 'Check the ticket tiers and try again.' } });
    assert.equal(b.textContent, 'Publish'); assert.equal(fix.textContent, 'Edit tickets'); assert.equal(fix.getAttribute('href'), '/create-event?e=dr');
  });
}
test('a network failure: a plain connection message, no fix link; a second refusal reuses the same message box', async () => {
  const { b, msg, fix } = await publishWith(() => Promise.reject(new TypeError('Failed to fetch')));
  assert.equal(b.textContent, 'Publish'); assert.equal(msg.textContent.trim(), 'Could not publish. Check your connection and try again.'); assert.equal(fix, null);
  b.click(); await tick(); assert.equal(b.ownerDocument.querySelectorAll('.org-publish-msg').length, 1);
});
test('an unknown refusal shows the server sentence without a link', async () => {
  const { msg, fix } = await publishWith({ data: { error: 'publish_limit', message: 'You can publish up to 10 events per day.' } });
  assert.equal(msg.textContent.trim(), 'You can publish up to 10 events per day.'); assert.equal(fix, null);
});

/* ── defect 6: tier times in the EVENT's zone, with the zone named ── */
const src = readFileSync(join(here, 'event-page.js'), 'utf8');
const line = src.split('\n').find((l) => /function fmtDT\(/.test(l));
const fmtDT = new Function('MON', line.trim().replace(/\/\*[\s\S]*\*\/\s*$/, '') + '; return fmtDT;')(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']);
const OPEN = Date.parse('2026-12-06T18:00:00Z');   // Dec 6, 10:00 AM Pacific = 1:00 PM New York
test('fmtDT formats in the given zone and names it, whatever the device zone is', () => {
  assert.equal(fmtDT(OPEN, 'America/Los_Angeles'), 'Dec 6, 10 AM PST');
  assert.equal(fmtDT(OPEN, 'America/New_York'), 'Dec 6, 1 PM EST');
  assert.equal(fmtDT(OPEN + 30 * 60000, 'America/Los_Angeles'), 'Dec 6, 10:30 AM PST');
  assert.equal(fmtDT(OPEN), 'Dec 6, 10 AM PST', 'no zone: the venue default (Los Angeles)');
  assert.equal(fmtDT(0), '');
});
test('both tier time labels pass the event zone', () => {
  assert.match(src, /status='Starts '\+fmtDT\(ss,ev\.tz\)/);
  assert.match(src, /Sales end '\+esc\(fmtDT\(se,ev\.tz\)\)/);
});
test('NEGATIVE CONTROL: the old fmtDT names no zone', () => {
  const old = new Function('MON', "function fmtDT(ms){ if(!ms) return ''; var d=new Date(ms); var h=d.getHours(), m=d.getMinutes(), ap=h>=12?'PM':'AM'; h=h%12||12; return MON[d.getMonth()]+' '+d.getDate()+', '+h+(m?(':'+String(m).padStart(2,'0')):'')+' '+ap; } return fmtDT;")(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']);
  assert.doesNotMatch(old(OPEN), /P[SD]T|E[SD]T/);
});

/* ── D16: get-featured checkboxes at least 24px ── */
const gf = readFileSync(join(here, 'kil-get-featured-v3.js'), 'utf8');
const px = (sel) => { const m = gf.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{[^}]*width:(\\d+)px;height:(\\d+)px')); return m ? [+m[1], +m[2]] : null; };
test('get-featured: consent and picker checkboxes are 24x24 or larger', () => {
  for (const sel of ['#get-featured .gf-check input', '#get-featured .gf-dd-opt input']) { const s = px(sel); assert.ok(s, sel + ' has a size'); assert.ok(s[0] >= 24 && s[1] >= 24, sel + ' ' + s); }
});
