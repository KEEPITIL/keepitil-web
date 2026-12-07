// Live walk KIL-W16 (2026-12-07): /tickets ("My Ticket") and /apply ("Log In") were in the sitemap, but both open on a sign-in wall,
// so a crawler only ever sees a login form. They are out of the sitemap; the pages themselves are unchanged.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const locs = (xml) => [...xml.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
// A login wall: the page's own <title> is a sign-in or a personal ticket screen.
const WALL = /<title>\s*(Log In|Sign In|My Ticket)\b/i;
function walls(xml) {
  return locs(xml).filter((u) => {
    const p = u.replace("https://keepitil.com/", "").replace(/\/$/, "");
    const f = p === "" ? "index.html" : fs.existsSync(path.join(__dirname, "..", p + ".html")) ? p + ".html" : p + "/index.html";
    return fs.existsSync(path.join(__dirname, "..", f)) && WALL.test(read(f));
  });
}

test("KIL-W16: no sitemap URL is a login wall; /tickets and /apply are not listed", () => {
  const xml = read("sitemap.xml");
  assert.deepEqual(walls(xml), []);
  for (const u of ["https://keepitil.com/tickets", "https://keepitil.com/apply"]) assert.ok(!locs(xml).includes(u), u);
});

test("the pages still exist and still answer at /tickets and /apply (only the sitemap entry went)", () => {
  assert.match(read("tickets.html"), WALL); assert.match(read("apply.html"), WALL);
  assert.match(read("assets/js/pages/404-router.js"), /CLEAN_URL_PAGES=\[[^\]]*'apply'[^\]]*'tickets'/);
});

test("NEGATIVE CONTROL: the old entries are caught as login walls", () => {
  const old = read("sitemap.xml").replace("</urlset>", "  <url><loc>https://keepitil.com/tickets</loc></url>\n  <url><loc>https://keepitil.com/apply</loc></url>\n</urlset>");
  assert.deepEqual(walls(old).sort(), ["https://keepitil.com/apply", "https://keepitil.com/tickets"]);
});
