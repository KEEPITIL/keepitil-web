'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const H = require('../assets/js/kil-host-profile.js');
const NOW = Date.parse('2027-01-02T12:00:00Z');
const EV = [['old', '2026-05-01T20:00:00Z'], ['far', '2027-06-01T20:00:00Z'], ['soon', '2027-02-01T20:00:00Z'], ['older', '2025-05-01T20:00:00Z'], ['tba', null]].map(([title, starts_at]) => ({ title, starts_at, status: 'published' }))
  .concat([{ title: 'secret', starts_at: '2027-03-01T20:00:00Z', status: 'draft' }]);
function page({ owner = false, on = true } = {}) {
  const w = new JSDOM('<div id="shows-list"></div>').window;
  Object.assign(w, { MY_EVENTS: EV, CAN_EDIT: () => owner, IS_DEMO: false, dbToEv: (e) => ({ title: e.title, tix: '/event?e=x', tags: 'House' }), evFlyer: (o) => '<a data-tix="' + o.tix + '">' + o.title + ' ' + o.tags + '</a>', KilHostStudio: { enabled: () => on } });
  w.renderShows = () => { w.document.getElementById('shows-list').innerHTML = 'base'; };
  return { w, ran: H.install(w), text: () => w.document.getElementById('shows-list').textContent };
}
test('upcoming soonest first, past latest first, drafts never listed', () => {
  const s = H.split(EV, NOW);
  assert.deepEqual(s.upcoming.map((e) => e.title), ['soon', 'far', 'tba']);
  assert.deepEqual(s.past.map((e) => e.title), ['old', 'older']);
});
test('visitors get the two sections; owners and production keep today\'s list', () => {
  assert.match(page().text(), /^Upcoming.*Past/); assert.doesNotMatch(page().text(), /secret/);
  assert.equal(page({ owner: true }).text(), 'base');
  const off = page({ on: false }); assert.equal(off.ran, false); assert.equal(off.text(), '');
});
test('past events offer no ticket button and say Ended with the year; upcoming keep theirs', () => {
  const cards = [...page().w.document.querySelectorAll('#shows-list a')], by = (t) => cards.find((a) => a.textContent.startsWith(t + ' '));
  assert.equal(by('older').getAttribute('data-tix'), '');
  assert.equal(by('older').textContent, 'older Ended · 2025');
  assert.equal(by('old').textContent, 'old Ended · 2026');
  assert.equal(by('soon').getAttribute('data-tix'), '/event?e=x');
  assert.equal(by('soon').textContent, 'soon House');
});
