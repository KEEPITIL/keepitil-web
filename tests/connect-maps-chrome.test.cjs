// Real-Chrome check of Connect Maps at phone width (opt-in: KIL_CHROME=<chrome binary> node --test tests/connect-maps-chrome.test.cjs).
// The Supabase reads are answered by a fetch stub installed before the page loads, so the test needs no network for data; map tiles come from a local mock image here.
const test = require('node:test'), assert = require('node:assert/strict');
const { measure, SKIP } = require('./helpers/chrome-measure.cjs');

const STUB = `(() => {
  window.__KIL_MAP_TILES = '/tests/fixtures/map-tile.svg?{z}/{x}/{y}';   /* mock tiles: this test never asks the live OpenStreetMap tile server */
  const now = Date.now(), iso = (ms) => new Date(now + ms).toISOString();
  const J = (b) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(b), text: () => Promise.resolve(JSON.stringify(b)) });
  const real = window.fetch;
  window.fetch = function (u, o) {
    u = String(u);
    if (u.indexOf('ovmqtzjfpzrbzrlkxwgw.supabase.co/rest/v1/') < 0) return real.apply(this, arguments);
    if (u.indexOf('/blog_articles') > 0) return J([1,2,3].map((i) => ({ artist_slug: 'gg-' + i, artist_name: 'Grove Artist ' + i, artist_city: 'Garden Grove, CA', artist_genre: 'house', artist_avatar: '' })).concat([{ artist_slug: 'nowhere', artist_name: 'No Location', artist_city: '', artist_genre: 'house' }]));
    if (u.indexOf('/venues') > 0) return J([{ slug: 'the-club', name: 'The Club', city: 'Los Angeles', cover_url: '' }]);
    if (u.indexOf('/events') > 0) return J([
      { id: 1, slug: 'tonight-show', title: 'Tonight Show', venue: 'The Club', city: 'Los Angeles', state: 'CA', starts_at: iso(2 * 3600e3), ends_at: null, tz: 'America/Los_Angeles', cover_url: '', source_url: 'https://seatgeek.com/tonight-show' },
      { id: 2, slug: 'week-show', title: 'Week Show', venue: 'Barn', city: 'Austin', state: 'TX', starts_at: iso(3 * 86400e3), ends_at: null, tz: 'America/Chicago', cover_url: '', source_url: null }]);
    return J([]);
  };
})();`;

