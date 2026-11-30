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

// app/findmyweed/ is the byte-identical drop-in of the find-my-weed repo (docs/fmw-dropin.md). Its claim wording is removed upstream in find-my-weed #559;
// this guard turns on with the drop-in PR that follows #559's merge.
test('app/findmyweed/ drop-in carries no claim prompt (turns on after the #559 drop-in)', { todo: 'find-my-weed #559 drop-in' }, () => {
  const bad = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(html|js)$/.test(e.name) && CLAIM.test(fs.readFileSync(p, 'utf8'))) bad.push(path.relative(ROOT, p)); } })(path.join(ROOT, 'app/findmyweed'));
  assert.deepEqual(bad, []);
});
