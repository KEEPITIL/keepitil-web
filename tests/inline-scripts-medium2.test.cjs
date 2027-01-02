// CSP migration (inline <script> step 5): create/, connect/, earn/ and 404.html have NO executable inline script. Each block moved VERBATIM, at the same position, to assets/js/pages/*.js;
// the sha256 of main's inline block is embedded. The detector ignores HTML comments (connect/index.html has a comment that mentions "<script src>" and would otherwise pair with a real block).
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), crypto = require("node:crypto");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const mask = (h) => h.replace(/<!--[\s\S]*?-->/g, (m) => " ".repeat(m.length));
const executableInline = (html) => [...mask(html).matchAll(/<script((?:\s[^>]*)?)>([\s\S]*?)<\/script>/g)].filter((m) => !/\ssrc\b/.test(m[1]) && !/type="(application\/(ld\+)?json|importmap|speculationrules)"/.test(m[1]));
const BLOCKS = [
{
"page": "connect/index.html",
// 2026-12-30 (Joe via KODE): Connect gets a Maps toggle (mapEntries / setMaps, beside the tabs; map UI in assets/js/pages/connect-map.js). Was 71933d5f…0fc5.
"file": "assets/js/pages/connect-roster.js",
// 2026-12-03 live sweep D10: artist cards and the Get Featured card now link the final URL with its trailing slash (artistHref(); tests/internal-links-final-url.test.cjs). Was b4e0ce3e…0879.
// 2026-12-11 (Joe via KODE): Connect gets an Events category (member-created published events, read from the same events row); the Events fetch + kind were added. Was aa4ccdd5…47e1.
// 2026-12-14 (instant-publish listings): Services tab + Venue/Services profile_meta rows on Connect. Was 054941e8…a5c9.
// 2026-12-14 (batch 1): Services stat on Connect. Was previous hash.
// 2026-12-18 (rendering truth): hero counts read a dash until every roster fetch settles, then an empty category is hidden. Was 811a640c…8196b.
// 2026-12-21 (Joe via KODE): Connect search folds accents on the query and the name+city+genre haystack (OSCARIN finds OSCARÍN); fold() + two lines in render(), test: assets/js/connect-search-accents.test.mjs. Was d6aa902d…e1c4.
// 2026-12-21 (Muse via KODE): first paint shows skeleton cards until the roster fetches settle (skels(), loading flag in render()) plus a 10 s settle fallback; test: assets/js/connect-loading-state.test.mjs. Was 1a3e7407…e5c1.
// 2026-12-21 (KODE): hero stats layout-stable: an empty Brands/Venues stat is hidden from first paint (no dash that later vanishes); test: assets/js/connect-hero-stable.test.mjs. Was cb4a2028…6a28.
// 2026-12-21 (KODE): the rpc/list_brands call is gone (function absent on prod, 404 on every load); _pending 5 -> 4; test: assets/js/connect-no-list-brands.test.mjs. Was 578ae498…a29e.
// 2026-12-22 (Joe via KODE): four category tabs always show, hero count follows the tab, per-category empty state and search prompt; test: assets/js/connect-categories.test.mjs. Was 64a51ac6…10fc.
// 2026-12-22 (Echo #707 review): per-source loading/ok/failed state, Try again, capped Events count; test: assets/js/connect-source-states.test.mjs. Was 55bfc7ad…a4.
// 2026-12-22 17:40 (Joe via KODE): Connect is exactly Artists | Brands | Venues: Events loader, Events/Services tabs and stats removed; each load (retries too) has its own 10 s timeout. Was 87dbf1b4…bcb.
// 2026-12-22 (Joe via KODE, admin PR 2): the profile_meta read also matches the real prod values editorial_brand/organizer/venue and entity_category brand/organizer, so Brands and Venues fill; test: assets/js/connect-venue-services.test.mjs. Was a9b73b42…08c0.
"hash": "d6337f16668505831457d14c5856646a6e4504fb32f42398a7866019b80e34f9" /* 2026-12-31 usability batch 1: ?view=maps also scrolls to the map. Was cc32510c */
},
{
"page": "earn/index.html",
"file": "assets/js/pages/earn-scroll.js",
"hash": "db51e77ef728d35c11f1967abfe612068d631b52dc92ac9227cfb4e3d7cddd38"
},
{
"page": "earn/index.html",
"file": "assets/js/pages/earn-layout.js",
"hash": "2863bc88001a5cf2ee2fb4d95f5ebfd4056a9a45b19a8f942cc64b534989779a"
},
{
"page": "earn/index.html",
"file": "assets/js/pages/earn-main.js",
// 2026-12-05 Joe: creator rewards removed from /earn (competitions rail, Rewards chip key, REWARDS info row; assets/js/creator-rewards-removed.test.mjs). Was 3dec1077…6964.
"hash": "510b39806b483ef9cb53fa0d670c603f6fe75f0e54429248cd0c2bf2160e69b6"
},
{
"page": "404.html",
"file": "assets/js/pages/404-router.js",
"hash": "f060ebab8f355371d0bb76445f9e48c5a7f717150e06357fc9783f33906d2a5a"
},
{
"page": "404.html",
"file": "assets/js/pages/404-reveal.js",
// 2026-12-18: the FMW panel was removed from 404.html, so the reveal script only ever shows #fourohfour.
"hash": "c09b07304e13a16ef63ba15ab61b131873ead4ecbe7483c8857ed2dce86386d4"
}
];   // [page, file, sha256 of main's inline block (outer newlines trimmed)]
const body = (file) => read(file).replace(/^\/\*[\s\S]*?\*\/\n/, "").replace(/^\n+|\n+$/g, "");

