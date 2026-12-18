'use strict';
// Prime grid page + owner ad/stats panel ship behind KIL_FLAGS.primeUi (default OFF). OFF = no requests, no panel. ON = rendered from the three new tables, escaped.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const flags = R('assets/js/prime-flags.js'), grid = R('assets/js/pages/prime-grid.js'), owner = R('assets/js/pages/prime-owner.js');
const tick = () => new Promise((r) => setImmediate(r));

test('the flag file ships primeUi:true (kill switch = one word) and the pages load it', () => {
  const w = { KIL_FLAGS: undefined }; vm.runInNewContext(flags, { window: w });
  assert.strictEqual(w.KIL_FLAGS.primeUi, true);
  const wOff = { KIL_FLAGS: { primeUi: false } }; vm.runInNewContext(flags, { window: wOff }); assert.strictEqual(wOff.KIL_FLAGS.primeUi, false, 'a page-level override can switch it off');
  const w2 = {}; w2.KIL_FLAGS = { primeUi: true, other: 1 }; vm.runInNewContext(flags, { window: w2 });
  assert.strictEqual(w2.KIL_FLAGS.primeUi, true, 'a page-level override still wins');
  assert.ok(/prime-flags\.js/.test(R('prime-ranks/index.html')) && /prime-grid\.js/.test(R('prime-ranks/index.html')));
  assert.ok(/prime-flags\.js"><\/script>\s*<script src="\/assets\/js\/pages\/prime-owner\.js\?v=h[0-9a-f]{8}"/.test(R('profile.html')) || /prime-owner\.js/.test(R('profile.html')));
});
test('/prime-ranks is noindex, not in the sitemap, and says nothing about cannabis', () => {
  const h = R('prime-ranks/index.html');
  assert.match(h, /<meta name="robots" content="noindex"\/>/); assert.ok(!/prime-ranks/.test(R('sitemap.xml'))); assert.ok(!/cannabis|weed/i.test(h + grid + owner));
});
function gridRun(on, rowsBySlot) {
  const calls = []; const root = { innerHTML: '', querySelector: () => list };
  const list = { innerHTML: '' }; const q = { value: '', addEventListener: (_e, f) => { q.fire = f; } };
  const els = { primeRoot: root, primeList: list, primeQ: q };
  const ctx = { window: { KIL_FLAGS: { primeUi: on } }, document: { getElementById: (id) => els[id] || null }, encodeURIComponent, fetch: (u) => { calls.push(u); return Promise.resolve({ ok: true, json: () => Promise.resolve(u.includes('prime_slots') ? rowsBySlot : [{ slug: 'mine', display_name: '<b>Evil</b> Co' }]) }); } };
  vm.createContext(ctx); vm.runInContext(grid, ctx); return { calls, root, list, q };
}
test('flag OFF: the grid page makes no request and shows a neutral note', () => {
  const g = gridRun(false, []); assert.deepEqual(g.calls, []); assert.match(g.root.innerHTML, /not available yet/);
});
test('flag ON: ranks render with SPONSORED, open ranks show the grid price, names are escaped, bad slugs are dropped', async () => {
  const g = gridRun(true, [{ scope: 'county', region: 'Orange County, CA', rank: 1, profile_slug: 'mine' }, { scope: 'county', region: 'Orange County, CA', rank: 2, profile_slug: '"><script>' }]);
  await tick(); await tick(); await tick();
  const h = g.list.innerHTML;
  assert.match(h, /#1<\/b> <a href="\/profile\?slug=mine">&lt;b&gt;Evil&lt;\/b&gt; Co<\/a> <span class="pr-sp">SPONSORED/);
  assert.match(h, /#3<\/b> Open: \$800\/month or \$8,000\/year/); assert.match(h, /#5<\/b> Open: \$600\/month or \$6,000\/year/);
  assert.ok(!/<script/.test(h) && !/#2<\/b> <a/.test(h), 'a hostile slug never becomes a link');
  assert.ok(g.calls.some((u) => /prime_slots\?select=.*status=eq\.active/.test(u)));
});
test('owner panel: flag OFF is inert (does not even look for supabase); ON hides itself from non-owners; Prime gets the editor, others get the upsell', async () => {
  let touched = 0; const mk = (on, ownerRows, prime) => {
    const nodes = []; const doc = { readyState: 'complete', querySelector: () => ({ parentNode: { insertBefore: (el) => nodes.push(el) }, nextSibling: null }), getElementById: () => null, createElement: () => ({ style: {}, querySelectorAll: () => [] }), addEventListener() {} };
    const chain = (data) => { const c = { select: () => c, eq: () => c, limit: () => Promise.resolve({ data }), then: (f) => Promise.resolve({ data }).then(f) }; return c; };
    const sb = { auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'u' } } } }) }, from: (t) => chain(t === 'profile_owners' ? ownerRows : []), rpc: (n) => Promise.resolve({ data: n === 'is_prime' ? prime : [{ views: 3 }, { views: 4 }] }) };
    const w = { KIL_FLAGS: { primeUi: on }, get supabase() { touched++; return { createClient: () => sb }; } };
    vm.runInNewContext(owner, { window: w, document: doc, location: { search: '?slug=mine' }, URLSearchParams, encodeURIComponent }); return nodes;
  };
  mk(false, [{}], true); assert.strictEqual(touched, 0, 'OFF: supabase never touched');
  let n = mk(true, [], true); await tick(); await tick(); await tick(); assert.strictEqual(n.length, 0, 'not an owner: nothing mounted');
  n = mk(true, [{ profile_slug: 'mine' }], true); for (let i = 0; i < 8; i++) await tick(); assert.strictEqual(n.length, 1);
  assert.match(n[0].innerHTML, /last 30 days: <b>7<\/b>/); assert.match(n[0].innerHTML, /data-save="culture"/); assert.match(n[0].innerHTML, /SPONSORED/);
  n = mk(true, [{ profile_slug: 'mine' }], false); for (let i = 0; i < 8; i++) await tick(); assert.match(n[0].innerHTML, /Ad images are part of Prime/); assert.ok(!/data-save/.test(n[0].innerHTML));
});
test('ad saves use https-only checks and upsert on the (profile, placement) key', () => {
  assert.match(owner, /oursOk\(url\)/); assert.match(owner, /storage\/v1\/object\/public\/chat-images\//); assert.match(owner, /fileOk\(file\)/); assert.match(owner, /upload\(uid\+'\/ads\/'\+slug/); assert.ok(!/data-f="image" placeholder/.test(owner), 'no free-text image URL field'); assert.match(owner, /onConflict:'profile_slug,placement'/); assert.ok(!/innerHTML=[^;]*\.value/.test(owner));
});

test('state/county/city ranks, industry picker, state by arrangement, and a guarded fallback when the new columns are missing', async () => {
  const calls = [];
  const rows = [{ scope: 'state', region: 'CA', state: 'California', rank: 1, profile_slug: null, category: 'Venues' }, { scope: 'county', region: 'x', county: 'Orange County, CA', rank: 1, profile_slug: null }, { scope: 'city', region: 'x', city: 'Irvine, CA', rank: 2, profile_slug: null }];
  const list = { innerHTML: '' }, root = { innerHTML: '', querySelector: () => list }, q = { value: '', addEventListener() {} }, catEl = { value: '', addEventListener(_e, f) { catEl.fire = f; } };
  const els = { primeRoot: root, primeList: list, primeQ: q, primeCat: catEl };
  const ctx = { window: { KIL_FLAGS: { primeUi: true } }, document: { getElementById: (id) => els[id] || null }, encodeURIComponent, fetch: (u) => { calls.push(u); if (/,state,county,city,category/.test(u)) return Promise.resolve({ ok: false, status: 400, json: async () => ({}) }); return Promise.resolve({ ok: true, json: async () => (/prime_slots/.test(u) ? rows : []) }); } };
  vm.createContext(ctx); vm.runInContext(grid, ctx);
  for (let i = 0; i < 6; i++) await tick();
  assert.ok(calls.some((u) => /,state,county,city,category/.test(u)) && calls.some((u) => /prime_slots\?select=scope,region,rank,profile_slug&status/.test(u)), 'falls back to the old columns on a 400');
  assert.match(root.innerHTML, /id="primeCat"/); assert.match(root.innerHTML, /Marketing &amp; Media/);
  const h = list.innerHTML;
  assert.match(h, /California <small>State<\/small>/); assert.match(h, /#1<\/b> Open: by arrangement/); assert.match(h, /Orange County, CA <small>County<\/small>/); assert.match(h, /Irvine, CA <small>City<\/small>/);
  assert.ok(h.indexOf('>State<') < h.indexOf('>County<') && h.indexOf('>County<') < h.indexOf('>City<'));
  catEl.value = 'Brands'; catEl.fire(); assert.ok(!/>State</.test(list.innerHTML), 'a Venues-only state slot is hidden under Brands');
});
