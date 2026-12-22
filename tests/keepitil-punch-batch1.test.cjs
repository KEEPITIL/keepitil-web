// KEEPITIL punch list batch 1 (2026-12-11 audit). Run: node --test tests/keepitil-punch-batch1.test.cjs
// 1. image.pollinations.ai answers 402/503 now, so no shipped page may depend on it (share cards, JSON-LD, body images).
// 2. The /get-featured/ stub must point at the real page WITH its trailing slash (no 301 hop, KEEPITIL no-redirects preference).
// 3. The event page's "Report this" text button must meet the 24px minimum tap target (WCAG 2.5.8).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = process.env.AP_ROOT || path.resolve(__dirname, "..");
const SKIP = /^(node_modules|\.git|\.github|tests|docs|app\/tuitea)(\/|$)/;
function walk(d, out) {
  out = out || [];
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name), rel = path.relative(ROOT, p);
    if (SKIP.test(rel)) continue;
    if (f.isDirectory()) walk(p, out);
    else if (f.name.endsWith(".html") && !/\.play\.html$/.test(f.name) && !/^event\/[^/]+\//.test(rel)) out.push(rel); // *.play.html are not served; event/<slug>/ pages are regenerated from event.html
  }
  return out;
}

test("no shipped page loads an image from image.pollinations.ai", () => {
  const bad = [];
  for (const f of walk(ROOT)) if (/image\.pollinations\.ai/i.test(fs.readFileSync(path.join(ROOT, f), "utf8"))) bad.push(f);
  assert.deepEqual(bad, []);
});

test("NEGATIVE CONTROL: the pollinations check would catch a page that still uses it", () => {
  const sample = '<meta property="og:image" content="https://image.pollinations.ai/prompt/x?width=1">';
  assert.ok(/image\.pollinations\.ai/i.test(sample));
});

test("the changed articles keep a real og/twitter image on keepitil.com that exists in the repo", () => {
  for (const a of ["aow2-world-crusade", "california-love-history", "insomniac-edc-history", "one-more-time-history", "strings-of-life-history", "underground-money-stack", "wifi-remote-control-the-room"]) {
    const s = fs.readFileSync(path.join(ROOT, "article", a, "index.html"), "utf8");
    assert.match(s, /property="og:image" content="https:\/\/keepitil\.com\/keepitil-og\.png"/, a);
    assert.match(s, /name="twitter:image" content="https:\/\/keepitil\.com\/keepitil-og\.png"/, a);
    assert.ok(fs.existsSync(path.join(ROOT, "keepitil-og.png")));
    for (const m of s.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]); // JSON-LD still parses
  }
  for (const a of ["aow2-world-crusade", "wifi-remote-control-the-room"]) {
    const s = fs.readFileSync(path.join(ROOT, "article", a, "index.html"), "utf8");
    assert.ok(!/<figure class="fig"><img[^>]*pollinations/.test(s), a + " has no dead body image");
  }
});

test("/get-featured/ stub points at /connect/get-featured/ (with the slash), everywhere in the stub", () => {
  const s = fs.readFileSync(path.join(ROOT, "get-featured/index.html"), "utf8");
  const t = [...s.matchAll(/\/connect\/get-featured(\/?)/g)].map((m) => m[1]);
  assert.ok(t.length >= 4, "stub names its target in canonical, refresh, redirect script and link: " + t.length);
  assert.ok(t.every((x) => x === "/"), "every mention has the trailing slash: " + JSON.stringify(t));
  assert.ok(fs.existsSync(path.join(ROOT, "connect/get-featured/index.html")), "the target page exists");
});

test("event page Report-this button has a 24px minimum tap target", () => {
  const s = fs.readFileSync(path.join(ROOT, "event.html"), "utf8");
  const m = s.match(/\.ev-report-btn\{([^}]*)\}/);
  assert.ok(m, "rule exists");
  const mh = m[1].match(/min-height:\s*(\d+)px/);
  assert.ok(mh && +mh[1] >= 24, "min-height >= 24px: " + m[1]);
});
