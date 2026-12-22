// My events polish (fixture walk 2026-12-03 defects 7-12): past badge, dead links, tab + share styles, sub-nav highlight,
// public link only for live events, and the three event lists refreshing together. Run: node --test assets/js/my-events-polish.test.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const O = require('./kil-organizer.js');
const C = require('./kil-creator.js');
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const dash = readFileSync(join(root, 'dashboard.html'), 'utf8');
const NOW = Date.parse('2026-12-05T12:00:00Z');
const EV = (o) => Object.assign({ id: 7, slug: 'big-night', title: 'Big Night', starts_at: '2026-12-10T05:00:00Z', status: 'published', city: 'Long Beach', venue: 'The Room', source: 'organizer', rsvp_count: 3, paid_tickets: 0 }, o);
const doc = () => new JSDOM('<!doctype html><div id="org-view"></div>').window.document;
const badge = (n, id) => n.querySelector('.org-ev[data-event="' + id + '"] .ev-badge');

test('defect 11: a published event that already ended is badged Past (and offers no Share); an upcoming one stays Live with Share', () => {
  const n = O.render(doc(), { events: [EV({ id: 1, starts_at: '2026-11-15T03:00:00Z' }), EV({ id: 2 }), EV({ id: 3, status: 'sold_out', starts_at: '2026-11-01T03:00:00Z' })] }, { now: NOW });
  assert.equal(badge(n, 1).textContent, 'Past'); assert.match(badge(n, 1).className, /\bpast\b/);
  assert.equal(n.querySelector('.org-ev[data-event="1"] .org-share'), null, 'no share panel for an event that is over');
  assert.ok(n.querySelector('.org-ev[data-event="1"] .org-guests'), 'the guest list stays reachable after the event');
  assert.equal(badge(n, 2).textContent, 'Live', 'NEGATIVE CONTROL: an upcoming published event is still Live');
  assert.ok(n.querySelector('.org-ev[data-event="2"] .org-share'));
  assert.equal(badge(n, 3).textContent, 'Past', 'a sold-out event that ended is Past too');
});

test('defect 11 NEGATIVE CONTROL: cancelled and draft keep their own badge in any bucket', () => {
  const n = O.render(doc(), { events: [EV({ id: 4, status: 'cancelled', starts_at: '2026-11-01T03:00:00Z' }), EV({ id: 5, status: 'draft', starts_at: '2026-11-01T03:00:00Z' })] }, { now: NOW });
  assert.equal(badge(n, 4).textContent, 'Cancelled'); assert.equal(badge(n, 5).textContent, 'Draft');
});

test('defect 10: a successful Publish in My events tells the page (kil:events-changed); a refused one does not', async () => {
  for (const ok of [true, false]) {
    const d = doc(), host = d.getElementById('org-view'); let heard = 0;
    d.defaultView.addEventListener('kil:events-changed', () => { heard++; });
    const s = { auth: { getSession: () => Promise.resolve({ data: { session: {} } }) }, rpc(n) {
      if (n === 'is_admin') return Promise.resolve({ data: false });
      if (n === 'kil_publish_draft') return Promise.resolve({ data: ok ? { status: 'published' } : { error: 'payouts_required', message: 'Set up payouts first.' } });
      return Promise.resolve({ data: { events: [EV({ id: 2, slug: 'dr', status: 'draft', starts_at: '2099-01-01T00:00:00Z' })] } }); } };
    await O.mount(host, s); host.querySelector('.org-publish').click(); await new Promise((r) => setTimeout(r, 20));
    assert.equal(heard, ok ? 1 : 0, ok ? 'published -> one change event' : 'refused -> nothing changed, nothing announced');
  }
});

