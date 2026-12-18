'use strict';
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path');
test('home counters: prerendered numbers, zero counters omitted, runtime hides zero', async () => {
  const { renderStats } = await import('../scripts/build-home-stats.mjs');
  const html = '<div class="hero-stats" aria-label="KEEPITIL at a glance">\n          <div class="stat"><b id="dEV">—</b><span>Events</span></div>\n        </div>';
  const out = renderStats(html, { events: 1798, venues: 0, cities: 42 });
  assert.match(out, /id="dEV">1\.8K</); assert.match(out, /id="dCI">42</); assert.doesNotMatch(out, /Venues|—|>0</);
  const idx = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.doesNotMatch(idx.match(/<div class="hero-stats"[\s\S]*?<\/div>\s*<\/div>/)[0], /—/);
  assert.match(idx, /if\(!\(Number\(v\)>0\)\)\{ if\(box\) box\.style\.display='none'/);
});
