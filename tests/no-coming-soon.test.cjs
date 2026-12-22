'use strict';
// No public page says "coming soon" (Joe 2026-11-28: no coming soon anywhere; Grok's DONE checklist item 1: a feature that isn't shipping isn't shown). Static scan of every hand-written page's visible text,
// its inline scripts' string literals and the page scripts' string literals; comments are ignored. node --test tests/no-coming-soon.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
const ls = (g) => execSync('git ls-files ' + g, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
const SKIP = /^(event|article|app|docs|tests|node_modules|supabase|tools|scripts|\.github)\/|\.play\.html$|^games\/(kwars2|kwars3)\//;   // generated/drop-in trees, prose articles (scanned for CTAs elsewhere), unpublished play pages
const SOON = /coming[\s-]*soon/i;
const stripComments = (h) => h.replace(/<!--[\s\S]*?-->/g, '');
const stripJsComments = (j) => j.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
const visible = (h) => stripComments(h).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
const strings = (j) => [...stripJsComments(j).matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] || m[2] || m[3] || '');
const inlineJs = (h) => [...stripComments(h).matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n');
test('no hand-written public page has "coming soon" in its visible text, its tags (title, alt, aria-label) or its inline script strings', () => {
  const bad = [];
  for (const f of ls('"*.html"').filter((f) => !SKIP.test(f))) {
    const h = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
    const attrs = [...stripComments(h).matchAll(/\s(?:title|alt|aria-label|content|placeholder)="([^"]*)"/g)].map((m) => m[1]);
    if (SOON.test(visible(h)) || attrs.some((a) => SOON.test(a)) || strings(inlineJs(h)).some((s) => SOON.test(s))) bad.push(f);
  }
  assert.deepEqual(bad, []);
});
test('no page script ships a "coming soon" string', () => {
  const bad = ls('"assets/js/**/*.js" "*.js"').filter((f) => !SKIP.test(f) && !/\.test\./.test(f) && !/^games\//.test(f)).filter((f) => strings(fs.readFileSync(path.join(ROOT, f), 'utf8')).some((s) => SOON.test(s)));
  assert.deepEqual(bad, []);
});
test('the games hub lists no unreleased titles and links nowhere near #coming-soon; the gate pages say neither "coming soon" nor point at that anchor', () => {
  const hub = fs.readFileSync(path.join(ROOT, 'games/index.html'), 'utf8');
  assert.doesNotMatch(visible(hub), /Kingdom Wars|PokaSnap|THIRTEEN|KFORM/i); assert.doesNotMatch(stripComments(hub), /href="[^"]*#coming-soon"|id="coming-soon"/);
  for (const f of ['games/kwars/index.html', 'games/pokasnap/index.html', 'games/kwars1/index.html', 'games/13/index.html', 'games/pokasnap/play/index.html', 'games/pokasnap/test/index.html']) {
    const g = fs.readFileSync(path.join(ROOT, f), 'utf8'); assert.doesNotMatch(visible(g), SOON, f); assert.doesNotMatch(g.replace(/<!--[\s\S]*?-->/g, ''), /coming-soon/, f);
    assert.match(g, /<meta name="robots" content="noindex,nofollow">/, f + ' stays noindex'); assert.match(g, /http-equiv="refresh" content="0;url=\/games\/"/, f + ' sends visitors to /games/');
  }
});
test('NEGATIVE CONTROLS: the scans see "coming soon" in visible text, an attribute, a script string, and ignore a comment', () => {
  assert.equal(SOON.test(visible('<p>Coming Soon</p>')), true); assert.equal(SOON.test(visible('<!-- Coming soon --><p>hi</p>')), false);
  assert.equal(strings("var a = 'More events coming soon.';").some((s) => SOON.test(s)), true); assert.equal(strings("// coming soon\nvar a = 'ok';").some((s) => SOON.test(s)), false);
  assert.equal([...'<img alt="Coming soon">'.matchAll(/\s(?:title|alt|aria-label|content|placeholder)="([^"]*)"/g)].some((m) => SOON.test(m[1])), true);
});