test('Maps at 375px, touch: opens, clusters merge with a count and zoom in on tap, a pin opens a card with a link, no overflow', { skip: SKIP, timeout: 120000 }, async () => {
  const r = await measure('/connect/', 375, async ({ evaluate, send }) => {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
    await send('Page.reload', {});
    await new Promise((x) => setTimeout(x, 2500));
    const q = (e) => evaluate(e);
    await q("(()=>{var c=document.getElementById('kil-consent'); if(c) c.remove(); return 1;})()");
    const before = await q("({vis: getComputedStyle(document.getElementById('grid')).display, sec: document.getElementById('mapSec').hidden})");
    await q("document.querySelector('#seg [data-k=maps]').click()");
    for (let i = 0; i < 40 && !(await q("document.querySelectorAll('.kmp-icon').length > 0")); i++) await new Promise((x) => setTimeout(x, 250));
    const open = await q("({pressed: document.querySelector('#seg [data-k=maps]').classList.contains('on') ? 'true' : 'false', grid: getComputedStyle(document.getElementById('grid')).display, sec: document.getElementById('mapSec').hidden, icons: document.querySelectorAll('.kmp-icon').length, note: document.getElementById('mapNote').textContent, w: document.documentElement.scrollWidth, pins: KilConnectMap._pins().map(p => p.name + '|' + p.kind + '|' + p.badges.join(','))})");
    const clusters = await q("[...document.querySelectorAll('.mp.cl .mp-ct')].map(e => +e.textContent)");
    // tapping a counted bubble zooms the map in (or, for pins on one spot, lists them in the card)
    const z0 = await q('KilConnectMap._zoom()');
    await q("(()=>{var c=document.querySelector('.mp.cl'); if(c) c.parentNode.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 1;})()");
    await new Promise((x) => setTimeout(x, 1200));
    const z1 = await q('KilConnectMap._zoom()');
    // tap a single pin
    await q("(()=>{var p=[...document.querySelectorAll('.mp')].find(e=>!e.classList.contains('cl')); if(p) p.parentNode.dispatchEvent(new MouseEvent('click',{bubbles:true})); return 1;})()");
    await new Promise((x) => setTimeout(x, 400));
    const card = await q("({hidden: document.getElementById('mapCard').hidden, links: [...document.querySelectorAll('#mapCard a.mc-go')].map(a => a.getAttribute('href')), names: [...document.querySelectorAll('#mapCard .mc-nm')].map(e => e.textContent), badges: [...document.querySelectorAll('.mp-bd')].map(e => e.textContent)})");
    await q("document.querySelector('#seg [data-k=venue]').click()");
    const off = await q("({pressed: document.querySelector('#seg [data-k=maps]').classList.contains('on') ? 'true' : 'false', sec: document.getElementById('mapSec').hidden, grid: getComputedStyle(document.getElementById('grid')).display})");
    return { before, open, clusters, z0, z1, card, off };
  }, { height: 812, touch: true, settleMs: 1500 });
  assert.equal(r.before.sec, true); assert.notEqual(r.before.vis, 'none');
  assert.equal(r.open.pressed, 'true'); assert.equal(r.open.grid, 'none'); assert.equal(r.open.sec, false);
  assert.ok(r.open.icons >= 1, 'bubbles drawn');
  assert.ok(r.open.w <= 375, 'no horizontal overflow at 375px: ' + r.open.w);
  assert.deepEqual(r.open.pins.filter((p) => /^(Tonight Show|Week Show)/.test(p)).sort(), ['Tonight Show|event|Tonight,Tickets link', 'Week Show|event|This week']);
  assert.ok(r.open.pins.some((p) => p.startsWith('The Club|venue|Tonight')), 'a venue with a real event tonight carries the badge');
  assert.ok(!r.open.pins.some((p) => p.startsWith('No Location')), 'no saved location, no pin');
  assert.match(r.open.note, /listings on the map · 1 without a location yet/);
  assert.ok(r.clusters.length >= 1 && r.clusters.every((n) => n >= 2), 'nearby pins merged into counted bubbles: ' + r.clusters);
  assert.ok(r.z1 > r.z0, 'tapping a bubble zooms in: ' + r.z0 + ' -> ' + r.z1);
  assert.equal(r.card.hidden, false); assert.ok(r.card.links.length >= 1 && r.card.links.every((h) => /^\/(venue\?v=|event\?e=|article\/artist\/)/.test(h)), JSON.stringify(r.card.links));
  assert.equal(r.off.pressed, 'false'); assert.equal(r.off.sec, true); assert.notEqual(r.off.grid, 'none');
});

test('Maps tab at 320px and 375px, touch: Artists | Brands | Venues | Maps on one row, none clipped, no page overflow; Maps opens the map', { skip: SKIP, timeout: 120000 }, async () => {
  for (const W of [320, 375]) {
    const r = await measure('/connect/', W, async ({ evaluate, send }) => {
      await send('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
      await send('Page.reload', {});
      await new Promise((x) => setTimeout(x, 2500));
      await evaluate("document.querySelector('#seg [data-k=maps]').click()");
      for (let i = 0; i < 40 && !(await evaluate("document.querySelectorAll('.kmp-icon').length > 0")); i++) await new Promise((x) => setTimeout(x, 250));
      return evaluate(`(() => { const s = document.getElementById('seg'), sr = s.getBoundingClientRect();
        const b = [...s.children].map((e) => { const r = e.getBoundingClientRect(); return { k: e.dataset.k, top: Math.round(r.top), l: r.left, r: r.right, clipped: e.scrollWidth > e.clientWidth + 1, on: e.classList.contains('on') }; });
        return { b, segL: sr.left, segR: sr.right, segScroll: s.scrollWidth - s.clientWidth, docW: document.documentElement.scrollWidth, sec: document.getElementById('mapSec').hidden }; })()`);
    }, { height: 700, touch: true, settleMs: 1500 });
    assert.deepEqual(r.b.map((x) => x.k), ['artist', 'brand', 'venue', 'maps'], W);
    assert.equal(new Set(r.b.map((x) => x.top)).size, 1, W + 'px: one row');
    assert.ok(r.b.every((x) => x.l >= r.segL - 0.5 && x.r <= r.segR + 0.5 && !x.clipped), W + 'px: every option inside the bar, label not clipped: ' + JSON.stringify(r.b));
    assert.ok(r.segScroll <= 1, W + 'px: the bar does not scroll'); assert.ok(r.docW <= W, W + 'px: no page overflow (' + r.docW + ')');
    assert.deepEqual(r.b.filter((x) => x.on).map((x) => x.k), ['maps']); assert.equal(r.sec, false);
  }
});
