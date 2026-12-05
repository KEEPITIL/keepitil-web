'use strict';
// node --test tests/fmw-moved.test.cjs
// Find My Weed moved to https://findmyweedapp.com (2026-12-04). /app/findmyweed/ on this site was an old copy of it, so every page there is a
// redirect stub: JS location.replace to the same path (query and hash kept), a meta refresh and a canonical to the same target, and noindex.
// GitHub Pages cannot answer 301, so this is the closest it can do. The old service worker is replaced by one that unregisters itself.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'app', 'findmyweed');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const pages = walk(DIR).filter((f) => f.endsWith('.html'));
const rel = (f) => path.relative(DIR, f).split(path.sep).join('/');
// the target each file's static tags must name: index.html -> its folder, foo.html -> /foo, the old 404 -> the home page
function target(r) {
  if (r === '404.html') return 'https://findmyweedapp.com/';
  if (r === 'index.html') return 'https://findmyweedapp.com/';
  if (r.endsWith('/index.html')) return 'https://findmyweedapp.com/' + r.slice(0, -'index.html'.length);
  return 'https://findmyweedapp.com/' + r.replace(/\.html$/, '');
}
const scriptOf = (h) => (h.match(/<script>([\s\S]*?)<\/script>/) || [])[1];
function runStub(js, pathname, search, hash) {
  const replaced = [];
  vm.runInNewContext(js, { location: { pathname, search: search || '', hash: hash || '', replace: (u) => replaced.push(u) } });
  return replaced;
}

test('there are pages to check (the old copy had 285)', () => { assert.ok(pages.length >= 280, String(pages.length)); });

test('every /app/findmyweed page is a redirect stub: location.replace, meta refresh, canonical and noindex all name the same findmyweedapp.com path', () => {
  const bad = [];
  for (const f of pages) {
    const r = rel(f), h = fs.readFileSync(f, 'utf8'), t = target(r);
    const ok = /location\.replace\('https:\/\/findmyweedapp\.com'/.test(h)
      && h.includes(`<meta http-equiv="refresh" content="0; url=${t}">`)
      && h.includes(`<link rel="canonical" href="${t}">`)
      && h.includes('<meta name="robots" content="noindex">')
      && h.includes(`<a href="${t}">findmyweedapp.com</a>`)
      && (h.match(/<script/g) || []).length === 1 && !/<script\s+src|<link rel="stylesheet"|serviceWorker|keepitil/i.test(h)
      && h.length < 1200;
    if (!ok) bad.push(r);
  }
  assert.deepEqual(bad, [], 'not a clean stub: ' + bad.slice(0, 10).join(', '));
});

test('the stub script sends each page to the same path on findmyweedapp.com, with the query and hash', () => {
  const js = scriptOf(fs.readFileSync(path.join(DIR, 'index.html'), 'utf8'));
  const cases = [
    ['/app/findmyweed/', 'https://findmyweedapp.com/'],
    ['/app/findmyweed', 'https://findmyweedapp.com/'],
    ['/app/findmyweed/index.html', 'https://findmyweedapp.com/'],
    ['/app/findmyweed/delivery/', 'https://findmyweedapp.com/delivery/'],
    ['/app/findmyweed/delivery/index.html', 'https://findmyweedapp.com/delivery/'],
    ['/app/findmyweed/learn/some-guide.html', 'https://findmyweedapp.com/learn/some-guide'],
    ['/app/findmyweed/learn/some-guide', 'https://findmyweedapp.com/learn/some-guide'],
    ['/app/findmyweed/404.html', 'https://findmyweedapp.com/'],
  ];
  for (const [p, want] of cases) assert.deepEqual(runStub(js, p), [want], p);
  assert.deepEqual(runStub(js, '/app/findmyweed/events.html', '?city=la', '#top'), ['https://findmyweedapp.com/events?city=la#top']);
  // every stub carries the same script, so the walk above covers them all
  const other = pages.filter((f) => scriptOf(fs.readFileSync(f, 'utf8')) !== js).map(rel);
  assert.deepEqual(other, [], 'every stub has the same script');
});

test('each stub\'s JS target matches its own static tags when opened at its own address', () => {
  const bad = [];
  for (const f of pages) {
    const r = rel(f), h = fs.readFileSync(f, 'utf8');
    const addr = '/app/findmyweed/' + r;
    const got = runStub(scriptOf(h), addr)[0];
    const want = target(r).replace(/\/$/, '/');
    if (got !== want) bad.push(`${r}: ${got} != ${want}`);
  }
  assert.deepEqual(bad, []);
});

test('the old service worker is replaced by one that clears only fmw-* caches and unregisters itself', () => {
  const sw = fs.readFileSync(path.join(DIR, 'sw.js'), 'utf8');
  assert.match(sw, /skipWaiting\(\)/);
  assert.match(sw, /registration\.unregister\(\)/);
  assert.match(sw, /k\.indexOf\('fmw-'\) === 0/, 'only its own caches');
  assert.doesNotMatch(sw, /addEventListener\('fetch'/, 'no fetch handler: nothing is served from a cache');
});

test('NEGATIVE CONTROLS: the checks refuse a page that is not a stub, a wrong target, and a missing noindex', () => {
  const good = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
  const js = scriptOf(good);
  // the old page shape (a full app page) is not a stub
  const fullPage = '<!doctype html><html><head><title>Find My Weed</title><script src="/app/findmyweed/js/app.js"></script></head><body><header class="top"></header></body></html>';
  assert.equal(/location\.replace\('https:\/\/findmyweedapp\.com'/.test(fullPage), false);
  // a stub whose script dropped the prefix strip would send people to /app/findmyweed on the new host
  const broken = js.replace(".replace(/^\\/app\\/findmyweed(?=\\/|$)/,'')", '');
  assert.notEqual(broken, js, 'the mutation applied');
  assert.deepEqual(runStub(broken, '/app/findmyweed/delivery/'), ['https://findmyweedapp.com/app/findmyweed/delivery/']);
  // the static-tag checks catch a wrong target and a missing noindex
  assert.equal(good.replace(/robots/, 'x').includes('<meta name="robots" content="noindex">'), false);
  assert.equal(good.includes('<link rel="canonical" href="https://findmyweedapp.com/delivery/">'), false);
});

test('nothing sends search engines or visitors through the old copy: sitemap.xml and robots.txt drop it, the root findmyweed stubs go to findmyweedapp.com in one hop', () => {
  const OLD = /keepitil\.com\/app\/findmyweed|["'=]\/app\/findmyweed/;
  for (const f of ['sitemap.xml', 'robots.txt', 'findmyweed.html', 'findmyweed/index.html', 'findmyweed-sample.html', 'findmyweed-explore.html']) {
    const h = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    assert.doesNotMatch(h, OLD, f);
  }
  for (const f of ['findmyweed.html', 'findmyweed/index.html']) assert.match(fs.readFileSync(path.join(ROOT, f), 'utf8'), /data-to="https:\/\/findmyweedapp\.com\/"/, f);
  // NEGATIVE CONTROL: the lines this PR removed are caught
  assert.match('Sitemap: https://keepitil.com/app/findmyweed/sitemap.xml', OLD);
  assert.match('<meta http-equiv="refresh" content="0;url=/app/findmyweed/">', OLD);
});
