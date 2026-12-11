// Live walk KIL-W12 (2026-12-07): the 404 page's "everything on KEEPITIL" list had no Discover (it said "Home" for "/", in a different order).
// The list now starts with the site nav's five tabs, same labels, same hrefs, same order as keepitil-shell.js DESTINATIONS.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function navTabs() {
  const src = read("keepitil-shell.js"), start = src.indexOf("var DESTINATIONS=["), body = src.slice(start, src.indexOf("\n];", start)).replace(/\/\*[\s\S]*?\*\//g, "");
  return [...body.matchAll(/href:'([^']+)',\s*label:'([^']+)'/g)].map((m) => [m[1], m[2]]);
}
function notFoundLinks(html) {
  const main = html.match(/<main class="wrap" id="fourohfour"[\s\S]*?<\/main>/)[0].replace(/<noscript>[\s\S]*?<\/noscript>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  return [...main.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [m[1], m[2]]);
}
const startsWithNav = (links, tabs) => JSON.stringify(links.slice(0, tabs.length)) === JSON.stringify(tabs);

test("the nav has five tabs and Discover is one of them (the reference is sound)", () => {
  const tabs = navTabs();
  assert.equal(tabs.length, 5);
  assert.deepEqual(tabs[0], ["/", "Discover"]);
});

test("KIL-W12: the 404 list starts with the nav's five tabs (Discover first), then Tickets and Join", () => {
  const links = notFoundLinks(read("404.html"));
  assert.ok(startsWithNav(links, navTabs()), JSON.stringify(links));
  assert.deepEqual(links.slice(5), [["/tickets", "Tickets"], ["/apply", "Join"], ["/earn/", "Earn"]]);
});

test("NEGATIVE CONTROL: the old list (Home, Culture, Earn, Create, Connect, ...) fails the check", () => {
  const old = [["/", "Home"], ["/culture/", "Culture"], ["/earn/", "Earn"], ["/create/", "Create"], ["/connect/", "Connect"], ["/tickets", "Tickets"], ["/apply", "Join"]];
  assert.equal(startsWithNav(old, navTabs()), false);
  assert.equal(old.some(([, l]) => l === "Discover"), false);
});