test('defect 12: the Promote card offers a public link only for a live event; a draft says to publish first', () => {
  const d = new JSDOM('<!doctype html><div></div>').window.document;
  const n = C.render(d, [{ event_id: 1, slug: 'live-one', title: 'Live', status: 'published' }, { event_id: 2, slug: 'draft-one', title: 'Draft', status: 'draft' }, { event_id: 3, slug: 'held', title: 'Held', status: 'review' }, { event_id: 4, slug: 'old-rpc', title: 'Old' }]);
  const card = (id) => n.querySelector('.cr-card[data-event="' + id + '"]');
  assert.ok(card(1).querySelector('.cr-link'), 'live event keeps its public link');
  assert.equal(card(2).querySelector('.cr-link'), null); assert.match(card(2).querySelector('.cr-note').textContent, /^Publish this draft to get its public link/);
  assert.equal(card(3).querySelector('.cr-link'), null); assert.match(card(3).querySelector('.cr-note').textContent, /not public/);
  assert.ok(card(4).querySelector('.cr-link'), 'NEGATIVE CONTROL: an older answer without a status keeps today\'s behaviour');
});

function cardFn() {
  const start = dash.indexOf('function card(d){'); assert.ok(start > 0);
  let depth = 0; for (let i = dash.indexOf('{', start); i < dash.length; i++) { if (dash[i] === '{') depth++; else if (dash[i] === '}' && --depth === 0) {
    const box = { encodeURIComponent, JSON, esc: (s) => String(s == null ? '' : s), money: (c) => '$' + (c || 0), fmtDate: () => 'Sat' };
    vm.createContext(box); vm.runInContext('var CARD_STATUS={published:"Live",draft:"Draft",sold_out:"Sold out"};' + dash.slice(start, i + 1), box); return box.card; } }
}
test('defect 9: stats cards link to the real door scanner and the Promote list, only for a live event; nothing points back at /dashboard', () => {
  const card = cardFn();
  const live = card({ status: 'published', slug: 'big-night', title: 'B', event_id: 7 });
  assert.match(live, /<a class="scan" href="\/door\.html">Door scanner<\/a>/); assert.match(live, /<a href="#creator-tools">Promote<\/a>/);
  const draft = card({ status: 'draft', slug: 'dr', title: 'D', event_id: 8 });
  assert.doesNotMatch(draft, /Door scanner|Promote/, 'a draft has no door or promote');
  for (const h of [live, draft]) assert.doesNotMatch(h, /href="\/dashboard[?"]/, 'NEGATIVE CONTROL target: the old dead links');
});

test('defect 8: the sub-nav highlights the panel that is showing on load (Events), not always the first button', () => {
  assert.match(dash, /<div class="panel on" id="tab-events">/);
  assert.match(dash, /var shownP=document\.querySelector\('\.panel\.on'\), shown=shownP\?shownP\.id\.replace\('tab-',''\):tabs\[0\]\[0\];/);
  assert.match(dash, /\(t\[0\]===shown\?' class="on"':''\)/);
  assert.doesNotMatch(dash, /\(i===0\?' class="on"':''\)/, 'the first-button rule is gone');
});

test('defect 7: My events tabs and the share panel have real styles (selected state, 40px targets, full-width link), with no gradient or shadow', () => {
  const css = (dash.match(/\.org-tabs\{[^<]*\.org-share-qr img\{[^}]*\}/) || [''])[0];
  assert.ok(css.length > 200, 'the rule block exists');
  for (const r of [/\.org-tab\{[^}]*min-height:40px/, /\.org-tab\.on\{[^}]*background:var\(--brand/, /\.org-tab:focus-visible\{/, /\.org-share-url\{[^}]*flex:1 1 220px[^}]*min-width:0/, /\.org-share-copy\{[^}]*min-height:40px/]) assert.match(css, r);
  assert.doesNotMatch(css, /gradient|box-shadow/);
});

test('defect 10: the page reloads the stats cards and the Promote list on kil:events-changed, and a card Duplicate refreshes all three', () => {
  assert.match(dash, /window\.addEventListener\('kil:events-changed', function\(\)\{ eventsChanged\(false\); \}\);/);
  assert.match(dash, /function eventsChanged\(fromCards\)\{\s*load\(\);\s*try\{ if\(window\.KilCreator && supa\) KilCreator\.mount\(\$\('creator-tools'\), supa\); \}catch\(e\)\{\}\s*try\{ if\(fromCards && window\.KilOrganizer && supa\) KilOrganizer\.mount\(\$\('org-view'\), supa\); \}catch\(e\)\{\}/);
  assert.match(dash, /if\(r&&r\.data&&r\.data\.slug\)\{ eventsChanged\(true\); \}/);
});
