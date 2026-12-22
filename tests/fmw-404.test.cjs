'use strict';
// node --test tests/fmw-404.test.cjs
// Find My Weed lives only at https://findmyweedapp.com (2026-12-04; keepitil.com has no FMW pages). For old outside bookmarks only, a missing
// /app/findmyweed/* (or /findmyweed, /findmyweed.html, /findmyweed/*) address redirects to the SAME path there
// (query and hash kept); without JS the "Back to Find My Weed" panel links there. Every other unmatched path keeps the KEEPITIL panel.
// Runs the real router script from 404.html against a stub location/document.
const assert = require('node:assert/strict');
const __A = require("./helpers/event-assembled.cjs").assemble;
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = __A(fs.readFileSync(path.join(__dirname, '..', '404.html'), 'utf8'));
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const router = scripts[0];

function run(pathname, extra) {
  const attrs = {};
  const shown = [];
  const replaced = [];
  const roles = [];
  const document = {
    title: '',
    documentElement: { setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: (k) => attrs[k] || null },
    getElementById: (id) => ({ setAttribute: (k, v) => { if (k === 'role') roles.push([id, v]); }, style: { set display(v) { shown.push([id, v]); } } }),
  };
  const ctx = {
    document,
    location: { protocol: 'https:', pathname, search: (extra && extra.search) || '', hash: (extra && extra.hash) || '', replace: (u) => replaced.push(u) },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  };
  if (extra && extra.fetch) { ctx.fetch = extra.fetch; document.open = () => extra.log.push('open'); document.write = (h) => extra.log.push(['write', h]); document.close = () => extra.log.push('close'); }
  vm.runInNewContext(router, ctx);
  vm.runInNewContext(scripts[1], ctx);
  return { attrs, shown, roles, replaced, title: document.title };
}

test('a missing FMW page redirects to the same path on findmyweedapp.com (query and hash kept)', () => {
  const cases = [
    ['/app/findmyweed/no-such-page', 'https://findmyweedapp.com/no-such-page'],
    ['/app/findmyweed/no-such-page.html', 'https://findmyweedapp.com/no-such-page'],
    ['/app/findmyweed/deep/er/page/', 'https://findmyweedapp.com/deep/er/page'],
    ['/app/findmyweed/sub/index.html', 'https://findmyweedapp.com/sub/'],
    ['/app/findmyweed', 'https://findmyweedapp.com/'],
    // the older /findmyweed entry points (their stubs were deleted 2026-12-04)
    ['/findmyweed', 'https://findmyweedapp.com/'],
    ['/findmyweed/', 'https://findmyweedapp.com/'],
    ['/findmyweed.html', 'https://findmyweedapp.com/'],
    ['/findmyweed/about.html', 'https://findmyweedapp.com/about'],
  ];
  for (const [p, want] of cases) {
    const r = run(p);
    assert.deepEqual(r.replaced, [want], p);
    assert.equal(r.attrs['data-fmw'], '1', p);
    assert.match(r.title, /Find My Weed/, p);
  }
  const r = run('/app/findmyweed/x', { search: '?a=1', hash: '#top' });
  assert.deepEqual(r.replaced, ['https://findmyweedapp.com/x?a=1#top']);
  // NEGATIVE CONTROL: a path that only starts with the same letters is not FMW
  for (const p of ['/app/findmyweedx/page', '/findmyweedx', '/findmyweed-guide', '/x/findmyweed']) assert.deepEqual(run(p).replaced, [], p);
});

test('the served 404 carries no Find My Weed panel or router notes (KEEPITIL wording only); the redirect lives in the router script', () => {
  const raw = fs.readFileSync(path.join(__dirname, '..', '404.html'), 'utf8');   // the file as served, not the assembled page (which inlines the router script)
  assert.doesNotMatch(raw, /Find My Weed|fmwfourohfour|findmyweedapp|THIS IS THE KEEPITIL URL ROUTER|Developer note/i);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'pages', '404-router.js'), 'utf8'), /https:\/\/findmyweedapp\.com/);
});

test('other missing paths keep the KEEPITIL panel', () => {
  for (const p of ['/no-such-page', '/app/tuitea/nope', '/app/nope']) {
    const r = run(p);
    assert.deepEqual(r.shown, [['fourohfour', 'flex']], p);
    assert.deepEqual(r.roles, [['fourohfour', 'main']], p);
    assert.equal(r.attrs['data-fmw'], undefined, p);
  }
});

test('clean URLs still route', () => {
  assert.deepEqual(run('/profile/someone').replaced, ['/profile?slug=someone']);
});

// a11y sweep 2026-11-25: exactly ONE <main> in the markup, and it is the box that gets role=main when revealed.
test('404 has one <main> in the markup and the revealed panel is the main landmark', () => {
  const h = __A(fs.readFileSync(require('path').join(__dirname, '..', '404.html'), 'utf8'));
  assert.equal((h.match(/<main[\s>]/g) || []).length, 1);
  assert.match(h, /<main class="wrap" id="fourohfour"/);
});

test('the FMW branch never fetches or writes the old copy\'s 404 page; every other path never redirects to findmyweedapp.com', async () => {
  const calls = [], log = [];
  const r = run('/app/findmyweed/no-such-page.html', { fetch: async (u) => { calls.push(u); return { ok: true, text: async () => '' }; }, log });
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(calls, [], 'no fetch'); assert.deepEqual(log, [], 'no document.write');
  assert.deepEqual(r.replaced, ['https://findmyweedapp.com/no-such-page']);
  for (const p of ['/some/other/missing', '/app/tuitea/nope', '/findmyweed-guide']) assert.ok(!run(p).replaced.some((u) => /findmyweedapp/.test(u)), p);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'pages', '404-router.js'), 'utf8'), /document\.write/, 'the fetch-and-write path is gone');
});
