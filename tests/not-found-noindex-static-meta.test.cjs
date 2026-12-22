// Live walk KIL-W15 (2026-12-07): a not-found profile (/profile?slug=<nobody>) and event (/event?e=<bad>) still read index,follow.
// event.html and profile.html ship a static <meta name="robots" content="index,follow">; KIL_NOT_FOUND appended a second, noindex
// one after it, so the first robots tag (the one most readers take) stayed index,follow. venue.html has no static tag, so it was fine.
// METHOD: the REAL KIL_NOT_FOUND from keepitil-shell.js runs in jsdom on the REAL <head> of each page.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM } = require("jsdom");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const SHELL = read("keepitil-shell.js");
const nf = (src) => { const i = src.indexOf("window.KIL_NOT_FOUND = function"); return src.slice(i, src.indexOf("\n};", i) + 3); };

function robotsAfterNotFound(page, code) {
  const head = read(page).match(/<head>[\s\S]*?<\/head>/)[0].replace(/<script\b[\s\S]*?<\/script>/g, "");
  const dom = new JSDOM("<!doctype html><html>" + head + "<body><main></main></body></html>", { runScripts: "outside-only" });
  const before = [...dom.window.document.querySelectorAll('meta[name="robots"]')].map((m) => m.content);
  dom.window.eval(code);
  dom.window.KIL_NOT_FOUND({ what: "x" });
  return { before, after: [...dom.window.document.querySelectorAll('meta[name="robots"]')].map((m) => m.content) };
}

test("the reference is sound: event.html and profile.html ship a static index,follow (venue.html none)", () => {
  for (const p of ["event.html", "profile.html"]) assert.deepEqual(robotsAfterNotFound(p, nf(SHELL)).before, ["index,follow"], p);
  assert.deepEqual(robotsAfterNotFound("venue.html", nf(SHELL)).before, []);
});

test("KIL-W15: after KIL_NOT_FOUND every robots tag on event, profile and venue says noindex,follow (the first one included)", () => {
  for (const p of ["event.html", "profile.html", "venue.html"]) {
    const { after } = robotsAfterNotFound(p, nf(SHELL));
    assert.ok(after.length >= 1, p);
    for (const c of after) assert.equal(c, "noindex,follow", p + " " + JSON.stringify(after));
  }
});

test("a found page is untouched: the static index,follow stays when KIL_NOT_FOUND is not called", () => {
  const dom = new JSDOM(read("event.html").match(/<head>[\s\S]*?<\/head>/)[0].replace(/<script\b[\s\S]*?<\/script>/g, ""));
  assert.equal(dom.window.document.querySelector('meta[name="robots"]').content, "index,follow");
});

test("NEGATIVE CONTROL: the previous helper (append only) leaves index,follow first on event and profile", () => {
  const old = nf(SHELL).replace(/  var _rb = [^\n]*\n  for\(var _ri=[^\n]*\n/, "");
  assert.notEqual(old, nf(SHELL));
  for (const p of ["event.html", "profile.html"]) assert.deepEqual(robotsAfterNotFound(p, old).after, ["index,follow", "noindex,follow"], p);
});
