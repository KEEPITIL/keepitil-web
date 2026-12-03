// /apply is where every "Log in / Join" button lands, so it must offer a way to create an account (/signup),
// and a ?next= destination must survive the detour through sign-up (signup-main.js already carries it on).
// Run: node --test tests/apply-signup-link.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const ROOT = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "apply.html"), "utf8");
const script = fs.readFileSync(path.join(ROOT, "assets/js/pages/apply-main.js"), "utf8");

function load(url) {
  const dom = new JSDOM(html, { url, runScripts: "outside-only" });
  dom.window.eval(script);   // no window.supabase here, so the page script runs its signed-out path only
  return dom.window.document;
}
const signupLinks = (doc) => [...doc.querySelectorAll("#signin-box a")].filter((a) => /^\/signup(\?|$)/.test(a.getAttribute("href") || ""));

test("the log-in form offers 'New to KEEPITIL? Create an account' linking to /signup", () => {
  const doc = load("https://keepitil.com/apply");
  const links = signupLinks(doc);
  assert.equal(links.length, 1, "exactly one sign-up link inside the log-in box");
  assert.equal(links[0].getAttribute("href"), "/signup");
  assert.equal(links[0].textContent.trim(), "Create an account");
  assert.match(links[0].parentElement.textContent.replace(/\s+/g, " ").trim(), /^New to KEEPITIL\? Create an account$/);
});

test("a safe ?next= is carried onto the sign-up link; an unsafe one is dropped", () => {
  assert.equal(signupLinks(load("https://keepitil.com/apply?next=%2Fconnect%2F%3Fc%3Dhouse"))[0].getAttribute("href"), "/signup?next=%2Fconnect%2F%3Fc%3Dhouse");
  assert.equal(signupLinks(load("https://keepitil.com/apply?next=" + encodeURIComponent("//evil.example")))[0].getAttribute("href"), "/signup");
});

test("control: the finder sees a sign-up link when one exists and none in the reset box", () => {
  const doc = new JSDOM('<div id="signin-box"><a href="/signup?next=%2Fx">x</a><a href="/signupx">y</a></div><div id="reset-box"><a href="/signup">z</a></div>').window.document;
  assert.equal(signupLinks(doc).length, 1);
});
