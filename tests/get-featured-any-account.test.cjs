// gap 21 (2026-12-14): /connect/get-featured said "a free artist feature". It now speaks to any account type (free listing; upgrade to General / Prime), and names no cannabis or FMW.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const FILES = ["connect/get-featured/index.html", "get-featured/index.html", "assets/js/kil-get-featured.js", "assets/js/kil-get-featured-v2.js", "assets/js/kil-get-featured-v3.js"];

test("no get-featured file still says 'free artist feature'", () => {
  for (const f of FILES) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), "utf8"), /free artist feature/i, f);
});

test("the page meta and the form intro name any account type and the upgrade", () => {
  for (const f of ["connect/get-featured/index.html", "get-featured/index.html"]) {
    const s = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.match(s, /name="description" content="Get a free listing on KEEPITIL Connect, whatever your account type\./, f);
    assert.match(s, /Upgrade to General or Prime/, f);
  }
  const js = fs.readFileSync(path.join(ROOT, "assets/js/kil-get-featured-v3.js"), "utf8");
  assert.match(js, /A free listing on keepitil\.com[^']*any account type: artists, brands, organizers, venues and services/);
  assert.match(js, /Upgrade to General or Prime any time/);
});

test("no cannabis or Find My Weed wording in the get-featured copy", () => {
  for (const f of FILES) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), "utf8"), /cannabis|marijuana|find my weed|findmyweed/i, f);
});
