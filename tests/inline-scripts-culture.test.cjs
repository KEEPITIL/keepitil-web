// CSP migration (inline <script> step 6): culture/index.html has NO executable inline script. Its 16 blocks moved VERBATIM, at the same positions, to assets/js/pages/culture-*.js;
// the sha256 of main's inline block is embedded. The detector ignores HTML comments.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), crypto = require("node:crypto");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const mask = (h) => h.replace(/<!--[\s\S]*?-->/g, (m) => " ".repeat(m.length));
const executableInline = (html) => [...mask(html).matchAll(/<script((?:\s[^>]*)?)>([\s\S]*?)<\/script>/g)].filter((m) => !/\ssrc\b/.test(m[1]) && !/type="(application\/(ld\+)?json|importmap|speculationrules)"/.test(m[1]));
const BLOCKS = [
{
"file": "assets/js/pages/culture-head-snap.js",
"hash": "30173079412f4a7ec3c7c8a82b81b4608b6aef39c32767646d1882ad4716cd42"
},
{
"file": "assets/js/pages/culture-head-warm.js",
"hash": "4f36752c7567e2329a0095e19920d451d5f6c1b79a4884b0cd913d4db4c38b61"
},
{
"file": "assets/js/pages/culture-feed-removed.js",
"hash": "ec2481d38ffa6cc77c1c913239446c0e72fe2b3dd6f8eeb5df2bd2fe2a8fb6cb"
},
{
"file": "assets/js/pages/culture-tpl.js",
"hash": "9ed230c4abeeb89767ccf6e402151d178a0363781d0b867296c973dd6f0ab953"
},
{
"file": "assets/js/pages/culture-community.js",
"hash": "7d1bf6216a47519ebc7f5ed489b2ecd79d580985f3701087a13ad2caacfc2d2d"
},
{
"file": "assets/js/pages/culture-mobile.js",
"hash": "d533de80f39215971b0dc2b4a88512166ba723b21d9bf0ef58b391b756e0e725"
},
{
"file": "assets/js/pages/culture-feed-gate.js",
"hash": "df8f7cdde51e7491ed3afc916ac49641fb26baa9a010f5d224c16633520d809a"
},
{
"file": "assets/js/pages/culture-sidebar.js",
"hash": "3a8722b7b534374b5f94b3aaa505ecd2e93ab2934ead4cdf0a67946668948396"
},
{
"file": "assets/js/pages/culture-supabase-cfg.js",
"hash": "2ca567d4d06b50f0e119504ab365e220651863f7b4c36214a82fa91042c1e630"
},
{
"file": "assets/js/pages/culture-kildebug.js",
"hash": "0360a29c6fff553572fc3a4943f1122821417ca77530e9bad3a7a83c4c3ee3f5"
},
{
"file": "assets/js/pages/culture-discovery.js",
"hash": "d01f9f978780f1cf5d680d696871ec2771702d488922df2a3eec5470020237e4"
},
{
"file": "assets/js/pages/culture-article.js",
"hash": "b86be28d645244d508ece3c487cad23586f4b1a6fdf8a99acf053213e8315e97"
},
{
"file": "assets/js/pages/culture-landing.js",
"hash": "a6e563ffe7c907296d50c119e8965e8f3c2708bcffd6538d7f28d5acd960eab5"
},
{
"file": "assets/js/pages/culture-month.js",
"hash": "f07e9d09ed2c751ea181c1ca3c96c26c0fdd0353390190e14f65ac8737481cfc"
},
{
"file": "assets/js/pages/culture-footer.js",
"hash": "f513421c23042ecc31a05d46fd498499d0abc07f7703248fc997c1369d26b21a"
},
{
"file": "assets/js/pages/culture-autoadvance.js",
"hash": "3c01d0f9c3718a9a2f319b4cef4608ae41fb1e369a9d5395b41334a453e0868a"
}
];   // [file, sha256 of main's inline block (outer newlines trimmed)], in page order
const body = (file) => read(file).replace(/^\/\*[\s\S]*?\*\/\n/, "").replace(/^\n+|\n+$/g, "");

test("control: the detector finds an executable inline block and ignores src / JSON blocks / comments", () => {
  assert.equal(executableInline("<script>x()</script>").length, 1);
  assert.equal(executableInline('<script src="/a.js"></script><script type="application/json">1</script><!-- <script>c()</script> -->').length, 0);
});
test("culture/index.html: no executable inline script; the 16 scripts are referenced once each, stamped, in the original order", () => {
  const h = read("culture/index.html"); assert.equal(BLOCKS.length, 16);
  assert.deepEqual(executableInline(h).map((m) => m[2].slice(0, 40)), []);
  const mine = BLOCKS.map((b) => b.file);
  /* NEW code that was never an inline block is listed here on purpose, so the pin keeps guarding the 16 moved blocks: culture-browse.js (Joe 12-21, Videos/Shorts/Articles layout) has its own tests in assets/js/culture-browse.test.mjs. */
  const ADDED = ["assets/js/pages/culture-browse.js"];
  const order = [...mask(h).matchAll(/<script src="\/(assets\/js\/pages\/culture-[\w-]+\.js)\?v=h[0-9a-f]{8}"><\/script>/g)].map((m) => m[1]).filter((f) => !ADDED.includes(f));
  assert.deepEqual(order, mine);
});
test("every moved script is byte-identical to the inline block it replaced; parses; cannot close its own <script>", () => {
  for (const { file, hash } of BLOCKS) { assert.equal(sha(body(file)), hash, file); assert.doesNotThrow(() => new vm.Script(read(file)), file); assert.equal(/<\/script/i.test(read(file)), false, file); }
});
test("control: a changed byte is caught by the hash check", () => assert.notEqual(sha(body(BLOCKS[3].file) + " "), BLOCKS[3].hash));
test("the two <head> scripts (landing no-snap, video warm-up) still run before any body markup, and the delegated-actions loader still precedes the script that registers its allow-list", () => {
  const h = read("culture/index.html"), head = h.slice(0, h.indexOf("</head>"));
  assert.ok(head.includes("culture-head-snap.js") && head.includes("culture-head-warm.js"));
  assert.ok(h.indexOf("/assets/js/kil-actions.js") < h.indexOf("culture-feed-removed.js"), "kil-actions.js before the script that calls KilActions.allow");
  assert.match(read("assets/js/pages/culture-feed-removed.js"), /KilActions\.allow\(/);
});
