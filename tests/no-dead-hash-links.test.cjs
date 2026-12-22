// Controls that only run script must be buttons, not <a href="#"> (2026-12-03 live sweep D12): settings "Adjust theme only",
// /apply "Forgot password?" and "Back to log in", and the profile MESSAGE control (it opens the send_dm composer, openDM()).
// Run: node --test tests/no-dead-hash-links.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const ROOT = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

// returns a problem string for a control that is not a type=button <button>, or null
function problem(doc, sel) {
  const el = doc.querySelector(sel);
  if (!el) return sel + " missing";
  if (el.tagName !== "BUTTON") return sel + " is <" + el.tagName.toLowerCase() + (el.getAttribute("href") ? ' href="' + el.getAttribute("href") + '"' : "") + ">";
  if (el.getAttribute("type") !== "button") return sel + " lacks type=button";
  return null;
}
const page = (f) => new JSDOM(read(f)).window.document;

test("settings: 'Adjust theme only' is a button that keeps its setShowAnyway action", () => {
  const d = page("settings.html");
  const el = [...d.querySelectorAll("#gate [data-click]")].find((e) => /Adjust theme only/.test(e.textContent));
  assert.ok(el, "control present");
  el.id = el.id || "kil-test-theme-only";
  assert.equal(problem(d, "#" + el.id), null);
  assert.equal(el.getAttribute("data-click"), "setShowAnyway");
  assert.equal(el.className, "btn");
});

test("/apply: Forgot password? and Back to log in are buttons with their ids and class, and still toggle the boxes", () => {
  const dom = new JSDOM(read("apply.html"), { url: "https://keepitil.com/apply", runScripts: "outside-only" });
  dom.window.eval(read("assets/js/pages/apply-main.js"));
  const d = dom.window.document;
  for (const id of ["forgot-link", "back-link"]) { assert.equal(problem(d, "#" + id), null); assert.equal(d.getElementById(id).className, "forgot"); }
  d.getElementById("forgot-link").click();
  assert.equal(d.getElementById("reset-box").style.display, "block");
  assert.equal(d.getElementById("signin-box").style.display, "none");
  d.getElementById("back-link").click();
  assert.equal(d.getElementById("signin-box").style.display, "block");
  assert.equal(d.getElementById("reset-box").style.display, "none");
  assert.match(read("apply.html"), /button\.forgot\{[^}]*background:none[^}]*\}/, "the buttons keep the link look");
});

test("profile: MESSAGE is a button (it opens the message composer; there is a send_dm feature behind it)", () => {
  assert.equal(problem(page("profile.html"), "#pfBook"), null);
  assert.match(read("assets/js/pages/profile-main.js"), /g\('pfBook'\)\.onclick=function\(ev\)\{ev\.preventDefault\(\);openDM\(\);\}/);
  assert.match(read("assets/js/pages/profile-main.js"), /SB\.rpc\('send_dm'/);
});

test("control: an <a href=\"#\"> or an untyped button is reported", () => {
  const d = new JSDOM('<a href="#" id="a">x</a><button id="b">y</button><button type="button" id="c">z</button>').window.document;
  assert.match(problem(d, "#a"), /<a href="#">/);
  assert.match(problem(d, "#b"), /type=button/);
  assert.equal(problem(d, "#c"), null);
});
