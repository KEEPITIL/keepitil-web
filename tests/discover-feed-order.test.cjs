'use strict';
// Joe's KEEPITIL Website Finish Plan (2026-12-05), Discovery: "Feed order: user/organizer events, then sponsors/affiliates, then API filler."
// Live on 12-05 the sponsor card was appended after the LAST card of each day rail (card 343 on a 342-event day) and organizer events were
// mixed into the SeatGeek filler by start time. dayRow now draws: KEEPITIL events, other non-API listings, the one sponsor card, then API filler.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function fnSrc(src, name) {
  const a = src.indexOf('function ' + name + '(');
  if (a < 0) return null;
  let depth = 0, i = src.indexOf('{', a);
  for (; i < src.length; i++) { const c = src[i]; if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) break; } }
  return src.slice(a, i + 1);
}

// Runs the page's own dayRow (and railOrder, when present) with stub helpers; returns the rail's card ids in drawn order.
function drawRail(src, events, withSponsor = true) {
  const ctx = {
    window: withSponsor ? { KIL_SPONSORS: { pick: () => ({ id: 'sp1' }), card: () => '[SPONSOR]' } } : {},
    SPON_N: 0, SPON_LAST: '', RAIL_CAP: 24, dayExpanded: {}, DOW: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'], MON3: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'],
    parts: (d) => ({ y: +d.slice(0, 4), m: +d.slice(5, 7), day: +d.slice(8, 10) }),
    flyer: (e, pick) => '[' + e.id + (pick ? '*' : '') + ']',
    Date, out: null,
  };
  const code = [fnSrc(src, 'railOrder'), fnSrc(src, 'dayRow')].filter(Boolean).join('\n');
  vm.runInNewContext(code + '\nout = dayRow(DAY, "2026-12", 0);', Object.assign(ctx, { DAY: { date: '2026-12-05', events } }));
  const row = ctx.out.match(/<div class="evx-row">([\s\S]*?)<\/div><button class="evx-arrow next"/)[1];
  return { order: row.match(/\[[^\]]+\]/g), html: ctx.out, ctx };
}

const SG = (id, extra) => Object.assign({ id, api: true, keepitil: false }, extra);
const OWN = (id, extra) => Object.assign({ id, api: false, keepitil: true }, extra);
const COMM = (id, extra) => Object.assign({ id, api: false, keepitil: false }, extra);

test('rail order: KEEPITIL events, then other listings, then the sponsor, then API filler (start order kept inside each group)', () => {
  const { order } = drawRail(HTML, [SG('sg1'), COMM('ra1'), SG('sg2'), OWN('own1'), SG('sg3'), OWN('own2')]);
  assert.deepEqual(order, ['[own1]', '[own2]', '[ra1]', '[SPONSOR]', '[sg1]', '[sg2]', '[sg3]']);
});

test('a filler-only day: the sponsor leads, every API card still drawn, the count is unchanged', () => {
  const { order, html } = drawRail(HTML, [SG('a'), SG('b')]);
  assert.deepEqual(order, ['[SPONSOR]', '[a]', '[b]']);
  assert.match(html, /evx-daycount">2 events</);
});

test('no sponsor pool: no sponsor card and no card lost', () => {
  const { order } = drawRail(HTML, [SG('a'), OWN('o')], false);
  assert.deepEqual(order, ['[o]', '[a]']);
});

test('the Pick ribbon still goes to the first pick drawn, and only one per day', () => {
  const { order } = drawRail(HTML, [SG('sgpick', { pick: true }), OWN('ownpick', { pick: true }), OWN('o2', { pick: true })]);
  assert.deepEqual(order, ['[ownpick*]', '[o2]', '[SPONSOR]', '[sgpick]']);
});

test('the page asks for the source column and marks only SeatGeek rows as API filler (the empty Ticketmaster path was removed 2026-12-18: no Ticketmaster rows exist and Discovery is not cleared)', () => {
  assert.match(HTML, /\.select\('slug,title,starts_at,tz,venue,city,state,county,genres,cover_url,source_url,featured,owner_handle,source'\)/);
  const map = fnSrc(HTML, 'mapRows');
  const ctx = { classify: () => ({ gcat: 'music', ecat: 'music' }), _kld: (s) => s.slice(0, 10), window: {}, encodeURIComponent, out: null };
  vm.runInNewContext(map + '\nout = mapRows(ROWS);', Object.assign(ctx, { ROWS: [
    { slug: 'a', starts_at: '2026-12-05T20:00:00Z', source: 'seatgeek', source_url: 'https://seatgeek.com/x' },
    { slug: 'b', starts_at: '2026-12-05T20:00:00Z', source: 'ra', source_url: 'https://ra.co/events/1' },
    { slug: 'c', starts_at: '2026-12-05T20:00:00Z', source: 'organizer' },
    { slug: 'd', starts_at: '2026-12-05T20:00:00Z', source: 'TicketMaster', source_url: 'https://ticketmaster.com/y' },
    { slug: 'e', starts_at: '2026-12-05T20:00:00Z' },
  ] }));
  assert.deepEqual(ctx.out.map((e) => [e.slug, e.api]), [['a', true], ['b', false], ['c', false], ['d', false], ['e', false]]);
});

test('NEGATIVE CONTROL: the pre-fix dayRow (sponsor appended after every card) fails the order check', () => {
  const pre = HTML
    .replace(/  var ro=railOrder\(day\.events\);\n.*\n[\s\S]*?: '';/,
      "  var cards=day.events.map(function(ev){var sp=ev.pick&&!used;if(sp)used=true;return flyer(ev,sp);}).join('');")
    .replace(/  cards \+= filler;[^\n]*\n/, '').replace('  cards += seeAll;\n', '');
  assert.notEqual(pre, HTML, 'the negative control must actually change the page');
  const { order } = drawRail(pre, [SG('sg1'), OWN('own1')]);
  assert.deepEqual(order, ['[sg1]', '[own1]', '[SPONSOR]']);
  assert.throws(() => assert.deepEqual(order, ['[own1]', '[SPONSOR]', '[sg1]']));
});
