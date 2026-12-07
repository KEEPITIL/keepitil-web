// Internal working notes must not ship in public page source (2026-12-03 live sweep D11: two "OPEN FOR GROK" HTML comments
// were readable in view-source on /organizer-fees). The open questions themselves are kept in docs/, which is not deployed.
// Run: node --test tests/no-internal-notes-shipped.test.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const ROOT = path.resolve(__dirname, "..");
const NOTE = /OPEN FOR GROK/;
// shipped = tracked .html outside the paths .github/pages-exclude.txt keeps out of the site (tests/, docs/, db/, supabase/, node_modules/)
const shipped = cp.execSync('git ls-files "*.html"', { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => f && !/^(tests|docs|db|supabase|node_modules)\//.test(f));
const hits = (files, read) => files.filter((f) => NOTE.test(read(f)));

test("no shipped .html contains an OPEN FOR GROK note", () => {
  assert.ok(shipped.length > 100 && shipped.includes("organizer-fees.html"), "the scan sees the site");
  assert.deepEqual(hits(shipped, (f) => fs.readFileSync(path.join(ROOT, f), "utf8")), []);
});
test("control: the scan flags a page that carries the note and passes one without it", () => {
  const pages = { "a.html": "<p>x</p><!-- OPEN FOR GROK: y -->", "b.html": "<p>x</p>" };
  assert.deepEqual(hits(Object.keys(pages), (f) => pages[f]), ["a.html"]);
});
