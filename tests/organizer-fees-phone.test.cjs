// Live walk KIL-W01 (2026-12-07): /organizer-fees at 390 had the worked-example fee tables 441px wide in a 350px box, cut mid-number, with "Buyer pays"
// off screen. Under 560px every fee table now stacks: one card per row, each amount on its own line beside its column name (data-label).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { SKIP, measure, ROOT } = require('./helpers/chrome-measure.cjs');
const page = fs.readFileSync(path.join(ROOT, 'organizer-fees.html'), 'utf8');
const tables = [...page.matchAll(/<table class="stack">([\s\S]*?)<\/table>/g)].map((m) => m[1]);

test('all three fee tables stack on phones, and every cell carries the name of its column', () => {
  assert.equal(tables.length, 3); assert.equal((page.match(/<table/g) || []).length, 3, 'no table left out');
  for (const t of tables) {
    const heads = [...t.matchAll(/<th>(.*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
    for (const row of t.matchAll(/<tr>((?:<td[^>]*>.*?<\/td>)+)<\/tr>/g)) {
      assert.deepEqual([...row[1].matchAll(/<td data-label="([^"]*)">/g)].map((m) => m[1]), heads);
    }
  }
  assert.match(page, /@media \(max-width:560px\)\{table\.stack,table\.stack tbody,table\.stack tr\{display:block;width:100%\}/);
  assert.match(page, /table\.stack td::before\{content:attr\(data-label\)/);
});

const PROBE = `(() => { const vw = document.documentElement.clientWidth, out = [];
  document.querySelectorAll('table.stack').forEach((t, i) => { const box = t.parentElement.getBoundingClientRect();
    const cut = [...t.querySelectorAll('td')].filter((td) => td.scrollWidth > td.clientWidth + 1 || td.getBoundingClientRect().right > Math.min(vw, box.right) + 1).map((td) => td.textContent);
    const buyer = [...t.querySelectorAll('td[data-label="Buyer pays"]')].map((td) => { const r = td.getBoundingClientRect(); return r.width > 0 && r.right <= vw + 1; });
    out.push({ i, tableW: Math.round(t.getBoundingClientRect().width), boxW: Math.round(box.width), cut, buyer }); });
  return { vw, pageW: document.documentElement.scrollWidth, out }; })()`;

test('real Chrome at 390: every table fits its box, no amount is cut, every "Buyer pays" amount is on screen', { skip: SKIP, timeout: 120000 }, async () => {
  const r = await measure('/organizer-fees', 390, PROBE);
  assert.ok(r.pageW <= r.vw, 'no sideways scroll: ' + r.pageW + ' > ' + r.vw);
  for (const t of r.out) { assert.ok(t.tableW <= t.boxW + 1, 'table ' + t.i + ' ' + t.tableW + 'px in ' + t.boxW + 'px'); assert.deepEqual(t.cut, [], 'table ' + t.i); }
  assert.deepEqual(r.out.flatMap((t) => t.buyer), [true, true, true, true, true, true]);
});

test('real Chrome at 1280: the tables stay ordinary tables (headers visible, one row per line)', { skip: SKIP, timeout: 120000 }, async () => {
  const r = await measure('/organizer-fees', 1280, `[...document.querySelectorAll('table.stack')].map((t) => getComputedStyle(t.querySelector('thead')).position + '/' + getComputedStyle(t.querySelector('tr')).display)`);
  assert.deepEqual(r, ['static/table-row', 'static/table-row', 'static/table-row']);
});

test('NEGATIVE CONTROL (real Chrome at 390): with the stacking rule cut, the worked examples overflow their box again', { skip: SKIP, timeout: 120000 }, async () => {
  const unfixed = page.replace(/@media \(max-width:560px\)\{table\.stack[^\n]*\n/, '');
  assert.notEqual(unfixed, page);
  const r = await measure('/organizer-fees', 390, PROBE, { overlays: { '/organizer-fees.html': unfixed } });
  assert.ok(r.out.some((t) => t.tableW > t.boxW + 1 || t.cut.length), JSON.stringify(r.out.map((t) => [t.tableW, t.boxW])));
});
