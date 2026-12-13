// 12-13: phones only keep the radio on pages that opt in with <html data-radio="page"> (keepitil-shell.js RADIO_ALLOWED).
// /create and /radio host "Open the player", so both must opt in. The app's applinks entry lets the Stripe return open the app.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
test("create/ and radio/ opt in to the phone radio", () => {
  for (const f of ["create/index.html", "radio/index.html"]) assert.match(read(f).slice(0, 400), /<html[^>]*data-radio="page"/, f);
});
test("NEGATIVE CONTROL: the old tag without the opt-in is caught", () => {
  assert.doesNotMatch('<html lang="en" data-theme="default">', /<html[^>]*data-radio="page"/);
});
test("apple-app-site-association is valid JSON, keeps the thrive entry, and adds com.keepitil.app", () => {
  const j = JSON.parse(read(".well-known/apple-app-site-association")), d = j.applinks.details;
  assert.ok(d.some((x) => x.appID === "Q63XK428P5.com.keepitil.thrive" && x.paths.includes("/join/*")));
  const a = d.find((x) => x.appID === "Q63XK428P5.com.keepitil.app");
  assert.ok(a && a.paths.length > 0 && a.paths.every((p) => p.startsWith("/")));
});
test("terms/privacy/refund no longer mention contests, competition entries or artist services", () => {
  for (const f of ["terms.html", "privacy.html", "refund.html"]) assert.doesNotMatch(read(f).replace(/<!--[\s\S]*?-->/g, ""), /contest|competition|challenge entr|artist service/i, f);
});
test("Open the player stops the click so the radio's outside-click closer does not close the drawer in the same tick (iOS app, 12-13)", () => {
  const js = read("assets/js/pages/radio-page.js");
  assert.match(js, /addEventListener\('click', function \(ev\) \{[\s\S]*?ev\.stopPropagation\(\);[\s\S]*?getElementById\('kr-live'\)/);
  assert.match(read("assets/js/keepitil-radio.js"), /document\.addEventListener\('click',function\(e\)\{\s*if\(RADIO_UI==='compact'\) return;/);
});
test("Ask KEEPITIL opens the assistant after the click bubbles (its outside-click closer would close it in the same tick)", () => {
  assert.match(read("assets/js/pages/radio-page.js"), /setTimeout\(function \(\) \{ window\.KIL_CHAT_OPEN\(q\); \}, 0\)/);
});
test("the Home hero word cycle no longer shows EARN (Earn was retired 12-05; seen in the iOS app, 12-13)", () => {
  const h = read("index.html");
  assert.doesNotMatch(h, /\['DISCOVER','CONNECT','CREATE','CULTURE','EARN'\]/);
  assert.equal((h.match(/\['DISCOVER','CONNECT','CREATE','CULTURE'\]/g) || []).length, 2);
});
