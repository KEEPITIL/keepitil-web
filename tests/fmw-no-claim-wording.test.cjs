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
  const pages = ownFmwPages(); assert.ok(pages.length >= 2, 'control: the pages were found (explore + sample; the findmyweed.html stub was deleted 2026-12-04)');
  for (const f of pages) { const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); const m = CLAIM.exec(t); assert.equal(m, null, f + ' still says: ' + (m && t.slice(Math.max(0, m.index - 30), m.index + 50))); }
});

test('NEGATIVE CONTROL: the matcher catches every old wording, and leaves ordinary words alone', () => {
  for (const s of ['Claim this listing', 'Claim your free listing', 'Own this business? Claim it', '$300/mo — claim it', 'Claim a featured spot', 'claim now', 'Unclaimed listing — info', 'class="claim-band"', 'Claim listing']) assert.match(s, CLAIM, s);
  for (const s of ['No health claims.', 'disclaimer', 'List your business', '$300/mo — open spot', 'self.clients.claim()']) assert.doesNotMatch(s, CLAIM, s);
});

// Grok 11-29 18:50: cannabis prices come off keepitil.com (cannabis business lives on findmyweedapp.com). No findmyweed*.html carries a price or a Stripe buy link.
const PRICE = /\$\s?\d[\d,.]*\s*(?:\/|per\s+)?\s*(?:mo\b|month|yr\b|year)|\$\s?\d[\d,.]*\s*[\u00b7\u2022]|(?:1st|2nd|3rd|4th|5th)\s+\$\s?\d|buy\.stripe\.com|checkout\.stripe\.com|paid by rank/i;
const LIST_LINK = 'https://findmyweedapp.com/business/';

test('no findmyweed*.html carries "$.../mo" (or /yr, per month, rank prices) or a Stripe buy link', () => {
  for (const f of ownFmwPages()) { const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); const m = PRICE.exec(t); assert.equal(m, null, f + ' still prices: ' + (m && t.slice(Math.max(0, m.index - 20), m.index + 50))); }
});

test('the explore and sample pages point to ONE direct "List your business on Find My Weed" link (https://findmyweedapp.com/business/, no redirect)', () => {
  for (const f of ['findmyweed-explore.html', 'findmyweed-sample.html']) {
    const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(t.includes('<a class="btn" href="' + LIST_LINK + '">List your business on Find My Weed</a>') || t.includes('<a href="' + LIST_LINK + '">List your business on Find My Weed</a>'), f);
    assert.equal(t.split('>List your business on Find My Weed<').length - 1, 1, f + ': exactly one such link');
  }
});

test('NEGATIVE CONTROL: the price matcher catches every old price wording and leaves plain text alone', () => {
  for (const s of ['$300/mo \u2014 open spot', '$100/mo', 'Annual \u2014 $100/yr', 'Monthly \u2014 $10/mo', '$50 / month', '$10 per month', '1st $500 \u00b7 2nd $400', 'https://buy.stripe.com/00wf', 'Paid by rank: 1st', '5th $100 per month.']) assert.match(s, PRICE, s);
  for (const s of ['wholesale menu and pricing sit behind the license gate', 'List your business on Find My Weed', 'Santa Ana \u00b7 1.2 mi away', 'about 45 min', 'open from 9am to 10pm']) assert.doesNotMatch(s, PRICE, s);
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
