// node --test assets/js/connect-no-list-brands.test.mjs
// /connect must not call rpc/list_brands: the function does not exist on prod (404 + console error on every load). Brands stays hidden/empty as before; the page still settles (skeletons end) with the 4 remaining roster fetches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../../', import.meta.url);
const HTML = readFileSync(new URL('connect/index.html', root), 'utf8');
const JS = readFileSync(new URL('assets/js/pages/connect-roster.js', root), 'utf8');
const run = async (js) => {
  const w = new JSDOM(HTML.replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://keepitil.com/connect/' }).window;
  const urls = []; w.fetch = (u) => { urls.push(String(u)); return Promise.resolve({ ok: true, json: () => Promise.resolve([]), text: () => Promise.resolve('') }); };
  w.eval(js); await new Promise((r) => w.setTimeout(r, 40));
  return { w, urls };
};

test('no request to rpc/list_brands; the four roster reads that exist all fire', async () => {
  const { urls } = await run(JS);
  assert.equal(urls.filter((u) => /list_brands/.test(u)).length, 0);
  for (const t of ['profile_meta', 'blog_articles', '/events?', '/venues?']) assert.ok(urls.some((u) => u.includes(t)), t);
  assert.equal(urls.length, 4);
});
test('the page still settles without it (skeletons gone, Brands stat/tab stay hidden as today)', async () => {
  const { w } = await run(JS);
  const g = w.document.getElementById('grid');
  assert.equal(g.querySelector('.skel'), null); assert.equal(g.getAttribute('aria-busy'), 'false');
  assert.equal(w.document.getElementById('cB').parentNode.style.display, 'none');
});
test('negative control: the old call re-added is caught by the request check', async () => {
  const old = JS.replace('var _pending=4;', "var _pending=5; fetch(U+'/rest/v1/rpc/list_brands',{method:'POST',body:'{}'}).then(function(){_done();});");
  assert.notEqual(old, JS, 'the mutation applied');
  const { urls } = await run(old);
  assert.equal(urls.filter((u) => /list_brands/.test(u)).length, 1);
});
