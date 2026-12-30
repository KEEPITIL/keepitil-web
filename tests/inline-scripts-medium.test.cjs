// CSP migration (inline <script> step 4): nine medium pages have NO executable inline script. Each page's block moved VERBATIM to an external file at the same position;
// the sha256 of main's inline block is embedded here. settings.html reuses the shared head theme-init file (byte-identical block).
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), crypto = require("node:crypto");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const executableInline = (html) => [...html.matchAll(/<script((?:\s[^>]*)?)>([\s\S]*?)<\/script>/g)].filter((m) => !/\ssrc=/.test(m[1]) && !/type="(application\/(ld\+)?json|importmap|speculationrules)"/.test(m[1]));
const BLOCKS = [
{
"page": "settings.html",
"file": "assets/js/kil-theme-init.js",
"hash": "5c5c3c18d65667dce28f83e5fdcf5299851ee0869a6fed25fceb94c0eeb6a855"
},
{
"page": "settings.html",
"file": "assets/js/pages/settings-main.js",
"hash": "03b4af28f5c08dea120a8e0b4e8733205afeff60e1788b1711ff0c5ab7327ac6"
},
{
"page": "apply.html",
"file": "assets/js/pages/apply-main.js",
// 2026-12-03 live sweep D2: apply-main.js gained one IIFE that carries ?next= onto the new "Create an account" link (tests/apply-signup-link.test.cjs). Was 62e3e18e…25ee.
// 2026-12-07 live walk KIL-W17: an empty or invalid press focuses the field to fix (tests/auth-empty-submit-focus.test.cjs). Was d96bb60e…3c99.
// 2026-12-30 radio/create audit D8: login context for "Create an event" (tests/radio-create-fixes-1230.test.cjs). Was c672680e…ca0.
"hash": "bdec6b903939e7d8edd7ca391ba685956fd97bac7023a227ffa60d6282219367"
},
{
"page": "tickets.html",
"file": "assets/js/pages/tickets-main.js",
"hash": "bba8093efdcde62292b5c70743a9f103aa4f4faa2c900a752ffb32f9f7e3d66d"   /* 2026-12-05 G11: no BUY TICKETS once the show is over (g11-g13-small-fixes.test.cjs). Was 75eebc77…219d (2026-12-03: + the get_my_tickets error check, organizer-page-fixes.test.mjs) */
},
{
"page": "venue.html",
"file": "assets/js/pages/venue-main.js",
"hash": "a3d8c4736fb166098ebdbe38e6779f207526b058d0dbcf763912b0a6ed1ac9d8"
},
{
"page": "submit-event.html",
"file": "assets/js/pages/submit-event-main.js",
"hash": "4c3f59983ae0a8b5030e0bc7a9cb0fea8723cc78a2dce15f8b57bc7f4b8ee689"
},
{
"page": "signup.html",
"file": "assets/js/pages/signup-main.js",
// 2026-12-07 live walk KIL-W17: an empty or invalid press focuses the field to fix (tests/auth-empty-submit-focus.test.cjs). Was 0f8864d0…1c2c.
"hash": "addd99948a5bec98ec8b4001b5061aaf7d34babdf2bea73e47017c124929f1f9"
},
{
"page": "kode/app.html",
"file": "assets/js/pages/kode-app-main.js",
"hash": "086b9d4ab2b86e03fdba3cb1930a99227736c4e720fd3508dfef9952d793e7b1"
},
{
"page": "kode/embed.html",
"file": "assets/js/pages/kode-embed-main.js",
"hash": "dd9e26b96b99383eb123ef0dcaddc4c1dd0105d6b24b701754b47458707fa8d2"
},
{
"page": "organizers/dashboard.html",
"file": "assets/js/pages/organizers-main.js",
"hash": "fa276602a4d2be53395d838585611207f325ca30966fe837f440a792c1b18e1e"
}
];   // [page, file, sha256 of main's inline block (outer newlines trimmed)]
const body = (file) => read(file).replace(/^\/\*[\s\S]*?\*\/\n/, "").replace(/^\n+|\n+$/g, "");

test("control: the detector finds an executable inline block and ignores src / JSON blocks", () => {
  assert.equal(executableInline("<script>x()</script>").length, 1);
  assert.equal(executableInline('<script src="/a.js"></script><script type="application/json">1</script>').length, 0);
});
test("the nine pages have no executable inline script, and each moved script is referenced once, stamped (shared theme-init: unstamped is not allowed either), in the original order", () => {
  const pages = [...new Set(BLOCKS.map((b) => b.page))]; assert.equal(pages.length, 9);
  for (const p of pages) {
    const h = read(p); assert.deepEqual(executableInline(h).map((m) => m[2].slice(0, 40)), [], p);
    const mine = BLOCKS.filter((b) => b.page === p).map((b) => b.file);
    const order = [...h.matchAll(/<script src="\/(assets\/js\/[\w\/-]+\.js)\?v=h[0-9a-f]{8}"><\/script>/g)].map((m) => m[1]).filter((f) => mine.includes(f));
    assert.deepEqual(order, mine, p);
  }
});
test("every moved script is byte-identical to the inline block it replaced; parses; cannot close its own <script>", () => {
  for (const { page, file, hash } of BLOCKS) { assert.equal(sha(body(file)), hash, page + " <- " + file); assert.doesNotThrow(() => new vm.Script(read(file)), file); assert.equal(/<\/script/i.test(read(file)), false, file); }
});
test("control: a changed byte is caught by the hash check", () => assert.notEqual(sha(body(BLOCKS[1].file) + " "), BLOCKS[1].hash));
test("settings.html uses the same head theme-init file as profile.html (one block, one file)", () => {
  assert.equal(BLOCKS[0].file, "assets/js/kil-theme-init.js"); assert.match(read("profile.html") + read("settings.html"), /kil-theme-init\.js/);
  assert.ok(read("settings.html").indexOf("kil-theme-init.js") < read("settings.html").indexOf("settings-main.js"));
});
