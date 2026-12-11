// The chat's canned answers must not state facts that stopped being true (2026-12-03 live sweep D8):
// hosts now sell tickets on KEEPITIL event pages, phones have no radio bar, and /brand/ is a 404.
// Run: node --test tests/ai-answers-current.test.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const AI = fs.readFileSync(path.join(ROOT, "assets/js/keepitil-ai.js"), "utf8");
// the text: '...' of the entry with the given id (both entry styles in the file: "id: 'x'," and "{ id:'x',")
function answer(src, id) {
  const at = src.search(new RegExp("\\bid:\\s*'" + id + "'"));
  if (at < 0) return null;
  const m = src.slice(at, at + 3000).match(/\btext:\s*'((?:[^'\\]|\\.)*)'/);
  return m ? m[1].replace(/\\'/g, "'") : null;
}
const stale = {
  tickets: (t) => /don't sell tickets|do not sell tickets/i.test(t) || !/5% \+ \$0\.50 service fee per order/.test(t) || !/link out to the seller/i.test(t),
  radio: (t) => /bottom of every page/.test(t) && !/phone/i.test(t),
};

test("tickets: KEEPITIL event pages sell tickets (5% + $0.50 per order); other listings link out", () => {
  const t = answer(AI, "tickets"); assert.ok(t, "tickets answer found");
  assert.equal(stale.tickets(t), false, t);
});
test("radio: the answer is true on phones as well as on computers", () => {
  const t = answer(AI, "radio"); assert.ok(t, "radio answer found");
  assert.equal(stale.radio(t), false, t);
});
test("no link to the dead /brand/ page; brand links open the Connect brands view, which exists", () => {
  assert.doesNotMatch(AI, /keepitil\.com\/brand\//);
  const urls = [...AI.matchAll(/url:\s*'([^']*kind=brand[^']*)'/g)].map((m) => m[1]);
  assert.equal(urls.length, 2, "both brand-directory links kept");
  for (const u of urls) assert.equal(u, "https://keepitil.com/connect/?kind=brand");
  assert.ok(fs.existsSync(path.join(ROOT, "connect/index.html")));
  assert.match(fs.readFileSync(path.join(ROOT, "assets/js/pages/connect-roster.js"), "utf8"), /get\('kind'\);\s*if\(_k && \['artist','brand','community','venue','event'\]/);
});
test("control: the old answers are flagged", () => {
  const old = "id: 'tickets', text: 'KEEPITIL is a discovery and community platform — we don\\'t sell tickets directly. For major festivals...',\n{ id:'radio', text:'KEEPITIL Radio is the player in the bar at the bottom of every page. Use the arrows.' }";
  assert.equal(stale.tickets(answer(old, "tickets")), true);
  assert.equal(stale.radio(answer(old, "radio")), true);
});
