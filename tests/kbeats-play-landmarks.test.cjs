'use strict';
// KBeats play page: a heading and a main landmark that exist before any script runs (Grok DONE item 12). node --test tests/kbeats-play-landmarks.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = fs.readFileSync(path.join(__dirname, '..', 'games/kbeats/play/index.html'), 'utf8').replace(/\r\n/g, '\n');
test('the play page has exactly one h1 and one main landmark in its static HTML, and the h1 is visually hidden but not display:none', () => {
  const body = h.slice(h.indexOf('<body')); assert.equal((body.match(/<h1\b/g) || []).length, 1); assert.equal((body.match(/\brole="main"|<main\b/g) || []).length, 1);
  assert.match(body, /<div id="app" role="main" aria-label="KBeats">\n  <h1 class="kb-sr">KBeats<\/h1>/);
  const rule = /\.kb-sr\{([^}]*)\}/.exec(h)[1]; assert.match(rule, /clip:rect\(0 0 0 0\)/); assert.doesNotMatch(rule, /display\s*:\s*none|visibility\s*:\s*hidden/);
  assert.equal((h.slice(0, h.indexOf('<body')).match(/<h1\b/g) || []).length, 0, 'NEGATIVE CONTROL: the count would see an h1 in the head part');
});
