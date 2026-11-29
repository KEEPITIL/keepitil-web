'use strict';
// No visible "coming soon" in public article copy (Joe: anything public must work; never "coming soon"). node --test tests/article-no-coming-soon.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
const visible = (h) => h.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ');
test('the AOW2 article no longer shows a "coming soon" call to action, and still links to the games page', () => {
  const h = fs.readFileSync(path.join(ROOT, 'article/aow2-world-crusade/index.html'), 'utf8');
  assert.doesNotMatch(visible(h), /coming soon/i); assert.match(h, /<a class="cta" href="\/games\/">See KEEPITIL Games →<\/a>/);
  assert.match(visible('<p>Kingdom Wars II — coming soon →</p>'), /coming soon/i);   // NEGATIVE CONTROL: the scan sees the old text
});
test('no article call-to-action (links and buttons) says "coming soon" (prose that merely quotes the phrase is not a call to action)', () => {
  const files = execSync('git ls-files "article/**/*.html"', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean).filter((f) => !/\.play\./.test(f));
  const cta = (h) => [...h.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => m[2].replace(/<[^>]+>/g, ' ')).filter((t) => /coming soon/i.test(t));
  const bad = files.filter((f) => cta(fs.readFileSync(path.join(ROOT, f), 'utf8')).length);
  assert.deepEqual(bad, []);
  assert.equal(cta('<a class="cta" href="/x">Kingdom Wars II — coming soon →</a>').length, 1, 'NEGATIVE CONTROL: the scan sees an old-style link');
});
