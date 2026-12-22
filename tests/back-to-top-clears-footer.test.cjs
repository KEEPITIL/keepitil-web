// Live walk KIL-W21 (2026-12-07): at 1280, scrolled to the bottom of /, /earn/ and /privacy, the blue back-to-top square (#kil-top,
// 35 px at left 5 px) sat on the last footer line and hid "KEEPITIL LLC · Garden Grove, CA" ("EPITIL LLC ..."). Its size and spot
// (tuned 2026-08-22) are unchanged; it now steps out of view while it overlaps the page's last <footer>.
// Real-Chrome checks are opt-in (KIL_CHROME); the static pins always run.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { measure, SKIP } = require("./helpers/chrome-measure.cjs");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const SHELL = read("keepitil-shell.js");
const OLD_TICK = "var tick=function(){ b.classList.toggle('on', (window.scrollY||document.documentElement.scrollTop||0) > 400); };";

test("static: the square's tuned size and spot are unchanged; the show rule also asks overFoot(), on scroll and resize", () => {
  assert.match(SHELL, /\+'#kil-top\{position:fixed;left:5px;right:auto;bottom:calc\(var\(--kil-bnav-h,56px\) \+ var\(--kil-mbar-h,0px\) \+ 5px\);width:35px;height:35px;/);
  assert.ok(SHELL.includes("> 400 && !overFoot()); };"));
  assert.match(SHELL, /window\.addEventListener\('resize',tick,\{passive:true\}\);/);
  assert.match(SHELL, /var fr=fs\[fs\.length-1\]\.getBoundingClientRect\(\), t=b\.offsetTop, l=b\.offsetLeft/, "geometry ignores the 16px slide of the hidden state (no flicker)");
});

const STATE = `new Promise((res) => setTimeout(() => { const b = document.getElementById('kil-top'); if (!b) return res('{"none":1}');
  const covered = () => { const r = { t: b.offsetTop, l: b.offsetLeft, b: b.offsetTop + b.offsetHeight, r: b.offsetLeft + b.offsetWidth };
    const f = [...document.getElementsByTagName('footer')].pop(); const w = document.createTreeWalker(f, NodeFilter.SHOW_TEXT); let n, hit = '';
    while ((n = w.nextNode())) { if (!n.textContent.trim()) continue; const rg = document.createRange(); rg.selectNodeContents(n);
      for (const q of rg.getClientRects()) if (q.top < r.b && q.bottom > r.t && q.left < r.r && q.right > r.l) hit += n.textContent.trim().slice(0, 30) + '|'; }
    return hit; };
  const shown = () => b.classList.contains('on') && getComputedStyle(b).pointerEvents !== 'none';
  scrollTo(0, 1200); setTimeout(() => { const mid = shown(); let k = 0;
    const end = () => { scrollTo(0, 1e7); if (++k < 8) return setTimeout(end, 400);
      res(JSON.stringify({ mid, endShown: shown(), coveredWhileShown: shown() ? covered() : '' })); }; end(); }, 600); }, 300))`;

for (const p of ["/", "/earn/", "/privacy"]) {
  test("real Chrome 1280 " + p + ": shown mid-page; at the bottom it covers no footer text", { skip: SKIP }, async () => {
    const r = JSON.parse(await measure(p, 1280, STATE, { height: 800, settleMs: 3000 }));
    assert.equal(r.mid, true, JSON.stringify(r));
    assert.equal(r.coveredWhileShown, "", JSON.stringify(r));
    assert.equal(r.endShown, false, JSON.stringify(r));
  });
}

test("NEGATIVE CONTROL real Chrome 1280 /privacy: the previous shell keeps the square on, over the footer's text", { skip: SKIP }, async () => {
  const i = SHELL.indexOf("          var overFoot=function(){"), j = SHELL.indexOf("> 400 && !overFoot()); };") + "> 400 && !overFoot()); };".length;
  const old = SHELL.slice(0, SHELL.lastIndexOf("\n", i) + 1) + "          " + OLD_TICK + SHELL.slice(j);
  assert.ok(old.includes(OLD_TICK) && !old.includes("overFoot"));
  const r = JSON.parse(await measure("/privacy", 1280, STATE, { height: 800, settleMs: 3000, overlays: { "/keepitil-shell.js": old } }));
  assert.equal(r.endShown, true, JSON.stringify(r));
  assert.notEqual(r.coveredWhileShown, "", JSON.stringify(r));
});
