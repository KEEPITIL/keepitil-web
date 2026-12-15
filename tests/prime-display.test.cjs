'use strict';
// SPONSORED chips + Prime ad slots. Run against the same row shapes the #643 PGlite proof produces (prime_slots: profile_slug; profile_ads: placement/image_url/link_url/alt). OFF = inert.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), src = R('assets/js/prime-display.js');
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
function el(attrs = {}) { const e = { attrs, style: {}, children: [], innerHTML: '', setAttribute(k, v) { e.attrs[k] = v; }, getAttribute: (k) => e.attrs[k] ?? null, appendChild(c) { e.children.push(c); }, querySelector: () => null, querySelectorAll: () => [] }; return e; }
function run(on, { slots = [], ads = [], cards = [], adEls = [] } = {}) {
  const calls = []; const grid = el(); grid.querySelectorAll = () => cards;
  const doc = { readyState: 'complete', getElementById: (id) => (id === 'grid' ? grid : null), createElement: () => el(), querySelectorAll: () => adEls, addEventListener() {} };
  const ctx = { window: { KIL_FLAGS: { primeUi: on } }, document: doc, encodeURIComponent, Math: Object.assign(Object.create(Math), { random: () => 0 }),
    fetch: (u) => { calls.push(u); return Promise.resolve({ ok: true, json: () => Promise.resolve(u.includes('prime_slots') ? slots : ads) }); } };
  vm.createContext(ctx); vm.runInContext(src, ctx); return { calls, grid };
}
const card = (href) => { const w = el(); const c = el({ href }); c.querySelector = (q) => (q === '.imgw' ? w : null); c.wrap = w; return c; };

