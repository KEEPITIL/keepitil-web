// gap 14 (2026-12-14): /tools shows team managers and advanced analytics at $50/yr as info with an email request; no Stripe, no cannabis/FMW; linked from /pricing and the sitemap.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const t = R("tools/index.html");
test("both tools at $50/yr with an email request CTA", () => {
  for (const name of ["Team managers", "Advanced analytics"]) assert.match(t, new RegExp("<h2>" + name + "</h2>"));
  assert.equal((t.match(/<p class="price">\$50<small>\/year<\/small><\/p>/g) || []).length, 2);
  assert.equal((t.match(/href="mailto:info@keepitil\.com\?subject=Tool%20request/g) || []).length, 2);
});
test("no Stripe or checkout, no cannabis or FMW wording", () => {
  assert.doesNotMatch(t, /stripe|cannabis|marijuana|find my weed|findmyweed/i);
});
test("canonical, sitemap and /pricing link", () => {
  assert.match(t, /rel="canonical" href="https:\/\/keepitil\.com\/tools\/"/);
  assert.match(R("sitemap.xml"), /<loc>https:\/\/keepitil\.com\/tools\/<\/loc>/);
  assert.match(R("pricing/index.html"), /href="\/tools\/"/);
});
