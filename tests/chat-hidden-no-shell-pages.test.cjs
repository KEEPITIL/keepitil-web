// 12-20 desktop walk: /signup showed the radio bar's AI chat button because the page loads keepitil-ai.js but not keepitil-shell.js,
// and the shell owns the "AI chat hidden everywhere" CSS. Every page that loads the assistant script must either load the shell
// or carry the same hide rule itself, so no route into the chat is left while Joe's decision (HIDDEN) stands.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const ROOT = path.join(__dirname, "..");
const pages = cp.execSync('git grep -l \'src="[^"]*keepitil-ai.js\' -- "*.html" ":!tests" ":!docs" ":!app" ":!apps"', { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
const RULE = /#kilo-btn,#kilo-panel,#kr-chat,#kr-chatcol\{display:none!important\}/;

test("pages that load the assistant script load the shell or hide the chat themselves", () => {
  assert.ok(pages.length > 100, "found the pages");
  const bad = pages.filter((f) => { const h = fs.readFileSync(path.join(ROOT, f), "utf8"); return !/src="[^"]*keepitil-shell\.js/.test(h) && !RULE.test(h); });
  assert.deepEqual(bad, []);
});

test("the shell still carries the hide rule the exempt pages copy", () => {
  assert.match(fs.readFileSync(path.join(ROOT, "keepitil-shell.js"), "utf8"), /#kilo-btn,#kilo-panel,#kr-chat,#kr-chatcol\{display:none!important\}/);
});