test('OFF: no request and no change', async () => { const c = card('/profile?slug=acme'); const r = run(false, { slots: [{ profile_slug: 'acme' }], cards: [c], adEls: [el({ 'data-kil-ad': 'connect' })] }); await tick(); assert.deepEqual(r.calls, []); assert.equal(c.wrap.children.length, 0); });
test('ON: only cards of active Prime holders get a SPONSORED chip, once, and external/odd links never do', async () => {
  const a = card('/profile?slug=acme'), b = card('/profile?slug=nobody'), x = card('https://evil.example/profile?slug=acme'), y = card('/profile?slug=ACME');
  run(true, { slots: [{ profile_slug: 'acme' }], cards: [a, b, x, y] }); await tick();
  assert.equal(a.wrap.children.length, 1); assert.equal(a.wrap.children[0].textContent, 'SPONSORED'); assert.equal(b.wrap.children.length, 0); assert.equal(x.getAttribute('data-sp'), null); assert.equal(y.wrap.children.length, 1);
});
test('ON: ad slot renders one live ad with a SPONSORED label, rel=sponsored; non-https images and javascript: links are dropped', async () => {
  const slot = el({ 'data-kil-ad': 'discover' });
  run(true, { ads: [{ profile_slug: 'a', image_url: 'http://x.com/a.png', link_url: null, alt: 'bad' }, { profile_slug: 'b', image_url: 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/u/b.png?x=1&y=2', link_url: 'javascript:alert(1)', alt: '"><script>' }], adEls: [slot] }); await tick();
  assert.match(slot.innerHTML, /SPONSORED/); assert.match(slot.innerHTML, /src="https:\/\/ovmqtzjfpzrbzrlkxwgw\.supabase\.co\/storage\/v1\/object\/public\/chat-images\/u\/b\.png\?x=1&amp;y=2"/);
  assert.ok(!/<a /.test(slot.innerHTML), 'unsafe link not rendered'); assert.ok(!/<script/.test(slot.innerHTML)); assert.ok(!/http:\/\/x\.com/.test(slot.innerHTML));
  const s2 = el({ 'data-kil-ad': 'connect' }); run(true, { ads: [{ image_url: 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/u/c.png', link_url: 'https://example.com/go', alt: 'C' }], adEls: [s2] }); return tick().then(() => assert.match(s2.innerHTML, /<a href="https:\/\/example\.com\/go" target="_blank" rel="sponsored noopener">/));
});
test('an ad image on another host (even https) is never shown', async () => { const slot = el({ 'data-kil-ad': 'discover' }); run(true, { ads: [{ image_url: 'https://cdn.example.com/x.png', alt: 'x' }, { image_url: 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/../../x.png', alt: 'y' }], adEls: [slot] }); await tick(); assert.equal(slot.innerHTML, ''); });
test('placement is whitelisted before it reaches the query', async () => { const r = run(true, { adEls: [el({ 'data-kil-ad': 'x&select=*' })] }); await tick(); assert.ok(!r.calls.some((u) => u.includes('profile_ads'))); });
test('pages carry the flag file, the module and the two slots', () => {
  for (const f of ['index.html', 'connect/index.html']) { const h = R(f); assert.match(h, /prime-flags\.js(\?v=h[0-9a-f]{8})?"><\/script>\s*<script src="\/assets\/js\/prime-display\.js\?v=h[0-9a-f]{8}"/); }
  assert.match(R('index.html'), /data-kil-ad="discover"/); assert.match(R('connect/index.html'), /data-kil-ad="connect"/);
  assert.ok(!/cannabis|weed|service_role/i.test(src));
});

// ---- Prime-first ordering (rows shaped like the #643 prime_slots proof: profile_slug, scope, rank) ----
function runOrder(on, slots, hrefs) {
  const cards = hrefs.map((h) => { const c = card(h); c.id = h; return c; });
  const grid = el(); grid.children = cards.slice(); grid.appendChild = (c) => { const i = grid.children.indexOf(c); if (i > -1) grid.children.splice(i, 1); grid.children.push(c); }; grid.querySelectorAll = () => grid.children;
  const doc = { readyState: 'complete', getElementById: (id) => (id === 'grid' ? grid : null), createElement: () => el(), querySelectorAll: () => [], addEventListener() {} };
  const calls = []; const ctx = { window: { KIL_FLAGS: { primeUi: on } }, document: doc, encodeURIComponent, fetch: (u) => { calls.push(u); return Promise.resolve({ ok: true, json: () => Promise.resolve(slots) }); } };
  vm.createContext(ctx); vm.runInContext(src, ctx); return { grid, calls, order: () => grid.children.map((c) => c.id) };
}
const P = (n) => '/profile?slug=' + n;
test('ordering OFF: no request, order unchanged', async () => { const r = runOrder(false, [{ profile_slug: 'b', scope: 'county', rank: 1 }], [P('a'), P('b')]); await tick(); assert.deepEqual(r.calls, []); assert.deepEqual(r.order(), [P('a'), P('b')]); });
test('ordering ON: holders first by best rank (county before city at equal rank), the rest keep their order, a double holder counts once at its best rank', async () => {
  const slots = [{ profile_slug: 'c', scope: 'city', rank: 1 }, { profile_slug: 'b', scope: 'county', rank: 1 }, { profile_slug: 'e', scope: 'county', rank: 3 }, { profile_slug: 'e', scope: 'city', rank: 2 }, { profile_slug: 'zz', scope: 'county', rank: 9 }];
  const r = runOrder(true, slots, [P('a'), P('e'), P('b'), P('x'), P('c'), P('y')]); await tick();
  assert.deepEqual(r.order(), [P('b'), P('c'), P('e'), P('a'), P('x'), P('y')]);
});
test('ordering ON with no holders or no cards: nothing moves and nothing throws', async () => {
  let r = runOrder(true, [], [P('a'), P('b')]); await tick(); assert.deepEqual(r.order(), [P('a'), P('b')]);
  r = runOrder(true, [{ profile_slug: 'q', scope: 'city', rank: 2 }], [P('a'), P('b')]); await tick(); assert.deepEqual(r.order(), [P('a'), P('b')]);
});
test('ordering ON: only same-site profile links are reordered, and the fetch asks for scope and rank', async () => {
  const r = runOrder(true, [{ profile_slug: 'b', scope: 'county', rank: 1 }], ['https://evil.example/profile?slug=b', P('a'), P('b')]); await tick();
  assert.deepEqual(r.order(), [P('b'), 'https://evil.example/profile?slug=b', P('a')]); assert.ok(r.calls.some((u) => /prime_slots\?select=profile_slug,scope,rank&status=eq\.active/.test(u)));
});

test('ordering ON, state keys: at equal rank state goes before county before city; rank still wins over scope', async () => {
  const slots = [{ profile_slug: 'city1', scope: 'city', rank: 1 }, { profile_slug: 'cty1', scope: 'county', rank: 1 }, { profile_slug: 'st1', scope: 'state', rank: 1 }, { profile_slug: 'st3', scope: 'state', rank: 3 }, { profile_slug: 'city2', scope: 'city', rank: 2 }, { profile_slug: 'cty2', scope: 'county', rank: 2 }, { profile_slug: 'st2', scope: 'state', rank: 2 }];
  const r = runOrder(true, slots, [P('x'), P('st3'), P('city2'), P('city1'), P('y'), P('st2'), P('cty2'), P('cty1'), P('st1')]); await tick();
  assert.deepEqual(r.order(), ['st1', 'cty1', 'city1', 'st2', 'cty2', 'city2', 'st3'].map(P).concat([P('x'), P('y')]));
});
test('ordering ON: a profile holding a state #3 and a city #1 sorts at its best (city #1)', async () => {
  const r = runOrder(true, [{ profile_slug: 'm', scope: 'state', rank: 3 }, { profile_slug: 'm', scope: 'city', rank: 1 }, { profile_slug: 'n', scope: 'county', rank: 2 }], [P('n'), P('m')]); await tick();
  assert.deepEqual(r.order(), [P('m'), P('n')]);
});
