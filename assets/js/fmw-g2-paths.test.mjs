// Find My Weed launch blocker G-2: /findmyweed moves to /app/findmyweed/.
//   - the old entry points (findmyweed.html, findmyweed/index.html) were noindex redirect stubs; since 2026-12-04 they are deleted
//     (Find My Weed lives only at https://findmyweedapp.com; the 404 router sends old bookmarks there);
//   - the old marketing page lives at app/findmyweed/for-business/index.html with its title and a new canonical;
//   - nothing deployed links to /findmyweed any more (the /findmyweed-join, -directory, -explore, -sample pages are
//     separate files and stay);
//   - sitemap.xml does not list the old /findmyweed folder (the new /app/findmyweed/ pages are listed at launch).
// The Cloudflare 301 + X-Robots-Tag rules are a proposal only: docs/cloudflare/fmw-g2-rules.md.
// Run: node --test assets/js/fmw-g2-paths.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const STUBS = ['findmyweed.html', 'findmyweed/index.html'];

/** Every quoted reference to the old /findmyweed path (with or without host, slash, .html, query). */
const OLD_LINK = /["'(=]\s*((?:https?:)?(?:\/\/(?:www\.)?keepitil\.com)?\/findmyweed(?:\.html)?(?:[/?#][^"'()\s]*)?)(?=["')\s>])/gi;
export function oldLinks(text) { return [...text.matchAll(OLD_LINK)].map((m) => m[1]); }

const SKIP_DIRS = new Set(['.git', 'node_modules', 'docs', 'tests', 'scripts', 'db', 'supabase', '.github']);
const EXT = /\.(html?|m?js|css|xml|json|webmanifest|txt)$/i;
function* deployedText(dir = ROOT, rel = '') {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) yield* deployedText(path.join(dir, e.name), r); continue; }
    if (!EXT.test(e.name) || /\.test\.(m?js|cjs)$/.test(e.name)) continue;
    const full = path.join(dir, e.name);
    if (fs.statSync(full).size > 20 * 1024 * 1024) continue;
    yield [r, fs.readFileSync(full, 'utf8')];
  }
}

// ---- the repo ----

// 2026-12-04 (Joe: "I don't want redirect. It should just land where it should land."): the /findmyweed stubs are DELETED. keepitil.com has no
// Find My Weed pages; an old bookmark to /findmyweed falls to the 404 router, which sends it to findmyweedapp.com (tests/fmw-404.test.cjs).
for (const f of STUBS) {
  test(f + ' is gone (no Find My Weed page or redirect stub on keepitil.com)', () => {
    assert.equal(fs.existsSync(path.join(ROOT, f)), false, f + ' still exists');
  });
}

test('no deployed file links to /findmyweed', () => {
  const hits = [];
  let n = 0;
  for (const [rel, text] of deployedText()) { n++; for (const l of oldLinks(text)) hits.push(rel + ': ' + l); }
  assert.ok(n > 100, 'scanned only ' + n + ' files: the walk is broken');
  assert.deepEqual(hits, []);
});

test('sitemap.xml does not list the old /findmyweed folder', () => {
  const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.length > 0, 'sitemap has no <loc>: parse broken');
  const old = (l) => /^https?:\/\/(?:www\.)?keepitil\.com\/findmyweed(?:\.html|\/.*)?$/.test(l);
  assert.deepEqual(locs.filter(old), []);
  // NEGATIVE CONTROLS: the old forms are caught; the launched /app/findmyweed/ pages are not
  for (const b of ['https://keepitil.com/findmyweed', 'https://keepitil.com/findmyweed/', 'https://keepitil.com/findmyweed.html', 'https://keepitil.com/findmyweed/about.html']) assert.ok(old(b), b);
  for (const g of ['https://keepitil.com/app/findmyweed/', 'https://keepitil.com/findmyweed-join.html']) assert.equal(old(g), false, g);
});

// ---- negative controls: each checker must FAIL on a known-bad input ----

test('negative control: link scan catches every old form and spares the new ones', () => {
  const bad = ['<a href="/findmyweed">', '<a href="/findmyweed/">', '<a href="https://keepitil.com/findmyweed">',
    '<a href="https://www.keepitil.com/findmyweed/listing.html?id=1">', "fetch('/findmyweed.html')", '<a href="//keepitil.com/findmyweed#x">'];
  for (const b of bad) assert.equal(oldLinks(b).length, 1, 'missed: ' + b);
  const good = ['<a href="/app/findmyweed/">', '<a href="https://keepitil.com/app/findmyweed/for-business/">',
    '<a href="https://keepitil.com/findmyweed-join">', '<a href="/findmyweed-directory">', '<a href="https://example.com/findmyweed">'];
  for (const g of good) assert.deepEqual(oldLinks(g), [], 'false positive: ' + g);
});

