'use strict';
// node --test tests/fmw-direct-links.test.cjs
// Joe 2026-12-04 (relayed by Muse 21:17): "Everything Find My Weed stays built only on Find My Weed. That's why we purchased the domain." and
// "I don't want redirect. It should just land where it should land."
//   - keepitil.com has NO Find My Weed pages: the old /app/findmyweed/ copy (285 pages, then redirect stubs), the /findmyweed stubs and the
//     findmyweed-explore / findmyweed-sample demo pages (with their own script, fmw-explore-view.js) are deleted;
//   - every keepitil.com link to Find My Weed points straight at https://findmyweedapp.com/<page>: one click, no hop;
//   - only app/findmyweed/sw.js stays: a kill switch, so a device with the old copy's worker drops its fmw-* caches;
//   - old OUTSIDE bookmarks fall to the 404 router, which sends them to the same path on findmyweedapp.com (tests/fmw-404.test.cjs).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');

/** Every link-shaped reference to a Find My Weed page on keepitil.com: /app/findmyweed..., /findmyweed, /findmyweed.html, /findmyweed/...
 *  (root-relative, protocol-relative or https://(www.)keepitil.com), a relative findmyweed/ or app/findmyweed href, and any keepitil.com
 *  /findmyweed-<name> page (explore, sample, directory, join: none exists here any more). */
const OLD = [
  /["'(=]\s*((?:https?:)?(?:\/\/(?:www\.)?keepitil\.com)?\/(?:app\/)?findmyweed(?:\.html)?(?:[/?#][^"'()\s]*)?)(?=["')\s>])/gi,
  /\b(?:href|src|action)\s*=\s*["']((?:\.{1,2}\/)*(?:app\/)?findmyweed(?:\/[^"']*|\.html[^"']*)?)["']/gi,
  /\b(https?:\/\/(?:www\.)?keepitil\.com\/(?:app\/)?findmyweed(?:\.html)?(?:[/?#][^"'()\s<]*)?)(?=[\s"'<)]|$)/gim,   // a bare absolute URL (robots.txt, sitemap.xml, plain text)
];
const KIL_FMW_PAGE = /["'(=]\s*(?:https?:)?(?:\/\/(?:www\.)?keepitil\.com)?\/(findmyweed-[a-z0-9-]+)(?:\.html)?(?=[/?#"')\s>])/gi;
function oldLinks(text) {
  const hits = [];
  for (const re of OLD) for (const m of text.matchAll(re)) hits.push(m[1]);
  for (const m of text.matchAll(KIL_FMW_PAGE)) hits.push(m[0].replace(/^["'(=]\s*/, ''));
  return hits;
}

const SKIP_DIRS = new Set(['.git', 'node_modules', 'docs', 'tests', 'scripts', 'db', 'supabase', '.github', 'dist-root']);
const EXT = /\.(html?|m?js|cjs|css|xml|json|webmanifest|txt|svg)$/i;
function* deployed(dir = ROOT, rel = '') {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) yield* deployed(path.join(dir, e.name), r); continue; }
    if (!EXT.test(e.name) || /\.test\.(m?js|cjs)$/.test(e.name)) continue;
    const full = path.join(dir, e.name);
    if (fs.statSync(full).size > 20 * 1024 * 1024) continue;
    yield [r, fs.readFileSync(full, 'utf8')];
  }
}

test('keepitil.com serves no Find My Weed page: app/findmyweed holds only the sw.js kill switch; no findmyweed* page or FMW page script is left', () => {
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'app', 'findmyweed')), ['sw.js']);
  assert.deepEqual(fs.readdirSync(ROOT).filter((f) => /^findmyweed/i.test(f)), [], 'no findmyweed* file or folder at the root');
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'assets', 'js', 'pages')).filter((f) => /^fmw-/i.test(f)), [], 'no Find My Weed page script');
  for (const f of ['findmyweed.html', 'findmyweed', 'findmyweed-explore.html', 'findmyweed-sample.html']) assert.equal(fs.existsSync(path.join(ROOT, f)), false, f);
});

test('no keepitil.com page or script links to /app/findmyweed, /findmyweed or a findmyweed stub: Find My Weed links go straight to findmyweedapp.com', () => {
  const hits = []; let n = 0;
  for (const [rel, text] of deployed()) { n++; for (const l of oldLinks(text)) hits.push(rel + ': ' + l); }
  assert.ok(n > 300, 'scanned only ' + n + ' files: the walk is broken');
  assert.deepEqual(hits, []);
});

test('the Find My Weed links that keepitil.com does carry go to findmyweedapp.com', () => {
  const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'catalog.json'), 'utf8')).items.find((i) => i.id === 'findmyweed');
  assert.equal(cat.href, 'https://findmyweedapp.com/'); assert.equal(cat.icon, 'https://findmyweedapp.com/icons/icon.svg');
  const sup = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'pages', 'support-main.js'), 'utf8');
  assert.match(sup, /'fmw': \[\['Open Find My Weed','https:\/\/findmyweedapp\.com\/'\],\['Find My Weed Privacy','https:\/\/findmyweedapp\.com\/privacy'\]/);
  for (const f of ['sitemap.xml', 'robots.txt']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /findmyweed(?!app)/, f);
});

test('the old service worker is replaced by one that clears only fmw-* caches and unregisters itself', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'app', 'findmyweed', 'sw.js'), 'utf8');
  assert.match(sw, /skipWaiting\(\)/);
  assert.match(sw, /registration\.unregister\(\)/);
  assert.match(sw, /k\.indexOf\('fmw-'\) === 0/, 'only its own caches');
  assert.doesNotMatch(sw, /addEventListener\('fetch'/, 'no fetch handler: nothing is served from a cache');
});

test('NEGATIVE CONTROLS: the link scan catches every old form (incl. the lines this change removed) and spares findmyweedapp.com and the router\'s own pattern', () => {
  const bad = ['<a href="/app/findmyweed/">', '"href": "/app/findmyweed/",', "['Open Find My Weed','/app/findmyweed/']", '"icon": "/app/findmyweed/icons/icon.svg"',
    '<a href="https://keepitil.com/app/findmyweed/privacy.html">', '<a href="/findmyweed">', '<a href="/findmyweed.html">', '<a href="//keepitil.com/findmyweed/#x">',
    '<a href="https://www.keepitil.com/findmyweed/about.html?id=1">', '<a href="findmyweed/">', '<a href="app/findmyweed/index.html">', '<a href="../findmyweed.html">',
    '<a href="https://keepitil.com/findmyweed-directory">Directory</a>', '<a href="/findmyweed-join">', '<a href="/findmyweed-sample.html">', '<a href="https://keepitil.com/findmyweed-explore">', 'Sitemap: https://keepitil.com/app/findmyweed/sitemap.xml\n',
    '<meta http-equiv="refresh" content="0;url=/app/findmyweed/">', 'data-to="/app/findmyweed/"'];
  for (const b of bad) assert.notDeepEqual(oldLinks(b), [], 'missed: ' + b);
  const good = ['<a href="https://findmyweedapp.com/">', '<a href="https://findmyweedapp.com/business/">', '"icon": "https://findmyweedapp.com/icons/icon.svg"',
    "var fp=p.replace(/^(\\/app)?\\/findmyweed(\\.html)?(?=\\/|$)/,'')",
    "if((seg[0]==='app' && seg[1]==='findmyweed') || seg[0]==='findmyweed'", '<a href="https://example.com/findmyweed">', "user.user_metadata.app==='findmyweed'"];
  for (const g of good) assert.deepEqual(oldLinks(g), [], 'false positive: ' + g);
});
