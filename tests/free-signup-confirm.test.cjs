'use strict';
// A free sign-up on the event page (the questions form) says "on the list" only when the row was saved.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const src = fs.readFileSync(path.join(__dirname, '..', 'assets/js/event-page.js'), 'utf8');
const a = src.indexOf('function regCapture('), fn = src.slice(a, src.indexOf('\n  paint();', a));
const tick = () => new Promise((r) => setTimeout(r, 0));
function run(answers, mustSave, timeout) {
  const w = new JSDOM('<body></body>').window, sent = []; let done = 0;
  const sb = { from: () => ({ insert: (rec) => { sent.push(rec); const x = answers.shift(); return x === 'net' ? Promise.reject(new Error('net')) : Promise.resolve(x); } }) };
  new Function('window', 'document', 'ev', 'sb', 'buyerEmail', 'esc', fn + ';return regCapture;')({ KIL_RSVP_TIMEOUT: timeout }, w.document, { slug: 'e', reg: [] }, sb, 'a@example.test', (s) => s)('', false, () => { done++; }, mustSave);
  const q = (id) => w.document.querySelector(id); q('#kr-name').value = 'Ann';
  return { q, sent, done: () => done, go: async () => { q('#kr-go').click(); q('#kr-go') && q('#kr-go').click(); await tick(); } };
}
test('free: failure keeps the form with an error, retry confirms once, a double tap sends one row', async () => {
  const p = run([{ error: { code: 'XX', message: 'no' } }, 'net', { error: null, status: 201 }], true);
  for (let i = 0; i < 2; i++) { await p.go(); assert.equal(p.done(), 0); assert.match(p.q('#kr-err').textContent, /not saved/); assert.equal(p.q('#kr-go').disabled, false); }
  await p.go(); assert.equal(p.done(), 1); assert.equal(p.sent.length, 3); assert.equal(p.q('#kr-go'), null);
});
for (const [name, answer] of [['null', null], ['undefined', undefined], ['empty', {}], ['negative', { data: { ok: false }, error: null, status: 200 }], ['duplicate key that nothing confirms', { error: { code: '23505', message: 'duplicate key' } }]]) {
  test('free: a ' + name + ' reply is not success', async () => {
    const p = run([answer], true); await p.go(); assert.equal(p.done(), 0); assert.match(p.q('#kr-err').textContent, /not saved/); assert.equal(p.q('#kr-go').disabled, false);
  });
}
test('free: closed and rate-limited get their own message', async () => {
  for (const [m, re] of [['event_closed', /not open/], ['rate_limited', /Too many tries/]]) { const p = run([{ error: { code: 'P0001', message: m } }], true); await p.go(); assert.match(p.q('#kr-err').textContent, re); }
});
test('a hung request gives the button back after the timeout; a late answer changes nothing', async () => {
  let late; const p = run([new Promise((r) => { late = r; })], true, 30); await p.go(); await new Promise((r) => setTimeout(r, 60));
  assert.equal(p.q('#kr-go').disabled, false); assert.match(p.q('#kr-err').textContent, /not saved/); late({ error: null, status: 201 }); await tick(); assert.equal(p.done(), 0);
});
test('a paid sale is never blocked by this form', async () => {
  const paid = run([{ error: { code: 'XX' } }], false); await paid.go(); assert.equal(paid.done(), 1);
});
