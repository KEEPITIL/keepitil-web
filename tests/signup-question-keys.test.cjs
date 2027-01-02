'use strict';
// A host question labelled like one of the server's own answer keys must not trip the bot trap (kil_rsvp_guard drops such a row and still answers 201).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const src = fs.readFileSync(path.join(__dirname, '..', 'assets/js/event-page.js'), 'utf8');
const a = src.indexOf('function regCapture('), fn = src.slice(a, src.indexOf('\n  paint();', a));
test('reserved labels are sent under a different key; ordinary labels are unchanged', async () => {
  const labels = ['website', 'hp', 'rsvp', 'device', 'show_name', 'Website', 'Instagram'], sent = [];
  const w = new JSDOM('<body></body>').window;
  const sb = { from: () => ({ insert: (rec) => { sent.push(rec); return Promise.resolve({ error: null, status: 201 }); } }) };
  new Function('window', 'document', 'ev', 'sb', 'buyerEmail', 'esc', fn + ';return regCapture;')({}, w.document, { slug: 'e', reg: labels.map((label) => ({ label })) }, sb, 'a@example.test', (s) => s)('', false, () => {}, true);
  w.document.querySelector('#kr-name').value = 'Ann';
  w.document.querySelectorAll('input[data-qi]').forEach((i) => { i.value = 'x'; });
  w.document.querySelector('#kr-go').click(); await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(Object.keys(sent[0].answers), ['website (question)', 'hp (question)', 'rsvp (question)', 'device (question)', 'show_name (question)', 'Website', 'Instagram']);
});
