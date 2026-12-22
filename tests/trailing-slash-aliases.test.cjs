// Live walk KIL-W13 (2026-12-07): /about/ and /artists/ (with a trailing slash) answered 404.
// GitHub Pages cannot 301, so a page served at /x has no /x/ unless a folder stub exists (the privacy/ precedent) or the
// 404 router's CLEAN_URL_PAGES / SECTION list sends it on. This sweeps EVERY indexable top-level page, not just the two reported.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), exists = (f) => fs.existsSync(path.join(ROOT, f));

// Not content pages: the router itself, the homepage, a search-console file, and pages that only mean something with ?slug= / ?v=
// (/profile/<handle> and /venue/<slug> are the router's own two-segment forms; brand-listing is addressed by ?b=<slug> like venue by ?v=).
const NOT_PAGES = new Set(["404", "index", "google2957d72f5752f138", "profile", "venue", "brand-listing"]);
const STUBS = ["about", "artists", "business", "organizer-fees", "signup", "wifi-remote", "wifi-remote-privacy"];

function routerLists() {
  const r = read("assets/js/pages/404-router.js");
  const clean = JSON.parse(r.match(/CLEAN_URL_PAGES=(\[[^\]]*\])/)[1].replace(/'/g, '"'));
  const section = Object.keys(vm.runInNewContext("(" + r.match(/var SECTION=(\{[^}]*\})/)[1] + ")"));
  return { clean, section };
}
function indexable(page) { const m = read(page + ".html").match(/<meta name="robots" content="([^"]*)"/); return !m || !/noindex/.test(m[1]); }
function unresolved(hasStub) {
  const { clean, section } = routerLists();
  return fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f)).map((f) => f.slice(0, -5))
    .filter((p) => !NOT_PAGES.has(p) && indexable(p) && !hasStub(p) && !clean.includes(p) && !section.includes(p));
}

test("KIL-W13: every indexable top-level page also answers at /page/ (folder stub or router entry)", () => {
  assert.deepEqual(unresolved((p) => exists(p + "/index.html")), []);
});

test("NEGATIVE CONTROL: without the new stubs the sweep finds /about/ and /artists/ (the walk's two) and the others", () => {
  const miss = unresolved((p) => exists(p + "/index.html") && !STUBS.includes(p));
  for (const p of ["about", "artists"]) assert.ok(miss.includes(p), p);
  assert.deepEqual(miss.sort(), [...STUBS].sort());
});

test("each stub follows the privacy/ pattern: canonical + refresh + noindex,follow + the shared redirect, to a page that exists", () => {
  for (const p of STUBS) {
    const h = read(p + "/index.html"), to = "https://keepitil.com/" + p;
    assert.ok(exists(p + ".html"), p + ".html exists");
    assert.ok(h.includes('<link rel="canonical" href="' + to + '">'), p);
    assert.ok(h.includes('<meta http-equiv="refresh" content="0; url=' + to + '">'), p);
    assert.ok(h.includes('<meta name="robots" content="noindex, follow">'), p);
    assert.match(h, new RegExp('<script src="/assets/js/kil-redirect\\.js\\?v=h[0-9a-f]{8}" data-to="' + to.replace(/[.\/]/g, "\\$&") + '" data-keep="search,hash"></script>'), p);
    assert.equal([...h.matchAll(/<script(?![^>]*\ssrc=)[^>]*>/g)].length, 0, p + ": no inline script (CSP)");
    assert.ok(h.includes('<a href="' + to + '">'), p + ": a plain link for no-JS readers");
  }
});

test("the shared redirect sends /about/?x=1#y to /about?x=1#y (query and hash kept)", () => {
  const code = read("assets/js/kil-redirect.js"), calls = [];
  const loc = { search: "?x=1", hash: "#y", replace: (u) => calls.push(u) };
  const cs = { getAttribute: (k) => ({ "data-to": "https://keepitil.com/about", "data-keep": "search,hash" })[k] ?? null };
  vm.runInNewContext(code, { location: loc, document: { currentScript: cs } });
  assert.deepEqual(calls, ["https://keepitil.com/about?x=1#y"]);
});

test("no stub is listed in the sitemap (the canonical page is)", () => {
  const sm = read("sitemap.xml");
  for (const p of STUBS) assert.ok(!sm.includes("<loc>https://keepitil.com/" + p + "/</loc>"), p);
});
