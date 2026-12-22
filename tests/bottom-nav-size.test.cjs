'use strict';
// 2026-12-20 Joe via KODE: the bottom nav (web CSS in keepitil-shell.js, so the app shows it too) had too much empty space.
// Icons ~29px, labels 12px, and the band under the labels cut like FMW #1090: bottom pad = max(inset-18, 6).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const S = fs.readFileSync(path.join(__dirname, '..', 'keepitil-shell.js'), 'utf8');

test('icons and logo are 29px, labels 12px (10px only on phones under 351px so DISCOVER never ellipsizes)', () => {
  assert.match(S, /#kil-bnav a svg\{width:29px;height:29px/);
  assert.match(S, /#kil-bnav a img\{height:29px/);
  assert.match(S, /#kil-bnav a#kb-home img\.kb-logo\{[^}]*height:29px!important/);
  assert.match(S, /#kil-bnav \.kb-l\{font-size:12px/);
  assert.match(S, /@media\(max-width:350px\)\{#kil-bnav \.kb-l\{font-size:10px\}\}/);
});
test('the empty band under the labels: pad = max(inset - 18px, 6px), and the bar still fits the 96px cap (icon 29 + label 12 + paddings)', () => {
  assert.match(S, /#kil-bnav\{[^}]*padding:6px 4px max\(calc\(env\(safe-area-inset-bottom,0px\) - 18px\),6px\)/);
  assert.match(S, /max-height:96px/);
  const worst = 6 + (6 + 29 + 3 + 12 + 6) + Math.max(34 - 18, 6) + 1;   // top pad + link + bottom pad (Face ID inset 34) + border
  assert.ok(worst <= 96, 'bar is ' + worst + 'px');
});
