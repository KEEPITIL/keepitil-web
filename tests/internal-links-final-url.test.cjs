// Internal links must point at the final URL. A link to /support when only support/index.html exists costs a 301 hop to /support/
// (2026-12-03 live sweep D10: Connect artist cards, Get Featured, "Back to Connect", keepitil.com/support).
// /terms is fine without a slash: terms.html exists and GitHub Pages serves foo.html before redirecting to foo/.
// Run: node --test tests/internal-links-final-url.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const FILES = ["connect/index.html", "connect/get-featured/index.html", "organizer-fees.html", "refund.html", "assets/js/pages/connect-roster.js"];

// a path that is a directory (has index.html) and is not also a .html file redirects when the slash is missing
function redirects(href, root = ROOT) {
  const p = href.split("#")[0].split("?")[0];
  if (!p.startsWith("/") || p.startsWith("//") || p.endsWith("/") || /\.[a-z0-9]+$/i.test(p)) return false;
  const rel = p.slice(1);
  return fs.existsSync(path.join(root, rel, "index.html")) && !fs.existsSync(path.join(root, rel + ".html"));
}
// hrefs in HTML attributes and in JS-built markup ('<a href="/x"' inside a string)
const hrefs = (src) => [...src.matchAll(/href=\\?["'](\/[^"'\\]*)/g)].map((m) => m[1]);

test("no internal href in the swept files lacks the trailing slash of a directory", () => {
  const bad = [];
  for (const f of FILES) for (const h of hrefs(read(f))) if (redirects(h)) bad.push(f + " -> " + h);
  assert.deepEqual(bad, []);
});

test("Connect artist cards built from article rows open /article/artist/<slug>/ (with or without a stored url)", () => {
  const src = read("assets/js/pages/connect-roster.js");
  const start = src.indexOf("function artistHref(");
  assert.ok(start >= 0, "artistHref() not found in connect-roster.js");
  let i = src.indexOf("{", start), d = 0;
  for (; i < src.length; i++) { if (src[i] === "{") d++; else if (src[i] === "}" && --d === 0) break; }
  const ctx = vm.createContext({});
  vm.runInContext(src.slice(start, i + 1) + "\nthis.f = artistHref;", ctx);
  assert.equal(ctx.f({ artist_slug: "elysium" }), "/article/artist/elysium/");
  assert.equal(ctx.f({ url: "/article/artist/elysium", artist_slug: "elysium" }), "/article/artist/elysium/");
  assert.equal(ctx.f({ url: "/article/artist/elysium/", artist_slug: "elysium" }), "/article/artist/elysium/");
  assert.equal(ctx.f({ url: "https://example.com/x" }), "https://example.com/x", "an external url is left alone");
  assert.ok(!redirects(ctx.f({ artist_slug: "elysium" })), "and the result is a final URL");
  assert.match(src, /var href = artistHref\(a\);/, "the article-row loop uses it");
});

test("control: the detector flags a slashless directory link and passes the fixed and .html-backed forms", () => {
  assert.ok(redirects("/support"));
  assert.ok(redirects("/article/artist/elysium"));
  assert.ok(redirects("/connect/get-featured?x=1"));
  assert.ok(!redirects("/support/"));
  assert.ok(!redirects("/terms"), "terms.html exists");
  assert.ok(!redirects("/assets/css/fonts.css"));
  assert.deepEqual(hrefs(`<a href="/support">x</a> '<a class="card" href="/connect/get-featured" a'`), ["/support", "/connect/get-featured"]);
});
