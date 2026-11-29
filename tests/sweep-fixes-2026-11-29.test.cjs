'use strict';
// Found by the live keepitil.com sweep (2026-11-29): an <img src=""> made the profile page request ITSELF (a failed resource on every profile view), and three inputs had no accessible name (venue ask box, Culture search, reset-password email).
//   node --test tests/sweep-fixes-2026-11-29.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
test('no hand-written page has an empty src="" (the browser would fetch the page itself); the profile cover has none', () => {
  const files = execSync('git ls-files "*.html"', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => f && !/^(event|article|app|games|docs|tests)\//.test(f));
  const bad = files.filter((f) => /<(?:img|script|iframe|source|video|audio)\b[^>]*\ssrc=""/i.test(read(f)));
  assert.deepEqual(bad, []); assert.match(read('profile.html'), /<img id="pfCover" alt=""/);
  assert.equal(/<img\b[^>]*\ssrc=""/i.test('<img id="x" src="" alt="">'), true, 'NEGATIVE CONTROL: the pattern catches an empty src');
});
const nameOf = (tag, html) => /\saria-label="[^"]+"/.test(tag) || /\saria-labelledby=/.test(tag) || (/\sid="([^"]+)"/.test(tag) && new RegExp('<label[^>]*\\sfor="' + /\sid="([^"]+)"/.exec(tag)[1] + '"').test(html));
test('the venue ask box, the Culture search and the reset-password email field have an accessible name', () => {
  const venue = read('venue.html'), reset = read('reset-password.html'), cul = read('assets/js/pages/culture-discovery.js');
  const ask = /<input id="askInput"[^>]*>/.exec(venue)[0], mail = /<input type="email" id="email"[^>]*>/.exec(reset)[0], sea = /<input id="culSearch"[^>]*>/.exec(cul)[0];
  assert.ok(nameOf(ask, venue), 'askInput'); assert.ok(nameOf(mail, reset), 'reset email'); assert.ok(nameOf(sea, cul), 'culSearch');
  // NEGATIVE CONTROL: the same check says no for the old markup
  assert.equal(nameOf('<input id="askInput" placeholder="Capacity?">', venue), false); assert.equal(nameOf('<input type="email" id="email" placeholder="you@email.com">', reset), false);
});
