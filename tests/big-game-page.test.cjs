'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('big-game/index.html'), js = read('assets/js/pages/big-game.js');
const run = (search, flags) => { const seen = { cls: [], to: null }; new Function('window', 'document', 'location', js)({ KIL_FLAGS: flags }, { documentElement: { classList: { add: (c) => seen.cls.push(c) } } }, { search, replace: (u) => { seen.to = u; } }); return seen; };
test('hidden by default; shown by flag or ?preview=1', () => {
  assert.equal(run('').to, '/');
  assert.deepEqual(run('?preview=1').cls, ['bg-on']);
  assert.deepEqual(run('', { bigGameWeek: true }).cls, ['bg-on']);
});
test('no prices, not indexed, not linked from the sitemap, no league marks', () => {
  const text = html.replace(/<style[\s\S]*?<\/style>/, '');
  assert.doesNotMatch(text, /\$\s?\d|\bper (month|year)\b/i);
  assert.match(html, /name="robots" content="noindex/);
  assert.doesNotMatch(read('sitemap.xml'), /big-game/);
  assert.doesNotMatch(text, /super ?bowl|\bNFL\b/i);
});
