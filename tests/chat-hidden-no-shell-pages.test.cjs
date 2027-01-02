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

test("support never opens a blank email by script: cards, chips and Ask go to the request form; Email Support stays a visible link", () => {
  const sup = fs.readFileSync(path.join(ROOT, "assets/js/pages/support-main.js"), "utf8");
  assert.doesNotMatch(sup, /location\.href\s*=\s*'mailto:|KIL_CHAT_OPEN/);
  assert.match(sup, /function toForm\(\)/);
  assert.match(fs.readFileSync(path.join(ROOT, "support/index.html"), "utf8"), /href="mailto:info@keepitil\.com\?subject=/);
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

// KODE 12-20: Joe's HIDDEN decision covers ALL AI chat, including the artist-profile "Ask <agent>" box (profile-main.js, ask-echo).
const PROF = fs.readFileSync(path.join(ROOT, "assets/js/pages/profile-main.js"), "utf8");

test("profile-main.js: the artist-profile agent chat is gated by AG_CHAT_HIDDEN (no box drawn, no ask-echo)", () => {
  assert.match(PROF, /var AG_CHAT_HIDDEN=true;/);
  const r = PROF.indexOf("function renderAgentChat(){"), s = PROF.indexOf("function agSend(){");
  assert.ok(r > 0 && s > r);
  const render = PROF.slice(r, PROF.indexOf("if(document.getElementById('agchat')) return;", r));
  assert.match(render, /if\(AG_CHAT_HIDDEN\)\{[\s\S]*return;\s*\}/, "returns before the box markup is built");
  assert.doesNotMatch(render, /class="agchat"/, "the box markup comes after the gate");
  assert.match(PROF.slice(s, s + 120), /if\(AG_CHAT_HIDDEN\|\|AG_BUSY\) return;/, "agSend returns before any request");
  const at = PROF.indexOf("functions/v1/ask-echo");
  assert.ok(at > s, "the ask-echo request sits inside agSend, after the gate");
});

test("profile-main.js behaviour: an agent profile chat tab draws no box and sends no ask-echo request", () => {
  const vm = require("node:vm");
  const a = PROF.indexOf("var AG_BUSY=false;"), b = PROF.indexOf("/* ── CHAT GROUP LIST");
  assert.ok(a > 0 && b > a);
  const els = {};
  const mk = (id) => (els[id] = els[id] || { id, innerHTML: "", style: {}, classList: { add() {}, remove() {} } });
  const calls = [];
  const ctx = { document: { getElementById: (id) => (["chat-list", "tab-chat", "chat-filter", "dm-new", "agIn", "agGo", "agMsgs", "agChips"].includes(id) ? mk(id) : null) },
    fetch: (u) => { calls.push(String(u)); return new Promise(() => {}); }, localStorage: { getItem: () => null }, AGENT_INFO: {}, PROFILE_SLUG: "x", PROFILE: { name: "X" }, esc: String, agBubble() {} };
  vm.createContext(ctx); vm.runInContext(PROF.slice(a, b) + "\nrenderAgentChat(); els_in = document.getElementById('agIn'); els_in.value = 'hello'; agSend(); agAsk('hi');", ctx);
  assert.equal(els["chat-list"].innerHTML, "", "no chat section at all: no box, no message, no heading");
  assert.equal(els["tab-chat"].style.display, "none", "the chat panel itself is hidden");
  assert.doesNotMatch(PROF.slice(PROF.indexOf("function renderAgentChat(){"), PROF.indexOf("if(document.getElementById('agchat')) return;")), /not available|pf-empty/, "no message text in the hidden branch");
  assert.equal(calls.filter((u) => /ask-echo/.test(u)).length, 0);
});

test("profile-main.js: pfApplyOwnerBar keeps the data-cat=chat tab hidden for an agent profile while the chat is hidden", () => {
  const vm = require("node:vm");
  const a = PROF.indexOf("function pfApplyOwnerBar(isOwner){"), b = PROF.indexOf("\n}\n", a) + 3;
  assert.ok(a > 0 && b > a);
  const mkBtn = (cat) => ({ style: {}, getAttribute: (n) => (n === "data-cat" ? cat : null) });
  const run = (isAgent, flag, isOwner) => {
    const btns = [mkBtn("chat"), mkBtn("saved")];
    const ctx = { IS_AGENT: isAgent, AG_CHAT_HIDDEN: flag, PF_CAT: "feed", PF_OWNER: false, pfCat() {}, pfRenderSubs() {}, document: { querySelectorAll: () => btns } };
    vm.createContext(ctx); vm.runInContext(PROF.slice(a, b) + "\npfApplyOwnerBar(" + isOwner + ");", ctx);
    return btns.map((x) => x.style.display);
  };
  assert.deepEqual(run(true, true, true), ["none", ""], "agent owner: chat hidden, saved shown");
  assert.deepEqual(run(true, undefined, true), ["none", ""], "before the flag line ran: still hidden");
  assert.deepEqual(run(true, false, true), ["", ""], "chat back on: shown");
  assert.deepEqual(run(false, true, true), ["", ""], "non-agent profile keeps its chat tab");
  assert.deepEqual(run(true, true, false), ["none", "none"], "visitor: owner tabs hidden as before");
});
