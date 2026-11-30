// Joe 11-29 17:59: "Remove all 'claim this listing'". Find My Weed pages that keepitil-web itself owns carry no claim prompt.
// Run: node --test tests/fmw-no-claim-wording.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
// "claim this/your/my/the (free) listing/business/spot", "claim it", "claim now", "claim a (featured) listing/spot"
const CLAIM = /\bclaim(?:ed)?\s+(?:this|your|my|the|a|it\b|now\b)|\bclaim\s+(?:free\s+)?listing|\bclaim[\s-]band|unclaimed listing/i;

function ownFmwPages() { return fs.readdirSync(ROOT).filter((f) => /^findmyweed.*\.html$/.test(f)); }

test('keepitil-web\'s own Find My Weed pages (findmyweed*.html) carry no "claim" prompt', () => {
  const pages = ownFmwPages(); assert.ok(pages.length >= 3, 'control: the pages were found');
  for (const f of pages) { const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); const m = CLAIM.exec(t); assert.equal(m, null, f + ' still says: ' + (m && t.slice(Math.max(0, m.index - 30), m.index + 50))); }
});

test('NEGATIVE CONTROL: the matcher catches every old wording, and leaves ordinary words alone', () => {
  for (const s of ['Claim this listing', 'Claim your free listing', 'Own this business? Claim it', '$300/mo — claim it', 'Claim a featured spot', 'claim now', 'Unclaimed listing — info', 'class="claim-band"', 'Claim listing']) assert.match(s, CLAIM, s);
  for (const s of ['No health claims.', 'disclaimer', 'List your business', '$300/mo — open spot', 'self.clients.claim()']) assert.doesNotMatch(s, CLAIM, s);
});

// app/findmyweed/ is the byte-identical drop-in of the find-my-weed repo (docs/fmw-dropin.md); its claim wording was removed upstream in find-my-weed #559.
// Only what a visitor can read counts: comments are stripped, and the old CSS class name "claim-band" (a selector, not text) is allowed.
const VISIBLE_CLAIM = new RegExp(CLAIM.source.replace('|\\bclaim[\\s-]band', ''), 'i');
function stripComments(name, t) { return /\.html$/.test(name) ? t.replace(/<!--[\s\S]*?-->/g, '') : t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1'); }
test('app/findmyweed/ drop-in carries no claim prompt (visible text, comments ignored)', () => {
  const bad = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(html|js)$/.test(e.name) && VISIBLE_CLAIM.test(stripComments(e.name, fs.readFileSync(p, 'utf8')))) bad.push(path.relative(ROOT, p)); } })(path.join(ROOT, 'app/findmyweed'));
  assert.deepEqual(bad, []);
});
test('NEGATIVE CONTROL (drop-in matcher): a claim in a string or in markup is caught; the same words in a comment, and the class name claim-band, are not', () => {
  for (const [n, t] of [['a.js', "copy = { acctClaim: 'Own this business? Claim it' }"], ['a.js', "var x = 'Claim this listing';"], ['a.html', '<a>Claim your free listing</a>'], ['a.html', '<p>Unclaimed listing</p>']]) assert.match(stripComments(n, t), VISIBLE_CLAIM, t);
  for (const [n, t] of [['a.js', "// the listing page's \"Claim this listing\"\nvar a = 1;"], ['a.js', '/* Claim it */ var a = 1;'], ['a.html', '<!-- Claim your listing --><p>List your business</p>'], ['a.html', '<section class="claim-band"><h2>List your business</h2></section>'], ['a.js', 'self.clients.claim()']]) assert.doesNotMatch(stripComments(n, t), VISIBLE_CLAIM, t);
});
