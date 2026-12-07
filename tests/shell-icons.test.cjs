'use strict';
// keepitil-shell.js: every glyph the shell asks for exists (a missing one drew an empty icon and logged "no icon named" on every page). node --test tests/shell-icons.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'keepitil-shell.js'), 'utf8');
const geo = /var ICON_GEOMETRY\s*=\s*\{([\s\S]*?)\n\};/.exec(src) || /ICON_GEOMETRY\s*=\s*\{([\s\S]*?)\n\};/.exec(src);
const keys = (body) => [...body.matchAll(/^\s{2}([a-zA-Z_]\w*):\s*['"]/gm)].map((m) => m[1]);
test('every literal icon("name") call in the shell has geometry', () => {
  assert.ok(geo, 'found the icon table'); const have = new Set(keys(geo[1])); assert.ok(have.size >= 5, 'icons parsed: ' + [...have]);
  const asked = [...src.matchAll(/\bicon\(\s*['"]([a-z_][\w-]*)['"]\s*\)/g)].map((m) => m[1]);
  assert.ok(asked.includes('profile'), 'the header Profile link asks for the profile glyph');
  for (const n of new Set(asked)) assert.ok(have.has(n), 'icon("' + n + '") has no geometry');
});
test('the profile glyph is drawing instructions only (the shell refuses anything else)', () => {
  const m = /^\s{2}profile:\s*'([^']*)'/m.exec(geo[1]); assert.ok(m, 'profile glyph defined');
  assert.doesNotMatch(m[1], /<\s*(script|foreignObject|image|use|iframe|style|svg)\b|\bon[a-z]+\s*=|javascript:|data:text\/html/i); assert.match(m[1], /<circle/); assert.match(m[1], /<path/);
});
test('NEGATIVE CONTROL: the same check fails when a requested glyph is missing', () => {
  const without = geo[1].replace(/^\s{2}profile:.*\n/m, '');
  assert.equal(new Set(keys(without)).has('profile'), false); assert.ok(new Set([...src.matchAll(/\bicon\(\s*['"]([a-z_][\w-]*)['"]\s*\)/g)].map((m) => m[1])).has('profile'));
});
