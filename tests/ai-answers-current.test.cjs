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

// 2026-12-13: the chat widget and its canned answers were removed (Founder: "Remove that chat icon everywhere for AI
// chat"). What stays pinned: no answer text survives in keepitil-ai.js, and no stale claim or dead /brand/ link with it.
test("the canned answers are gone with the chat widget", () => {
  assert.equal(answer(AI, "tickets"), null);
  assert.equal(answer(AI, "radio"), null);
  assert.doesNotMatch(AI, /keepitil\.com\/brand\//);
  assert.doesNotMatch(AI, /don't sell tickets|do not sell tickets/i);
});
test("control: the old answers are flagged", () => {
  const old = "id: 'tickets', text: 'KEEPITIL is a discovery and community platform — we don\\'t sell tickets directly. For major festivals...',\n{ id:'radio', text:'KEEPITIL Radio is the player in the bar at the bottom of every page. Use the arrows.' }";
  assert.equal(stale.tickets(answer(old, "tickets")), true);
  assert.equal(stale.radio(answer(old, "radio")), true);
});
