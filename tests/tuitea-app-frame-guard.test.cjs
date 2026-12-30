// The TUITEA web app hosts the AI-app consent screen: it must be declared never-framed, and nothing here may frame it.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const ROOT = path.join(__dirname, "..");
test("_headers declares DENY + frame-ancestors 'none' for /app/tuitea/app/", () => {
  const h = fs.readFileSync(path.join(ROOT, "_headers"), "utf8");
  const i = h.indexOf("\n/app/tuitea/app/*");
  assert.ok(i > 0, "block present");
  const block = h.slice(i, i + 400);
  assert.match(block, /X-Frame-Options: DENY/);
  assert.match(block, /Content-Security-Policy: frame-ancestors 'none'/);
});
test("no page or script frames /app/tuitea/", () => {
  const files = cp.execSync('git ls-files "*.html" "*.js" "*.mjs"', { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean)
    .filter((f) => !/^app\/tuitea\//.test(f) && !/(^|\/)tests?\//.test(f) && !/\.test\./.test(f));
  const hits = [];
  for (const f of files) {
    const t = fs.readFileSync(path.join(ROOT, f), "utf8");
    if (/<iframe[^>]*src=["'][^"']*\/app\/tuitea/i.test(t) || /\.src\s*=\s*["'`][^"'`]*\/app\/tuitea/i.test(t)) hits.push(f);
  }
  assert.deepEqual(hits, []);
});
test("control: the frame matcher flags a framing page", () => {
  assert.ok(/<iframe[^>]*src=["'][^"']*\/app\/tuitea/i.test('<iframe src="/app/tuitea/app/"></iframe>'));
});
test("the rollout doc says NOT APPLIED", () => {
  assert.match(fs.readFileSync(path.join(ROOT, "docs/cloudflare/tuitea-app-frame-deny.md"), "utf8"), /NOT APPLIED/);
});
