// Live walk KIL-W03 (2026-12-07): on /about the findmyweedapp.com link used the browser's default blue (#0000ee) on the dark page, 2.05:1.
// It now uses the page's own link green (the footer links' color), which is far above 4.5:1.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { SKIP, measure, ROOT } = require('./helpers/chrome-measure.cjs');
const page = fs.readFileSync(path.join(ROOT, 'about.html'), 'utf8');
const lum = (hex) => { const c = hex.replace('#', '').match(/../g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const root = (name) => new RegExp('--' + name + ':(#[0-9a-fA-F]{6})').exec(page)[1];

test('the Find My Weed link takes the page link green, and green on the page background is at least 4.5:1', () => {
  assert.match(page, /\.fmw-note a\{color:var\(--green\);text-decoration:underline\}/);
  assert.ok(ratio(root('green'), root('bg')) >= 4.5, ratio(root('green'), root('bg')).toFixed(2));
});
test('NEGATIVE CONTROL: the default link blue on this background is the 2.05:1 the walk reported', () => {
  assert.equal(ratio('#0000ee', root('bg')).toFixed(2), '2.05');
});
test('every unclassed link in the page body has a color rule (only .fmw-note and the footer have unclassed links)', () => {
  const body = page.slice(page.indexOf('<body'));
  const unclassed = [...body.matchAll(/<(p|footer|div|section)[^>]*class="([^"]*)"[^>]*>(?:(?!<\/\1>)[\s\S])*?<a (?!class=)/g)].map((m) => m[2]);
  assert.ok(unclassed.includes('fmw-note'), 'the scan finds the Find My Weed note: ' + unclassed);
  for (const c of unclassed) assert.match(page, new RegExp('\\.' + c.split(' ')[0] + ' a\\{color:'), c);
});

const PROBE = `(() => { const a = document.querySelector('.fmw-note a'), bg = getComputedStyle(document.body).backgroundColor, fg = getComputedStyle(a).color;
  const rgb = (s) => s.match(/\\d+/g).slice(0, 3).map(Number), L = (c) => { const v = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const [p, q] = [L(rgb(fg)), L(rgb(bg))].sort((x, y) => y - x); return { fg, ratio: (p + 0.05) / (q + 0.05) }; })()`;
test('real Chrome: the rendered link color on the rendered background is at least 4.5:1', { skip: SKIP, timeout: 120000 }, async () => {
  const r = await measure('/about', 1280, PROBE);
  assert.ok(r.ratio >= 4.5, JSON.stringify(r));
});
test('NEGATIVE CONTROL (real Chrome): without the rule the link renders default blue at about 2:1', { skip: SKIP, timeout: 120000 }, async () => {
  const unfixed = page.replace(/\n\.fmw-note a\{[^\n]*/, ''); assert.notEqual(unfixed, page);
  const r = await measure('/about', 1280, PROBE, { overlays: { '/about.html': unfixed } });
  assert.ok(r.ratio < 4.5, JSON.stringify(r));
});
