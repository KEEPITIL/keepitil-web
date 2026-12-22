// The Support page (/support/) must be reachable from the shared footer, the profile menu and the standalone footers.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const R = path.resolve(__dirname, "..");
const rd = (f) => fs.readFileSync(path.join(R, f), "utf8");
test("shell footer legal row links /support/", () => {
  const s = rd("keepitil-shell.js");
  assert.match(s, /v3-foot-legal[\s\S]*?<a href="\/support\/">Support<\/a>/);
});
test("profile menu has a Support entry", () => {
  const s = rd("keepitil-shell.js");
  assert.match(s, /data-a="support"/);
  assert.match(s, /location\.href='\/support\/'/);
});
test("standalone footers link /support/", () => {
  for (const f of ["games/index.html", "connect/get-featured/index.html"])
    assert.match(rd(f).match(/<footer[\s\S]*?<\/footer>/)[0], /href="\/support\/"/, f);
});
test("static page footers link /support/", () => {
  for (const f of ["about.html","app/index.html","app/submit/index.html","apps/index.html","artists.html","business.html","download/index.html","pricing/index.html","prime-ranks/index.html","signup.html","venues/index.html"])
    assert.match(rd(f).match(/<footer[\s\S]*?<\/footer>/)[0], /href="\/support\/"/, f);
});
