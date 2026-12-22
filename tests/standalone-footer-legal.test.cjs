// Pages outside the shared shell footer still need Terms and Privacy in their own footer (2026-12-03 live sweep D14:
// /games/ and /connect/get-featured/, which collects name, email, phone and photos). Same tab, site paths.
// Run: node --test tests/standalone-footer-legal.test.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM } = require("jsdom");
const ROOT = path.resolve(__dirname, "..");
const legal = (html) => {
  const f = new JSDOM(html).window.document.querySelector("footer");
  if (!f) return [];
  return [...f.querySelectorAll("a")].filter((a) => !a.getAttribute("target")).map((a) => a.getAttribute("href")).filter((h) => h === "/terms" || h === "/privacy").sort();
};
for (const f of ["games/index.html", "connect/get-featured/index.html"]) {
  test(f + " footer links Terms and Privacy", () => assert.deepEqual(legal(fs.readFileSync(path.join(ROOT, f), "utf8")), ["/privacy", "/terms"]));
}
test("control: a footer without them, or with them only in a new tab, fails", () => {
  assert.deepEqual(legal('<footer>© KEEPITIL · <a href="/">keepitil.com</a></footer>'), []);
  assert.deepEqual(legal('<footer><a href="/terms" target="_blank">T</a><a href="/privacy">P</a></footer>'), ["/privacy"]);
});
