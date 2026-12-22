// Live walk KIL-W18 (2026-12-07): on /signup at 390 the chat button covered the corner of "Continue with Apple" (~13 px).
// /signup has no shell and so no bottom tab bar, yet keepitil-ai.js's phone default fixed the button 132 px up to clear one.
// On phones it is now anchored to the end of the page (the body's bottom room under the footer), so it never covers the form.
// Real-Chrome checks are opt-in (KIL_CHROME), like the other layout tests; the static pins always run.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { measure, SKIP } = require("./helpers/chrome-measure.cjs");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const SIGNUP = read("signup.html");
const RULE = "@media(max-width:768px){body{position:relative}body #kilo-btn{position:absolute;bottom:16px}}";

test("static: the phone rule is in signup's own stylesheet, and the body keeps the bottom room it anchors into", () => {
  assert.ok(SIGNUP.includes(RULE));
  assert.match(SIGNUP, /body\{[^}]*padding-bottom:72px/);
  assert.doesNotMatch(SIGNUP, /<script[^>]*keepitil-shell\.js/, "signup still has no shell (no tab bar), which is why the rule is needed");
});

const UNDER = `(() => { const c = document.getElementById('kilo-btn'); if (!c) return 'no chat button';
  const hits = (cr) => [...document.querySelectorAll('button:not(#kilo-btn),a,input')].filter((e) => !e.closest('#kilo-panel')).filter((e) => {
    const r = e.getBoundingClientRect(); return r.width && r.right > cr.left && r.left < cr.right && r.bottom > cr.top && r.top < cr.bottom; }).map((e) => e.id || e.textContent.trim().slice(0, 20));
  const atRest = hits(c.getBoundingClientRect()); scrollTo(0, 1e6); const atEnd = hits(c.getBoundingClientRect());
  return JSON.stringify({ atRest, atEnd, pos: getComputedStyle(c).position }); })()`;

test("real Chrome, phones (390x844, 390x740, 375x667, 360x640): nothing clickable under the chat button, at rest or scrolled to the end", { skip: SKIP }, async () => {
  for (const [w, h] of [[390, 844], [390, 740], [375, 667], [360, 640]]) {
    const r = JSON.parse(await measure("/signup", w, UNDER, { height: h, settleMs: 2500 }));
    assert.deepEqual([r.atRest, r.atEnd], [[], []], w + "x" + h + " " + JSON.stringify(r));
  }
});

test("real Chrome, 1280: desktop keeps the fixed corner button and nothing is under it", { skip: SKIP }, async () => {
  const r = JSON.parse(await measure("/signup", 1280, UNDER, { height: 800, settleMs: 2500 }));
  assert.equal(r.pos, "fixed"); assert.deepEqual(r.atRest, []);
});

test("NEGATIVE CONTROL real Chrome 390x844: without the rule the button sits on Continue with Apple (the walk's finding)", { skip: SKIP }, async () => {
  const old = SIGNUP.replace(RULE, "");
  assert.notEqual(old, SIGNUP);
  const r = JSON.parse(await measure("/signup", 390, UNDER, { height: 844, settleMs: 2500, overlays: { "/signup.html": old } }));
  assert.ok(r.atRest.includes("btn-apple"), JSON.stringify(r));
});