test("control: the detector finds an executable inline block, ignores src / JSON blocks, and is not fooled by a comment that mentions <script src>", () => {
  assert.equal(executableInline("<script>x()</script>").length, 1);
  assert.equal(executableInline('<script src="/a.js"></script><script type="application/json">1</script>').length, 0);
  assert.equal(executableInline("<!-- it was inside the shell's\n <script src> element, where inline content is ignored -->\n<script>real()</script>").length, 1);
  assert.equal(executableInline("<!-- <script>commented()</script> -->").length, 0);
});
test("the four pages have no executable inline script; each moved script is referenced once, stamped, in the original order", () => {
  const pages = [...new Set(BLOCKS.map((b) => b.page))]; assert.equal(pages.length, 3); assert.deepEqual(executableInline(read("create/index.html")).map((m) => m[2].slice(0, 40)), [], "create/index.html");
  for (const p of pages) {
    const h = read(p); assert.deepEqual(executableInline(h).map((m) => m[2].slice(0, 40)), [], p);
    const mine = BLOCKS.filter((b) => b.page === p).map((b) => b.file);
    const order = [...mask(h).matchAll(/<script src="\/(assets\/js\/[\w\/-]+\.js)\?v=h[0-9a-f]{8}"><\/script>/g)].map((m) => m[1]).filter((f) => mine.includes(f));
    assert.deepEqual(order, mine, p);
  }
});
test("every moved script is byte-identical to the inline block it replaced; parses; cannot close its own <script>", () => {
  for (const { page, file, hash } of BLOCKS) { assert.equal(sha(body(file)), hash, page + " <- " + file); assert.doesNotThrow(() => new vm.Script(read(file)), file); assert.equal(/<\/script/i.test(read(file)), false, file); }
});
test("control: a changed byte is caught by the hash check", () => assert.notEqual(sha(body(BLOCKS[0].file) + " "), BLOCKS[0].hash));
test("404.html: the clean-URL router stays a parser-blocking external script in <head> (it redirects before the page draws) and the reveal script still comes after the page body", () => {
  const h = read("404.html");
  const r = h.indexOf("404-router.js"), rv = h.indexOf("404-reveal.js");
  assert.ok(r > 0 && r < h.indexOf("</head>"), "router in <head>"); assert.ok(rv > h.indexOf("<body"), "reveal script after the body starts");
  assert.doesNotMatch(h.match(/<script src="[^"]*404-router\.js[^"]*"[^>]*>/)[0], /\b(async|defer)\b/);
  assert.match(read("assets/js/pages/404-router.js"), /location\.replace\(/);   // 2026-12-04: the Find My Weed branch redirects to findmyweedapp.com instead of document.write-ing the old copy's 404
});
