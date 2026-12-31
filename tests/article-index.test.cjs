// Every indexable article page is findable without scripts: in sitemap.xml, linked from /culture/, and dated in its Article data.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ROOT = path.join(__dirname, '..'), R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
function walk(d) { return fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(d + '/' + e.name) : e.name === 'index.html' ? [d + '/' + e.name] : []); }
const pages = walk('article').filter((f) => !/name="robots" content="[^"]*noindex/.test(R(f))).map((f) => '/' + f.replace(/index\.html$/, ''));

test('each indexable article is in the sitemap and linked from /culture/, and nothing there points at a page that is not one', () => {
  assert.ok(pages.length > 20);
  const sm = [...R('sitemap.xml').matchAll(/<loc>https:\/\/keepitil\.com(\/article\/[^<]+)<\/loc>/g)].map((m) => m[1]);
  const block = /<section class="cul-index"[\s\S]*?<\/section>/.exec(R('culture/index.html'))[0];
  const linked = [...block.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(sm.slice().sort(), pages.slice().sort(), 'sitemap.xml');
  assert.deepEqual(linked.slice().sort(), pages.slice().sort(), 'culture links');
});
test('each indexable article has a canonical for its own address and Article data with an author and a date', () => {
  for (const p of pages) {
    const s = R(p.slice(1) + 'index.html');
    assert.ok(s.includes('<link rel="canonical" href="https://keepitil.com' + p + '"'), p + ' canonical');
    const a = [...s.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).find((j) => j['@type'] === 'Article');
    assert.ok(a && a.author && /^\d{4}-\d{2}-\d{2}$/.test(a.datePublished), p + ' Article data');
  }
});

test('a Culture card is drawn only for a row whose article page exists', () => {
  const { builtOnly } = require('../assets/js/pages/culture-browse.js');
  const rows = ['/article/artist/nickdoe', '/article/age-of-war-play-free/', 'https://keepitil.com/article/artist/smoke', '/article/artist/blinddvte', '/article/bleu', ''].map((url) => ({ url }));
  assert.deepEqual(builtOnly(rows, pages).map((r) => r.url), rows.slice(0, 3).map((r) => r.url));
  assert.equal(builtOnly(rows, []).length, 5, 'no list on the page: rows with an address are left as they are');
  for (const f of ['culture-browse.js', 'culture-mobile.js']) assert.match(R('assets/js/pages/' + f), /builtOnly\(r\[2\]\.rows|kilBuiltArticles\(rows\)/, f);
});
