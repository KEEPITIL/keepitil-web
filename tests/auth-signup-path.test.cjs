// /apply links to /signup (no login loop), and /signup shows the Terms + Privacy agreement line.
// A signed-in visitor lands on the member profile, never the organizer dashboard.
// Run: node --test tests/auth-signup-path.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("/apply links to /signup", () => {
  assert.match(read("apply.html"), /<a href="\/signup"[^>]*id="signup-link"/);
});
test("/apply carries a safe ?next= into the sign-up link", () => {
  const js = read("assets/js/pages/apply-main.js");
  assert.match(js, /getElementById\('signup-link'\)/);
  assert.match(js, /'\/signup\?next='\+encodeURIComponent\(n\)/);
});
test("/signup has the agreement line with working Terms and Privacy links", () => {
  const s = read("signup.html");
  const m = s.match(/<p[^>]*id="agree"[^>]*>([\s\S]*?)<\/p>/);
  assert.ok(m, "agreement line present");
  assert.match(m[1], /href="\/terms"/);
  assert.match(m[1], /href="\/privacy"/);
  assert.ok(fs.existsSync(path.join(ROOT, "terms.html")) && fs.existsSync(path.join(ROOT, "privacy.html")));
});
test("sign-up sends a signed-in account to the member profile, not /dashboard (NEGATIVE CONTROL: old target is gone)", () => {
  const js = read("assets/js/pages/signup-main.js").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(js, /location\.replace\('\/dashboard'\)/);
  assert.match(js, /location\.replace\('\/profile'\)/);
});
