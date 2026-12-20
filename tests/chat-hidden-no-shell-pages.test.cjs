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

// Duet must-fix on #679: hiding the look is not enough. On the website there is no 403 fetch block (only the app has one), so
// window.KIL_CHAT_OPEN -> handleQuery -> ask_crew / ask-echo would still send a visitor's question from /support to the AI.
const AI = fs.readFileSync(path.join(ROOT, "assets/js/keepitil-ai.js"), "utf8");

test("keepitil-ai.js: CHAT_HIDDEN is true and handleQuery returns before anything is sent", () => {
  assert.match(AI, /var CHAT_HIDDEN = true;/);
  const i = AI.indexOf("function handleQuery(text) {");
  assert.ok(i > 0);
  const head = AI.slice(i, i + 900);
  assert.match(head, /if \(CHAT_HIDDEN\) return;/);
  assert.ok(head.indexOf("if (CHAT_HIDDEN) return;") < head.indexOf("addMessage('user', text)"), "the gate comes before the user message is even drawn");
});

test("keepitil-ai.js: window.KIL_CHAT_OPEN is only assigned when the chat is not hidden", () => {
  const m = AI.match(/[^\n]*window\.KIL_CHAT_OPEN\s*=\s*function/g) || [];
  assert.equal(m.length, 1, "exactly one assignment");
  assert.match(m[0], /if \(!CHAT_HIDDEN\) window\.KIL_CHAT_OPEN = function/);
});

test("support falls back to mailto when KIL_CHAT_OPEN is not a function", () => {
  const sup = fs.readFileSync(path.join(ROOT, "assets/js/pages/support-main.js"), "utf8");
  assert.match(sup, /typeof window\.KIL_CHAT_OPEN === 'function'/);
  assert.match(sup, /mailto:info@keepitil\.com/);
});

test("askBrain / askEcho (ask_crew / ask-echo) are only called from inside handleQuery, so its gate covers them", () => {
  const lo = AI.indexOf("function handleQuery(text) {"), hi = AI.indexOf("function init() {");
  assert.ok(lo > 0 && hi > lo);
  for (const fn of ["askBrain", "askEcho"]) {
    const calls = []; const re = new RegExp("\\b" + fn + "\\(", "g"); let m;
    while ((m = re.exec(AI))) { const before = AI.slice(Math.max(0, m.index - 10), m.index); if (!/function\s*$/.test(before)) calls.push(m.index); }
    assert.ok(calls.length >= 1, fn + " is still called (code kept)");
    for (const at of calls) assert.ok(at > lo && at < hi, fn + " is called outside handleQuery at " + at);
  }
});
