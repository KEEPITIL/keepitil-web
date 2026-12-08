// Muse acceptance sweep (2026-12-08 09:52): /competitions and /profile/ (with a trailing slash) answered 404.
// GitHub Pages cannot 301, so each is a folder stub in the privacy/ pattern (tests/trailing-slash-aliases.test.cjs):
//   /profile/      -> /profile (profile.html). The stub carries no profile code, so the signed-out login lock stays in one place.
//   /competitions  -> /create/#vs-app. There has never been a /competitions page: the competitions are the CREATE grid.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), exists = (f) => fs.existsSync(path.join(ROOT, f));

const STUBS = {
  profile: { canonical: "https://keepitil.com/profile", to: "https://keepitil.com/profile", keep: "search,hash" },
  competitions: { canonical: "https://keepitil.com/create/", to: "https://keepitil.com/create/#vs-app", keep: null },
};
const esc = (s) => s.replace(/[.\/#?]/g, "\\$&");

// What is wrong with one stub's HTML (an empty list means it follows the pattern).
function problems(name, h) {
  const s = STUBS[name], bad = [];
  if (!h.includes('<link rel="canonical" href="' + s.canonical + '">')) bad.push("canonical");
  if (!h.includes('<meta http-equiv="refresh" content="0; url=' + s.to + '">')) bad.push("refresh");
  if (!h.includes('<meta name="robots" content="noindex, follow">')) bad.push("robots");
  const tag = new RegExp('<script src="/assets/js/kil-redirect\\.js\\?v=h[0-9a-f]{8}" data-to="' + esc(s.to) + '"' + (s.keep ? ' data-keep="' + s.keep + '"' : "") + "></script>");
  if (!tag.test(h)) bad.push("redirect script");
  if ([...h.matchAll(/<script(?![^>]*\ssrc=)[^>]*>/g)].length) bad.push("inline script (CSP)");
  if (!h.includes('<a href="' + s.to + '">')) bad.push("plain link for no-JS readers");
  if (/profile-main\.js|supabase|<template|id="vs-app"/.test(h)) bad.push("page code in a stub");
  return bad;
}

test("/profile/ and /competitions answer: each has a folder stub that follows the privacy/ pattern", () => {
  for (const name of Object.keys(STUBS)) {
    assert.ok(exists(name + "/index.html"), name + "/index.html exists");
    assert.deepEqual(problems(name, read(name + "/index.html")), [], name);
  }
});

test("the stubs lead somewhere real: /profile is profile.html, and the CREATE page has the #vs-app competitions grid", () => {
  assert.ok(exists("profile.html"), "profile.html (served at /profile)");
  assert.ok(!exists("profile/profile.html"));
  assert.match(read("create/index.html"), /<div id="vs-app">/);
  assert.match(read("create/index.html"), /href="#vs-app"[^>]*>\s*<b>Enter a competition/, "the hub's own Enter a competition card uses the same anchor");
  // a folder named profile/ must not swallow the router's /profile/<handle> clean URL (two segments still reach 404.html)
  assert.match(read("assets/js/pages/404-router.js"), /seg\.length===2 && seg\[0\]==='profile'/);
  assert.deepEqual(fs.readdirSync(path.join(ROOT, "profile")), ["index.html"]);
});

test("the shared redirect sends /profile/?slug=x#y to /profile?slug=x#y and /competitions to the CREATE competitions grid", () => {
  const code = read("assets/js/kil-redirect.js");
  const run = (name, search, hash) => {
    const h = read(name + "/index.html"), calls = [];
    const tag = h.match(/<script src="\/assets\/js\/kil-redirect\.js[^"]*"([^>]*)><\/script>/)[1];
    const attr = (k) => (tag.match(new RegExp(k + '="([^"]*)"')) || [])[1] ?? null;
    vm.runInNewContext(code, { location: { search, hash, replace: (u) => calls.push(u) }, document: { currentScript: { getAttribute: (k) => attr(k) } } });
    return calls;
  };
  assert.deepEqual(run("profile", "?slug=groove-trooper", "#posts"), ["https://keepitil.com/profile?slug=groove-trooper#posts"]);
  assert.deepEqual(run("profile", "", ""), ["https://keepitil.com/profile"]);
  assert.deepEqual(run("competitions", "?utm_source=x", ""), ["https://keepitil.com/create/#vs-app"]);
});

test("neither stub is a sitemap entry, and neither page is a login wall of its own", () => {
  const sm = read("sitemap.xml");
  for (const u of ["https://keepitil.com/profile/", "https://keepitil.com/competitions", "https://keepitil.com/competitions/"]) assert.ok(!sm.includes("<loc>" + u + "</loc>"), u);
  for (const name of Object.keys(STUBS)) assert.doesNotMatch(read(name + "/index.html"), /<title>\s*(Log In|Sign In|My Ticket)\b/i, name);
});

test("NEGATIVE CONTROL: a stub that is missing noindex, runs inline script, or carries profile code is caught", () => {
  const good = read("profile/index.html");
  assert.deepEqual(problems("profile", good), []);
  assert.deepEqual(problems("profile", good.replace('<meta name="robots" content="noindex, follow">', "")), ["robots"]);
  assert.deepEqual(problems("profile", good.replace("</head>", "<script>location.replace('/x')</script></head>")), ["inline script (CSP)"]);
  assert.deepEqual(problems("profile", good.replace("</head>", '<script src="/assets/js/pages/profile-main.js"></script></head>')), ["page code in a stub"]);
  assert.deepEqual(problems("profile", good.replace('data-keep="search,hash"', "")), ["redirect script"]);
  const comp = read("competitions/index.html");
  assert.deepEqual(problems("competitions", comp.replace('content="0; url=https://keepitil.com/create/#vs-app"', 'content="0; url=https://keepitil.com/earn/"')), ["refresh"]);
});
