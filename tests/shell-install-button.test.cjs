'use strict';
// The footer "Install app" action is a real <button> (it runs script; a link to "#" is a dead link to a checker and a screen reader). node --test tests/shell-install-button.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'keepitil-shell.js'), 'utf8');
test('the shell draws Install app as a button, never an <a href="#">', () => {
  assert.match(src, /<button type="button" class="kil-install-link" data-kil-install>/); assert.doesNotMatch(src, /<a href="#"[^>]*data-kil-install/);
  assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//g, ''), /<a href="#"/, 'the shell writes no href="#" link at all');
  assert.equal(/<a href="#"[^>]*data-kil-install/.test('<a href="#" class="kil-install-link" data-kil-install>'), true, 'NEGATIVE CONTROL: the pattern catches the old markup');
});
test('the button looks like the footer links (reset + hover) and the existing click delegation still finds it', () => {
  assert.match(src, /#v3-footer button\.kil-install-link\{background:none;border:0;padding:0;margin:0;font:inherit/); assert.match(src, /button\.kil-install-link:hover\{color:var\(--brand/);
  assert.match(src, /closest\('\[data-kil-install\]'\)/);
});
