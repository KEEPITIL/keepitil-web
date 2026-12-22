// 12-20 live walk: Cloudflare Web Analytics (cookieless, injected at the edge) loads before the cookie choice, so the banner must not say
// "nothing loads" and privacy.html must disclose it. This pins the true wording.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the consent banner does not claim nothing loads before the choice", () => {
  const s = read("keepitil-shell.js");
  const m = s.match(/createTextNode\(.(Can KEEPITIL use[^']*)'\)/); assert.ok(m, "banner text found");
  assert.doesNotMatch(m[1], /nothing loads/i);
  assert.match(s, /Non-essential cookies and tracking wait for your choice\./);
  assert.match(s, /Google Analytics and Microsoft Clarity/);
});

test("privacy.html discloses Cloudflare Web Analytics as cookieless, no personal data, aggregate page views", () => {
  const h = read("privacy.html").replace(/<!--[\s\S]*?-->/g, "");
  assert.match(h, /Cloudflare Web Analytics, which is cookieless, uses no personal data and counts page views in aggregate/);
  assert.match(h, /Google\/Microsoft for analytics only if you accept/);
});
