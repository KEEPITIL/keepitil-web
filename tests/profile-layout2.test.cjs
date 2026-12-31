'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(ROOT, 'assets/js/pages/profile-layout2.js'), 'utf8');
const run = (search, flags) => { const w = new JSDOM('<body></body>', { url: 'https://keepitil.com/profile' + search, runScripts: 'outside-only' }).window; if (flags) w.KIL_FLAGS = flags; w.eval(js); return w; };
test('off by default: no class, no style', () => {
  const w = run(''); assert.ok(!w.document.documentElement.classList.contains('pf-l2')); assert.equal(w.document.getElementById('pf-l2-css'), null);
});
test('on by flag or ?layout=2; every rule is scoped to the class', () => {
  for (const w of [run('?layout=2'), run('', { profileLayout2: true })]) {
    assert.ok(w.document.documentElement.classList.contains('pf-l2'));
    const rules = w.document.getElementById('pf-l2-css').textContent.split('}').filter(Boolean);
    for (const r of rules) for (const sel of r.split('{')[0].split(',')) assert.ok(sel.startsWith('html.pf-l2 '), sel);
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'profile.html'), 'utf8'), /profile-layout2\.js\?v=h[0-9a-f]{8}/);
});
